import type { ProjectRecord } from '@/lib/types';

export function canRenderProject(project: ProjectRecord): boolean {
  return Boolean(project.entryPoint) && project.compositions.length > 0 && project.errors.length === 0;
}

export function readinessLabel(project: ProjectRecord): string {
  if (project.errors.length > 0) return 'Unsupported';
  if (!canRenderProject(project)) return 'Needs attention';
  return 'Ready to render';
}

export function readinessTone(project: ProjectRecord): 'ok' | 'warn' | 'danger' {
  if (project.errors.length > 0) return 'danger';
  if (!canRenderProject(project)) return 'warn';
  return 'ok';
}
