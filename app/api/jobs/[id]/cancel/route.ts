import { NextResponse, type NextRequest } from 'next/server';
import { getJob } from '@/lib/job-store';
import { cancelRender } from '@/lib/render-manager';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface Context {
  params: { id: string };
}

export async function POST(_request: NextRequest, { params }: Context): Promise<NextResponse> {
  const job = getJob(params.id);
  if (!job) return NextResponse.json({ error: 'Job not found.' }, { status: 404 });

  const cancelled = cancelRender(params.id);
  if (!cancelled) {
    return NextResponse.json({ error: 'This job is no longer running.' }, { status: 409 });
  }

  return NextResponse.json({ job: getJob(params.id) ?? null });
}
