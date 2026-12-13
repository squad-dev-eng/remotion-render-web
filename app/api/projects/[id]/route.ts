import fsp from 'node:fs/promises';
import path from 'node:path';
import { NextResponse, type NextRequest } from 'next/server';
import { deleteProject, getProject } from '@/lib/project-store';
import { deleteJobsForProject, listJobs } from '@/lib/job-store';
import { cancelRender } from '@/lib/render-manager';
import { OUTPUTS_DIR } from '@/lib/paths';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface Context {
  params: { id: string };
}

export async function GET(_request: NextRequest, { params }: Context): Promise<NextResponse> {
  const project = getProject(params.id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  return NextResponse.json({ project });
}

export async function DELETE(_request: NextRequest, { params }: Context): Promise<NextResponse> {
  const project = getProject(params.id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });

  const projectJobs = listJobs(200).filter((job) => job.projectId === params.id);
  const active = projectJobs.filter(
    (job) =>
      job.status === 'queued' ||
      job.status === 'installing' ||
      job.status === 'bundling' ||
      job.status === 'rendering' ||
      job.status === 'encoding'
  );
  for (const job of active) cancelRender(job.id);

  try {
    for (const job of projectJobs) {
      await fsp.rm(path.join(OUTPUTS_DIR, job.id), { recursive: true, force: true });
    }
    await deleteProject(params.id);
  } catch (error) {
    console.error(`Failed to remove project ${params.id}:`, error);
    return NextResponse.json(
      { error: 'The project could not be fully removed. Check the server logs and try again.' },
      { status: 500 }
    );
  }
  deleteJobsForProject(params.id);

  return NextResponse.json({ ok: true });
}
