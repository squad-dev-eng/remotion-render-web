import { NextResponse } from 'next/server';
import { ensureDataDirs } from '@/lib/paths';
import { RENDER_CONCURRENCY } from '@/lib/render-manager';
import type { HealthInfo } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse<HealthInfo>> {
  let ok = true;
  try {
    ensureDataDirs();
  } catch {
    ok = false;
  }

  const info: HealthInfo = {
    ok,
    node: process.version,
    platform: `${process.platform}-${process.arch}`,
    dataDir: process.env.DATA_DIR || './.data',
    maxUploadMb: Number(process.env.MAX_UPLOAD_MB ?? 512) || 512,
    maxConcurrentRenders: Math.max(1, Number(process.env.MAX_CONCURRENT_RENDERS ?? 1) || 1),
    allowDependencyInstall: process.env.ALLOW_DEPENDENCY_INSTALL !== 'false',
    gl: process.env.REMOTION_GL || 'swangle',
    concurrency: RENDER_CONCURRENCY,
  };

  return NextResponse.json(info);
}
