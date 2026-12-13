import fsp from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import path from 'node:path';
import { CACHE_DIR, DATA_DIR, ensureDataDirs, HOME_DIR } from './paths';
import { listJobs } from './job-store';
import { listProjects } from './project-store';
import type { JobStatus, StorageSummary } from './types';

interface DirectoryTask {
  path: string;
  topLevel: string | null;
  childName: string | null;
}

interface StorageScan {
  totalBytes: number;
  topLevelBytes: Map<string, number>;
  projectBytes: Map<string, number>;
  outputBytes: Map<string, number>;
}

const ACTIVE_STATUSES = new Set<JobStatus>([
  'queued',
  'installing',
  'bundling',
  'rendering',
  'encoding',
]);

function addBytes(map: Map<string, number>, key: string, bytes: number): void {
  map.set(key, (map.get(key) ?? 0) + bytes);
}

function isNotFound(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT');
}

async function scanDataDirectory(): Promise<StorageScan> {
  const result: StorageScan = {
    totalBytes: 0,
    topLevelBytes: new Map(),
    projectBytes: new Map(),
    outputBytes: new Map(),
  };
  const pending: DirectoryTask[] = [{ path: DATA_DIR, topLevel: null, childName: null }];

  while (pending.length > 0) {
    const current = pending.pop();
    if (!current) continue;

    let entries: Dirent[];
    try {
      entries = await fsp.readdir(current.path, { withFileTypes: true });
    } catch (error) {
      if (isNotFound(error)) continue;
      throw error;
    }

    const files = entries.filter((entry) => !entry.isDirectory());
    const fileSizes = await Promise.all(
      files.map(async (entry) => {
        try {
          const stats = await fsp.lstat(path.join(current.path, entry.name));
          return { name: entry.name, size: stats.size };
        } catch (error) {
          if (isNotFound(error)) return null;
          throw error;
        }
      })
    );

    for (const file of fileSizes) {
      if (!file) continue;
      result.totalBytes += file.size;
      if (!current.topLevel) continue;

      addBytes(result.topLevelBytes, current.topLevel, file.size);
      if (current.topLevel === 'projects' && current.childName) {
        addBytes(result.projectBytes, current.childName, file.size);
      } else if (current.topLevel === 'outputs' && current.childName) {
        addBytes(result.outputBytes, current.childName, file.size);
      }
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      pending.push({
        path: path.join(current.path, entry.name),
        topLevel: current.topLevel ?? entry.name,
        childName: current.topLevel && !current.childName ? entry.name : current.childName,
      });
    }
  }

  return result;
}

export async function getStorageSummary(): Promise<StorageSummary> {
  ensureDataDirs();
  const [scan, diskStats] = await Promise.all([scanDataDirectory(), fsp.statfs(DATA_DIR)]);
  const projects = listProjects();
  const jobs = listJobs(200);
  const outputBytesByProject = new Map<string, number>();
  const activeJobsByProject = new Map<string, number>();

  for (const job of jobs) {
    if (ACTIVE_STATUSES.has(job.status)) {
      activeJobsByProject.set(job.projectId, (activeJobsByProject.get(job.projectId) ?? 0) + 1);
    }
    const outputBytes = scan.outputBytes.get(job.id) ?? 0;
    if (outputBytes > 0) {
      outputBytesByProject.set(
        job.projectId,
        (outputBytesByProject.get(job.projectId) ?? 0) + outputBytes
      );
    }
  }

  const trackedProjectBytes = projects.reduce(
    (total, project) => total + (scan.projectBytes.get(project.id) ?? 0),
    0
  );
  const trackedOutputBytes = jobs.reduce(
    (total, job) => total + (scan.outputBytes.get(job.id) ?? 0),
    0
  );
  const projectFilesBytes = scan.topLevelBytes.get('projects') ?? 0;
  const renderedFilesBytes = scan.topLevelBytes.get('outputs') ?? 0;
  const sharedCacheBytes =
    (scan.topLevelBytes.get(path.basename(CACHE_DIR)) ?? 0) +
    (scan.topLevelBytes.get(path.basename(HOME_DIR)) ?? 0);

  return {
    measuredAt: new Date().toISOString(),
    dataDirBytes: scan.totalBytes,
    diskTotalBytes: diskStats.bsize * diskStats.blocks,
    diskFreeBytes: diskStats.bsize * diskStats.bavail,
    projectFilesBytes,
    renderedFilesBytes,
    sharedCacheBytes,
    otherBytes: Math.max(
      0,
      scan.totalBytes - projectFilesBytes - renderedFilesBytes - sharedCacheBytes
    ),
    untrackedProjectBytes: Math.max(0, projectFilesBytes - trackedProjectBytes),
    untrackedOutputBytes: Math.max(0, renderedFilesBytes - trackedOutputBytes),
    projects: projects.map((project) => {
      const projectBytes = scan.projectBytes.get(project.id) ?? 0;
      const outputBytes = outputBytesByProject.get(project.id) ?? 0;
      return {
        id: project.id,
        name: project.name,
        originalFileName: project.originalFileName,
        createdAt: project.createdAt,
        zipBytes: project.zipBytes,
        fileCount: project.fileCount,
        compositionCount: project.compositions.length,
        readiness: project.readiness,
        projectBytes,
        outputBytes,
        storageBytes: projectBytes + outputBytes,
        activeJobs: activeJobsByProject.get(project.id) ?? 0,
      };
    }),
  };
}
