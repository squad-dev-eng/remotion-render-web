import { NextResponse, type NextRequest } from 'next/server';
import { listJobs } from '@/lib/job-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const raw = Number(request.nextUrl.searchParams.get('limit') ?? 20);
  const limit = Number.isFinite(raw) ? Math.min(100, Math.max(1, Math.floor(raw))) : 20;
  return NextResponse.json({ jobs: listJobs(limit) });
}
