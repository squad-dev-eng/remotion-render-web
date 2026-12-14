import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { CACHE_DIR, HOME_DIR, ensureDataDirs, resolveDataPath } from './paths';
import { getProject, projectRootAbsolute } from './project-store';
import {
  appendJobLog,
  createJob,
  getJob,
  updateJob,
} from './job-store';
import { diagnoseFailure } from './diagnose';
import { ImportError, toFriendlyMessage } from './errors';
import type { JobProgress, JobRecord, ProjectRecord } from './types';

const MAX_CONCURRENT = Math.max(1, Number(process.env.MAX_CONCURRENT_RENDERS ?? 1) || 1);
const ALLOW_INSTALL = process.env.ALLOW_DEPENDENCY_INSTALL !== 'false';
const GL = process.env.REMOTION_GL || 'swangle';
const CPU_COUNT = os.cpus().length || 2;

/**
 * Frames rendered in parallel inside one job. Half the cores, capped at four,
 * keeps a small laptop responsive while cutting render time roughly in half.
 * Override with REMOTION_CONCURRENCY.
 */
export const RENDER_CONCURRENCY = Math.max(
  1,
  Math.min(8, Math.floor(Number(process.env.REMOTION_CONCURRENCY) || Math.min(4, Math.max(1, CPU_COUNT / 2))))
);
const RENDER_TIMEOUT_MS = (Number(process.env.RENDER_TIMEOUT_MINUTES ?? 60) || 60) * 60_000;
const INSTALL_TIMEOUT_MS = (Number(process.env.INSTALL_TIMEOUT_MINUTES ?? 15) || 15) * 60_000;
const IS_WINDOWS = process.platform === 'win32';

interface RunningRender {
  child: ChildProcess | null;
  cancelled: boolean;
}

interface QueueState {
  active: number;
  queue: string[];
  running: Map<string, RunningRender>;
}

const globalForRenders = globalThis as unknown as { __renderStationQueue?: QueueState };

function queueState(): QueueState {
  if (!globalForRenders.__renderStationQueue) {
    globalForRenders.__renderStationQueue = { active: 0, queue: [], running: new Map() };
  }
  return globalForRenders.__renderStationQueue;
}

function nowIso(): string {
  return new Date().toISOString();
}

function safeFileName(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80);
  return cleaned || 'video';
}

function childEnvironment(phase: 'install' | 'render'): NodeJS.ProcessEnv {
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? '',
    HOME: HOME_DIR,
    USERPROFILE: HOME_DIR,
    TMPDIR: path.join(HOME_DIR, 'tmp'),
    TMP: path.join(HOME_DIR, 'tmp'),
    TEMP: path.join(HOME_DIR, 'tmp'),
    XDG_CACHE_HOME: path.join(HOME_DIR, '.cache'),
    LANG: process.env.LANG ?? 'en_US.UTF-8',
    CI: '1',
  };
  if (process.env.LC_ALL) env['LC_ALL'] = process.env.LC_ALL;
  if (phase === 'install') {
    env['NODE_ENV'] = 'development';
    env['npm_config_cache'] = path.join(CACHE_DIR, 'npm');
    env['npm_config_fund'] = 'false';
    env['npm_config_audit'] = 'false';
    env['npm_config_include'] = 'optional';
    env['npm_config_optional'] = 'true';
  }
  return env as NodeJS.ProcessEnv;
}

function killTree(child: ChildProcess): void {
  if (!child.pid) return;
  try {
    if (IS_WINDOWS) {
      spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        child.kill('SIGTERM');
      }
      const hardKill = setTimeout(() => {
        try {
          process.kill(-child.pid!, 'SIGKILL');
        } catch {
          /* already gone */
        }
      }, 5000);
      hardKill.unref();
    }
  } catch {
    try {
      child.kill('SIGKILL');
    } catch {
      /* ignore */
    }
  }
}

function isCancelled(jobId: string): boolean {
  const running = queueState().running.get(jobId);
  if (running?.cancelled) return true;
  return getJob(jobId)?.status === 'cancelled';
}

export function startRender(projectId: string, compositionId: string): JobRecord {
  const project = getProject(projectId);
  if (!project) throw new ImportError('NO_PROJECT', 'That project could not be found.');
  if (!project.entryPoint) {
    throw new ImportError('NO_ENTRY_POINT', 'No entry point was detected. Add remotion.entryPoint to package.json.');
  }

  const composition = project.compositions.find((item) => item.id === compositionId);
  if (!composition) {
    throw new ImportError('NO_COMPOSITION', 'That composition was not found in this project.');
  }

  const job = createJob({
    projectId,
    projectName: project.name,
    compositionId,
    totalFrames: composition.durationInFrames,
  });

  queueState().queue.push(job.id);
  pump();
  return job;
}

function pump(): void {
  const current = queueState();
  while (current.active < MAX_CONCURRENT && current.queue.length > 0) {
    const jobId = current.queue.shift();
    if (!jobId) break;
    const job = getJob(jobId);
    if (!job || job.status !== 'queued') continue;

    current.active += 1;
    current.running.set(jobId, { child: null, cancelled: false });

    void runJob(job)
      .catch((error) => {
        const message = toFriendlyMessage(error, 'Rendering stopped unexpectedly.');
        if (!isCancelled(jobId)) {
          const failed = getJob(jobId);
          const diagnosis = diagnoseFailure({
            logs: failed?.logs ?? [],
            phase: failed?.status === 'installing' ? 'install' : 'render',
            fallback: message,
          });
          updateJob(jobId, {
            status: 'failed',
            error: diagnosis.summary,
            diagnosis,
            completedAt: nowIso(),
          });
          appendJobLog(jobId, `Error: ${message}`);
        }
      })
      .finally(() => {
        current.active = Math.max(0, current.active - 1);
        current.running.delete(jobId);
        pump();
      });
  }
}

export function cancelRender(jobId: string): boolean {
  const current = queueState();
  const job = getJob(jobId);
  if (!job) return false;

  if (job.status === 'queued') {
    current.queue = current.queue.filter((id) => id !== jobId);
    updateJob(jobId, { status: 'cancelled', completedAt: nowIso() });
    return true;
  }

  const running = current.running.get(jobId);
  if (!running) return false;

  running.cancelled = true;
  if (running.child) killTree(running.child);
  updateJob(jobId, { status: 'cancelled', completedAt: nowIso() });
  appendJobLog(jobId, 'Render cancelled.');
  return true;
}

async function runJob(job: JobRecord): Promise<void> {
  const project = getProject(job.projectId);
  if (!project) throw new ImportError('NO_PROJECT', 'The project was removed before rendering started.');

  const root = projectRootAbsolute(project);
  if (!fs.existsSync(root)) {
    throw new ImportError('NO_PROJECT', 'The extracted project files are missing. Upload the ZIP again.');
  }
  if (!project.entryPoint) {
    throw new ImportError('NO_ENTRY_POINT', 'No entry point was detected for this project.');
  }

  ensureDataDirs();
  await fsp.mkdir(path.join(HOME_DIR, 'tmp'), { recursive: true });
  await fsp.mkdir(CACHE_DIR, { recursive: true });

  updateJob(job.id, { status: 'installing', startedAt: nowIso(), error: null, diagnosis: null });
  appendJobLog(job.id, `Project root: ${root}`);
  appendJobLog(job.id, `Entry point: ${project.entryPoint}`);

  await ensureDependencies(job, root);
  if (isCancelled(job.id)) return;

  updateJob(job.id, { status: 'rendering' });
  appendJobLog(job.id, `Rendering composition "${job.compositionId}" with ${GL} graphics.`);

  const outputRelative = path.posix.join('outputs', job.id, `${safeFileName(job.compositionId)}.mp4`);
  const outputAbsolute = resolveDataPath(outputRelative);
  await fsp.mkdir(path.dirname(outputAbsolute), { recursive: true });

  const code = await runRemotion(job, project, root, outputAbsolute);
  if (isCancelled(job.id)) return;

  if (code === 124) {
    throw new ImportError(
      'TIMEOUT',
      'The render took too long and was stopped. Raise RENDER_TIMEOUT_MINUTES or reduce the project size.'
    );
  }
  if (code !== 0) {
    throw new ImportError('RENDER_FAILED', 'Remotion could not render this project. Open the log for the last lines.');
  }

  if (!fs.existsSync(outputAbsolute)) {
    throw new ImportError('RENDER_FAILED', 'Remotion finished but the MP4 was not created. Open the log for details.');
  }

  let outputBytes: number | null = null;
  try {
    outputBytes = (await fsp.stat(outputAbsolute)).size;
  } catch {
    outputBytes = null;
  }

  const current = getJob(job.id);
  const total = current?.progress.totalFrames ?? 0;

  updateJob(job.id, {
    status: 'completed',
    error: null,
    diagnosis: null,
    outputFile: outputRelative,
    outputBytes,
    completedAt: nowIso(),
    progress: {
      percent: 100,
      framesRendered: total,
      totalFrames: total,
      etaMs: 0,
    },
  });
  appendJobLog(job.id, 'Render complete.');
}

async function ensureDependencies(job: JobRecord, root: string): Promise<void> {
  const nodeModules = path.join(root, 'node_modules');
  if (fs.existsSync(nodeModules)) {
    const repaired = await repairMissingEsbuildBinary(job, root);
    if (repaired) {
      appendJobLog(job.id, 'Installed the missing esbuild platform package.');
    }
    appendJobLog(job.id, 'Dependencies already present. Skipping install.');
    return;
  }

  if (!ALLOW_INSTALL) {
    throw new ImportError(
      'INSTALL_DISABLED',
      'This server does not install dependencies. Upload a project that already contains node_modules.'
    );
  }

  const useCi = fs.existsSync(path.join(root, 'package-lock.json'));
  const args = useCi
    ? ['ci', '--include=optional', '--ignore-scripts', '--no-audit', '--no-fund']
    : ['install', '--include=optional', '--ignore-scripts', '--no-audit', '--no-fund'];

  appendJobLog(job.id, `Installing dependencies with npm ${useCi ? 'ci' : 'install'}. This can take a few minutes.`);

  const code = await runCommand(job.id, IS_WINDOWS ? 'npm.cmd' : 'npm', args, {
    cwd: root,
    env: childEnvironment('install'),
    timeoutMs: INSTALL_TIMEOUT_MS,
    shell: IS_WINDOWS,
    onLine: (line) => appendJobLog(job.id, line),
  });

  if (isCancelled(job.id)) return;
  if (code === 124) {
    throw new ImportError('TIMEOUT', 'Dependency installation took too long and was stopped.');
  }
  if (code !== 0) {
    throw new ImportError(
      'INSTALL_FAILED',
      'Dependencies could not be installed. Check the project package.json and that the server can reach the npm registry.'
    );
  }

  appendJobLog(job.id, 'Dependencies installed.');
}

function esbuildPlatformPackage(): string {
  const platform = process.platform;
  const arch = process.arch;
  const report = process.report.getReport() as {
    header?: { glibcVersionRuntime?: string };
  };
  const libc =
    platform === 'linux' && !report.header?.glibcVersionRuntime ? '-musl' : '';
  return `@esbuild/${platform}-${arch}${libc}`;
}

async function repairMissingEsbuildBinary(job: JobRecord, root: string): Promise<boolean> {
  const esbuildPackage = path.join(root, 'node_modules', 'esbuild', 'package.json');
  if (!fs.existsSync(esbuildPackage)) return false;

  let packageInfo: { optionalDependencies?: Record<string, string> };
  try {
    packageInfo = JSON.parse(await fsp.readFile(esbuildPackage, 'utf-8')) as {
      optionalDependencies?: Record<string, string>;
    };
  } catch {
    return false;
  }

  const platformPackage = esbuildPlatformPackage();
  if (!packageInfo.optionalDependencies?.[platformPackage]) return false;

  const platformPackagePath = path.join(root, 'node_modules', ...platformPackage.split('/'));
  if (fs.existsSync(platformPackagePath)) return false;

  appendJobLog(
    job.id,
    `The optional esbuild package ${platformPackage} is missing. Repairing dependencies.`
  );

  const code = await runCommand(job.id, IS_WINDOWS ? 'npm.cmd' : 'npm', [
    'install',
    '--include=optional',
    '--package-lock=false',
    '--no-save',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
  ], {
    cwd: root,
    env: childEnvironment('install'),
    timeoutMs: INSTALL_TIMEOUT_MS,
    shell: IS_WINDOWS,
    onLine: (line) => appendJobLog(job.id, line),
  });

  if (isCancelled(job.id)) return false;
  if (code === 124) {
    throw new ImportError('TIMEOUT', 'Esbuild dependency repair took too long and was stopped.');
  }
  if (code !== 0) {
    throw new ImportError(
      'INSTALL_FAILED',
      'The missing esbuild platform package could not be installed.'
    );
  }
  if (!fs.existsSync(platformPackagePath)) {
    throw new ImportError(
      'INSTALL_FAILED',
      `npm completed but ${platformPackage} was not installed. Check the project lockfile and npm configuration.`
    );
  }

  return true;
}

async function runRemotion(
  job: JobRecord,
  project: ProjectRecord,
  root: string,
  outputAbsolute: string
): Promise<number> {
  const entryPoint = project.entryPoint;
  if (!entryPoint) throw new ImportError('NO_ENTRY_POINT', 'No entry point was detected.');

  const localBin = path.join(root, 'node_modules', '.bin', IS_WINDOWS ? 'remotion.cmd' : 'remotion');
  const hasLocalBin = fs.existsSync(localBin);

  const command = hasLocalBin ? localBin : IS_WINDOWS ? 'npx.cmd' : 'npx';
  const baseArgs = hasLocalBin
    ? ['render', entryPoint, job.compositionId, outputAbsolute]
    : ['--no-install', 'remotion', 'render', entryPoint, job.compositionId, outputAbsolute];

  const args = [
    ...baseArgs,
    `--concurrency=${RENDER_CONCURRENCY}`,
    `--gl=${GL}`,
    '--codec=h264',
    '--log=info',
    '--overwrite',
  ];

  if (process.env.REMOTION_CHROMIUM_FLAGS) {
    args.push(`--chromium-flags=${process.env.REMOTION_CHROMIUM_FLAGS}`);
  }

  appendJobLog(job.id, `Command: ${command} ${args.join(' ')}`);

  const startMs = Date.now();
  let lastEmit = 0;

  return runCommand(job.id, command, args, {
    cwd: root,
    env: childEnvironment('render'),
    timeoutMs: RENDER_TIMEOUT_MS,
    shell: IS_WINDOWS,
    onLine: (line) => {
      appendJobLog(job.id, line);

      const lower = line.toLowerCase();
      let nextStatus: JobRecord['status'] | null = null;
      if (lower.includes('bundl')) nextStatus = 'bundling';
      else if (lower.includes('encoded') || lower.includes('encod')) nextStatus = 'encoding';
      else if (lower.includes('rendering') || lower.includes('rendered')) nextStatus = 'rendering';

      const currentJob = getJob(job.id);
      if (nextStatus && currentJob && currentJob.status !== nextStatus && !isCancelled(job.id)) {
        updateJob(job.id, { status: nextStatus });
      }

      const frames = parseFrameProgress(line);
      if (!frames) return;
      if (isCancelled(job.id)) return;

      const elapsedMs = Date.now() - startMs;
      const fps = elapsedMs > 0 ? frames.rendered / (elapsedMs / 1000) : 0;
      const total = frames.total > 0 ? frames.total : currentJob?.progress.totalFrames ?? 0;
      const percent = total > 0 ? Math.min(99, Math.round((frames.rendered / total) * 1000) / 10) : 0;

      const progress: Partial<JobProgress> = {
        percent,
        framesRendered: frames.rendered,
        totalFrames: total,
        fps: Math.round(fps * 10) / 10,
        elapsedMs,
        etaMs: fps > 0 && total > frames.rendered ? Math.round(((total - frames.rendered) / fps) * 1000) : 0,
      };

      const now = Date.now();
      if (now - lastEmit >= 250 || percent >= 99) {
        lastEmit = now;
        updateJob(job.id, { progress });
      }
    },
  });
}

function parseFrameProgress(line: string): { rendered: number; total: number } | null {
  const specific = line.match(/(?:rendering|rendered|encoded|encoding|frames?)\D{0,30}(\d+)\s*\/\s*(\d+)/i);
  const match = specific ?? line.match(/\b(\d+)\s*\/\s*(\d+)\b/);
  if (!match) return null;
  const rendered = Number(match[1]);
  const total = Number(match[2]);
  if (!Number.isFinite(rendered) || !Number.isFinite(total)) return null;
  if (total <= 0 || rendered < 0 || rendered > total) return null;
  return { rendered, total };
}

interface CommandOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  shell?: boolean;
  onLine: (line: string) => void;
}

function runCommand(
  jobId: string,
  command: string,
  args: string[],
  options: CommandOptions
): Promise<number> {
  return new Promise((resolve) => {
    const running = queueState().running.get(jobId);
    let settled = false;
    let buffer = '';
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const finish = (code: number): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (running) running.child = null;
      if (buffer.trim()) options.onLine(buffer);
      resolve(code);
    };

    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: options.shell ?? false,
      detached: !IS_WINDOWS,
    });

    if (running) running.child = child;

    timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, options.timeoutMs);

    const handleChunk = (chunk: Buffer): void => {
      buffer += chunk.toString('utf-8');
      const parts = buffer.split(/\r\n|\r|\n/);
      buffer = parts.pop() ?? '';
      for (const line of parts) {
        if (line.trim()) options.onLine(line);
      }
      if (buffer.length > 8000) {
        options.onLine(buffer);
        buffer = '';
      }
    };

    child.stdout?.on('data', handleChunk);
    child.stderr?.on('data', handleChunk);

    child.on('error', (error) => {
      options.onLine(`Failed to start ${command}: ${String(error)}`);
      finish(1);
    });

    child.on('close', (code) => {
      if (buffer.trim()) {
        options.onLine(buffer);
        buffer = '';
      }
      finish(timedOut ? 124 : code ?? 1);
    });
  });
}
