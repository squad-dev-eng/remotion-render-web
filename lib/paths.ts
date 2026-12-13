import path from 'node:path';
import fs from 'node:fs';

const DEFAULT_DATA_DIR = path.join(process.cwd(), '.data');

export const DATA_DIR = path.resolve(process.env.DATA_DIR || DEFAULT_DATA_DIR);
export const PROJECTS_DIR = path.join(DATA_DIR, 'projects');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const OUTPUTS_DIR = path.join(DATA_DIR, 'outputs');
export const HOME_DIR = path.join(DATA_DIR, 'home');
export const CACHE_DIR = path.join(DATA_DIR, 'cache');

export function ensureDataDirs(): void {
  for (const dir of [DATA_DIR, PROJECTS_DIR, UPLOADS_DIR, OUTPUTS_DIR, HOME_DIR, CACHE_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/** Resolve a path stored relative to DATA_DIR, refusing to escape it. */
export function resolveDataPath(relativePath: string): string {
  const resolved = path.resolve(DATA_DIR, relativePath);
  if (resolved !== DATA_DIR && !resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Resolved path escapes the data directory.');
  }
  return resolved;
}

export function toDataRelative(absolutePath: string): string {
  return path.relative(DATA_DIR, absolutePath).split(path.sep).join('/');
}

export function projectFilesDir(projectId: string): string {
  return path.join(PROJECTS_DIR, projectId, 'files');
}

export function projectRootDir(projectId: string, projectRoot: string): string {
  return path.join(projectFilesDir(projectId), projectRoot);
}
