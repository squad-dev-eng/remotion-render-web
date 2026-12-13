import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  DATA_DIR,
  PROJECTS_DIR,
  ensureDataDirs,
  projectFilesDir,
  projectRootDir,
} from './paths';
import { detectProject, findProjectRoot } from './detector';
import { defaultExtractionLimits, extractZip, validateZip } from './zip';
import { ImportError } from './errors';
import type { ProjectRecord } from './types';

const STORE_PATH = path.join(DATA_DIR, 'projects.json');

interface ProjectState {
  loaded: boolean;
  projects: ProjectRecord[];
}

const globalForProjects = globalThis as unknown as { __renderStationProjects?: ProjectState };

function state(): ProjectState {
  if (!globalForProjects.__renderStationProjects) {
    globalForProjects.__renderStationProjects = { loaded: false, projects: [] };
  }
  return globalForProjects.__renderStationProjects;
}

function load(): ProjectState {
  const current = state();
  if (current.loaded) return current;
  ensureDataDirs();
  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf-8')) as unknown;
      if (Array.isArray(parsed)) {
        current.projects = parsed.filter(isProjectRecord);
      }
    }
  } catch {
    current.projects = [];
  }
  current.loaded = true;
  return current;
}

function isProjectRecord(value: unknown): value is ProjectRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<ProjectRecord>;
  return typeof record.id === 'string' && typeof record.name === 'string' && Array.isArray(record.compositions);
}

function save(): void {
  ensureDataDirs();
  const payload = JSON.stringify(load().projects, null, 2);
  const temp = `${STORE_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(temp, payload);
  fs.renameSync(temp, STORE_PATH);
}

export function listProjects(): ProjectRecord[] {
  return [...load().projects].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getProject(id: string): ProjectRecord | undefined {
  return load().projects.find((project) => project.id === id);
}

export function projectRootAbsolute(project: ProjectRecord): string {
  return projectRootDir(project.id, project.projectRoot);
}

function readPackageName(projectRoot: string): string | null {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf-8')) as {
      name?: unknown;
    };
    if (typeof pkg.name === 'string' && pkg.name.trim()) {
      const name = pkg.name.trim();
      return name.startsWith('@') ? name.split('/').pop() ?? name : name;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export async function importProjectZip(
  zipPath: string,
  originalFileName: string,
  zipBytes: number
): Promise<ProjectRecord> {
  ensureDataDirs();
  const id = randomUUID();
  const projectDir = path.join(PROJECTS_DIR, id);
  const filesDir = projectFilesDir(id);

  try {
    await fsp.mkdir(filesDir, { recursive: true });

    const report = await validateZip(zipPath, defaultExtractionLimits);
    await extractZip(zipPath, filesDir, defaultExtractionLimits, report.entryCount);

    const discoveredRoot = findProjectRoot(filesDir);
    if (!discoveredRoot) {
      throw new ImportError(
        'NO_PROJECT',
        'No package.json was found in this ZIP. Make sure you uploaded the project root, not only the src folder.'
      );
    }

    const detection = detectProject(discoveredRoot);
    if (!detection.projectRoot) {
      throw new ImportError('NO_PROJECT', 'This ZIP does not contain a usable Remotion project.');
    }

    const packageName = readPackageName(detection.projectRoot);
    const fallbackName = originalFileName.replace(/\.zip$/i, '').trim();
    const name = packageName || fallbackName || 'Untitled project';
    const relativeRoot = path.relative(filesDir, detection.projectRoot).split(path.sep).join('/');

    const record: ProjectRecord = {
      id,
      name,
      originalFileName,
      createdAt: new Date().toISOString(),
      projectRoot: relativeRoot,
      entryPoint: detection.entryPoint,
      compositions: detection.compositions,
      dependencies: detection.dependencies,
      assets: detection.assets,
      readiness: detection.readiness,
      errors: detection.errors,
      warnings: detection.warnings,
      zipBytes,
      fileCount: report.fileCount,
    };

    load().projects.push(record);
    save();
    return record;
  } catch (error) {
    await fsp.rm(projectDir, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

export async function deleteProject(id: string): Promise<boolean> {
  const current = load();
  const index = current.projects.findIndex((project) => project.id === id);
  if (index === -1) return false;
  const project = current.projects[index];
  if (!project) return false;

  await fsp.rm(path.join(PROJECTS_DIR, id), { recursive: true, force: true });
  current.projects.splice(index, 1);
  try {
    save();
  } catch (error) {
    current.projects.splice(index, 0, project);
    throw error;
  }
  return true;
}
