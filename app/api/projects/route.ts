import { createWriteStream } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { NextResponse, type NextRequest } from 'next/server';
import { UPLOADS_DIR, ensureDataDirs } from '@/lib/paths';
import { importProjectZip, listProjects } from '@/lib/project-store';
import { ImportError, toFriendlyMessage, type ImportErrorCode } from '@/lib/errors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_UPLOAD_BYTES = (Number(process.env.MAX_UPLOAD_MB ?? 512) || 512) * 1024 * 1024;

function statusForCode(code: ImportErrorCode | 'UPLOAD_FAILED'): number {
  switch (code) {
    case 'TOO_LARGE':
    case 'TOO_MANY_ENTRIES':
    case 'FILE_TOO_LARGE':
      return 413;
    case 'NOT_FOUND':
      return 404;
    case 'INVALID_ZIP':
    case 'CORRUPTED':
    case 'EMPTY':
    case 'PATH_TRAVERSAL':
    case 'SYMLINK':
    case 'DUPLICATE_PATH':
    case 'UNSUPPORTED_STRUCTURE':
    case 'NO_PROJECT':
      return 400;
    default:
      return 500;
  }
}

function errorResponse(message: string, code: ImportErrorCode | 'UPLOAD_FAILED', status: number) {
  return NextResponse.json({ error: message, code }, { status });
}

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({ projects: listProjects() });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  ensureDataDirs();

  const contentLength = Number(request.headers.get('content-length') ?? 0);
  if (contentLength && contentLength > MAX_UPLOAD_BYTES + 1024 * 1024) {
    return errorResponse(
      `This upload is larger than the ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB limit.`,
      'TOO_LARGE',
      413
    );
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errorResponse('The upload could not be read. Please try again.', 'UPLOAD_FAILED', 400);
  }

  const file = form.get('file');
  if (!file || typeof file === 'string') {
    return errorResponse('Choose a ZIP file to upload.', 'UPLOAD_FAILED', 400);
  }

  if (!file.name.toLowerCase().endsWith('.zip')) {
    return errorResponse('Only ZIP archives are supported.', 'INVALID_ZIP', 400);
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return errorResponse(
      `This ZIP is larger than the ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB limit.`,
      'TOO_LARGE',
      413
    );
  }

  const uploadPath = path.join(UPLOADS_DIR, `${randomUUID()}.zip`);

  try {
    let bytes = 0;
    const limiter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytes += chunk.length;
        if (bytes > MAX_UPLOAD_BYTES) {
          callback(new ImportError('TOO_LARGE', 'This upload is larger than the server limit.'));
          return;
        }
        callback(null, chunk);
      },
    });

    await pipeline(
      Readable.fromWeb(file.stream() as unknown as import('node:stream/web').ReadableStream),
      limiter,
      createWriteStream(uploadPath)
    );

    const project = await importProjectZip(uploadPath, file.name, bytes);
    return NextResponse.json({ project }, { status: 201 });
  } catch (error) {
    const message = toFriendlyMessage(error, 'This project could not be imported. Please try again.');
    const code = error instanceof ImportError ? error.code : 'UPLOAD_FAILED';
    console.error('Project import failed:', error);
    return errorResponse(message, code, statusForCode(code));
  } finally {
    await fsp.rm(uploadPath, { force: true }).catch(() => undefined);
  }
}
