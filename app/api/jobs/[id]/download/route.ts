import { createReadStream } from 'node:fs';
import fsp from 'node:fs/promises';
import { Readable } from 'node:stream';
import { NextResponse, type NextRequest } from 'next/server';
import { getJob } from '@/lib/job-store';
import { resolveDataPath } from '@/lib/paths';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface Context {
  params: { id: string };
}

function parseRange(
  header: string | null,
  size: number
): { start: number; end: number } | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;

  const rawStart = match[1] ?? '';
  const rawEnd = match[2] ?? '';

  if (!rawStart && !rawEnd) return null;

  let start: number;
  let end: number;

  if (!rawStart) {
    // Suffix range: last N bytes.
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd ? Number(rawEnd) : size - 1;
  }

  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  if (start < 0 || end < start || start >= size) return null;
  return { start, end: Math.min(end, size - 1) };
}

export async function GET(request: NextRequest, { params }: Context): Promise<Response | NextResponse> {
  const job = getJob(params.id);
  if (!job) return NextResponse.json({ error: 'Job not found.' }, { status: 404 });
  if (job.status !== 'completed' || !job.outputFile) {
    return NextResponse.json({ error: 'This render has no downloadable video yet.' }, { status: 409 });
  }

  let absolute: string;
  try {
    absolute = resolveDataPath(job.outputFile);
  } catch {
    return NextResponse.json({ error: 'The output path is invalid.' }, { status: 500 });
  }

  let size: number;
  try {
    size = (await fsp.stat(absolute)).size;
  } catch {
    return NextResponse.json({ error: 'The rendered file is missing from storage.' }, { status: 404 });
  }

  const inline = request.nextUrl.searchParams.get('inline') === '1';
  const prettyName = `${job.projectName}-${job.compositionId}.mp4`.replace(/[^\w.\- ]+/g, '_');
  const asciiName = prettyName.replace(/[^\x20-\x7e]/g, '_');
  const disposition = `${inline ? 'inline' : 'attachment'}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(prettyName)}`;

  const range = parseRange(request.headers.get('range'), size);
  if (range) {
    const { start, end } = range;
    const stream = Readable.toWeb(createReadStream(absolute, { start, end })) as unknown as ReadableStream<Uint8Array>;
    return new Response(stream, {
      status: 206,
      headers: {
        'Content-Type': 'video/mp4',
        'Content-Length': String(end - start + 1),
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Accept-Ranges': 'bytes',
        'Content-Disposition': disposition,
        'Cache-Control': 'no-store',
      },
    });
  }

  const stream = Readable.toWeb(createReadStream(absolute)) as unknown as ReadableStream<Uint8Array>;
  return new Response(stream, {
    headers: {
      'Content-Type': 'video/mp4',
      'Content-Length': String(size),
      'Accept-Ranges': 'bytes',
      'Content-Disposition': disposition,
      'Cache-Control': 'no-store',
    },
  });
}
