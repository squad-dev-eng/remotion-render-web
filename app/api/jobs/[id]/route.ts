import { NextResponse, type NextRequest } from 'next/server';
import { getJob } from '@/lib/job-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface Context {
  params: { id: string };
}

export async function GET(_request: NextRequest, { params }: Context): Promise<NextResponse> {
  const job = getJob(params.id);
  if (!job) return NextResponse.json({ error: 'Job not found.' }, { status: 404 });
  return NextResponse.json({ job });
}
