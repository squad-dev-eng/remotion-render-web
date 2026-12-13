import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DATA_DIR, ensureDataDirs } from './paths';
import type { JobProgress, JobRecord, JobStatus } from './types';

const STORE_PATH = path.join(DATA_DIR, 'jobs.json');
const MAX_JOBS = 200;
const MAX_LOG_LINES = 500;

type Listener = (job: JobRecord) => void;

interface JobState {
  loaded: boolean;
  jobs: JobRecord[];
  subscribers: Map<string, Set<Listener>>;
  saveTimer: ReturnType<typeof setTimeout> | null;
  logTimers: Map<string, ReturnType<typeof setTimeout>>;
}

const globalForJobs = globalThis as unknown as { __renderStationJobs?: JobState };

function state(): JobState {
  if (!globalForJobs.__renderStationJobs) {
    globalForJobs.__renderStationJobs = {
      loaded: false,
      jobs: [],
      subscribers: new Map(),
      saveTimer: null,
      logTimers: new Map(),
    };
  }
  return globalForJobs.__renderStationJobs;
}

function isTerminal(status: JobStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled';
}

function isJobRecord(value: unknown): value is JobRecord {
  if (!value || typeof value !== 'object') return false;
  const job = value as Partial<JobRecord>;
  return typeof job.id === 'string' && typeof job.projectId === 'string' && typeof job.status === 'string';
}

function writeNow(current: JobState): void {
  try {
    ensureDataDirs();
    const payload = JSON.stringify(current.jobs, null, 2);
    const temp = `${STORE_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(temp, payload);
    fs.renameSync(temp, STORE_PATH);
  } catch {
    /* Persistence is best-effort; the in-memory job remains usable. */
  }
}

function load(): JobState {
  const current = state();
  if (current.loaded) return current;

  ensureDataDirs();
  let changed = false;

  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf-8')) as unknown;
      if (Array.isArray(parsed)) {
        current.jobs = parsed.filter(isJobRecord);
      }
    }
  } catch {
    current.jobs = [];
  }

  const now = new Date().toISOString();
  for (const job of current.jobs) {
    if (!isTerminal(job.status)) {
      job.status = 'failed';
      job.error = 'The server restarted before this render finished. Start it again.';
      job.diagnosis = null;
      job.completedAt = now;
      changed = true;
    }

    if (!job.updatedAt) {
      job.updatedAt = job.completedAt ?? job.startedAt ?? job.createdAt;
      changed = true;
    }
    if (job.diagnosis === undefined) {
      job.diagnosis = null;
      changed = true;
    }
    if (job.logCount !== job.logs.length) {
      job.logCount = job.logs.length;
      changed = true;
    }
  }

  if (current.jobs.length > MAX_JOBS) {
    current.jobs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    current.jobs = current.jobs.slice(0, MAX_JOBS);
    changed = true;
  }

  current.loaded = true;
  if (changed) writeNow(current);
  return current;
}

function scheduleSave(): void {
  const current = state();
  if (current.saveTimer) clearTimeout(current.saveTimer);
  current.saveTimer = setTimeout(() => {
    current.saveTimer = null;
    writeNow(current);
  }, 250);
}

function emit(job: JobRecord): void {
  const listeners = state().subscribers.get(job.id);
  if (!listeners || listeners.size === 0) return;
  for (const listener of [...listeners]) {
    try {
      listener(job);
    } catch {
      /* A broken subscriber must not break the render. */
    }
  }
}

function prune(): void {
  const current = state();
  if (current.jobs.length <= MAX_JOBS) return;
  current.jobs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  current.jobs = current.jobs.slice(0, MAX_JOBS);
}

export interface NewJobInput {
  projectId: string;
  projectName: string;
  compositionId: string;
  totalFrames: number;
}

export function createJob(input: NewJobInput): JobRecord {
  load();
  const progress: JobProgress = {
    percent: 0,
    framesRendered: 0,
    totalFrames: Math.max(0, input.totalFrames),
    fps: 0,
    elapsedMs: 0,
    etaMs: 0,
  };

  const createdAt = new Date().toISOString();
  const job: JobRecord = {
    id: `job_${randomUUID()}`,
    projectId: input.projectId,
    projectName: input.projectName,
    compositionId: input.compositionId,
    status: 'queued',
    progress,
    logs: [],
    logCount: 0,
    error: null,
    diagnosis: null,
    outputFile: null,
    outputBytes: null,
    createdAt,
    updatedAt: createdAt,
    startedAt: null,
    completedAt: null,
  };

  state().jobs.push(job);
  prune();
  scheduleSave();
  emit(job);
  return job;
}

export function getJob(id: string): JobRecord | undefined {
  return load().jobs.find((job) => job.id === id);
}

export function listJobs(limit = 20): JobRecord[] {
  return [...load().jobs]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, Math.max(1, limit));
}

export function updateJob(id: string, patch: Partial<Omit<JobRecord, 'progress'>> & { progress?: Partial<JobProgress> }): JobRecord | undefined {
  const job = getJob(id);
  if (!job) return undefined;

  Object.assign(job, patch);
  if (patch.progress) {
    job.progress = { ...job.progress, ...patch.progress };
  }
  job.updatedAt = new Date().toISOString();

  scheduleSave();
  emit(job);
  return job;
}

function cleanLine(line: string): string {
  return line
    .replace(/\u001b\[[0-9;]*[A-Za-z]/g, '')
    .replace(/\r/g, '')
    .slice(0, 2000);
}

export function appendJobLog(id: string, line: string): void {
  const job = getJob(id);
  if (!job) return;

  const cleaned = cleanLine(line).trimEnd();
  if (!cleaned) return;

  job.logs.push(cleaned);
  if (job.logs.length > MAX_LOG_LINES) {
    job.logs.splice(0, job.logs.length - MAX_LOG_LINES);
  }
  job.logCount = job.logs.length;
  job.updatedAt = new Date().toISOString();

  scheduleSave();

  const current = state();
  if (!current.logTimers.has(id)) {
    const timer = setTimeout(() => {
      current.logTimers.delete(id);
      emit(job);
    }, 350);
    current.logTimers.set(id, timer);
  }
}

export function subscribeJob(id: string, listener: Listener): () => void {
  load();
  const current = state();
  let listeners = current.subscribers.get(id);
  if (!listeners) {
    listeners = new Set();
    current.subscribers.set(id, listeners);
  }
  listeners.add(listener);

  return () => {
    const set = current.subscribers.get(id);
    if (!set) return;
    set.delete(listener);
    if (set.size === 0) current.subscribers.delete(id);
  };
}

export function deleteJobsForProject(projectId: string): void {
  const current = load();
  current.jobs = current.jobs.filter((job) => job.projectId !== projectId);
  scheduleSave();
}

export function flushJobStore(): void {
  const current = state();
  if (current.saveTimer) {
    clearTimeout(current.saveTimer);
    current.saveTimer = null;
  }
  writeNow(current);
}
