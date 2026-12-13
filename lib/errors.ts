export type ImportErrorCode =
  | 'NOT_FOUND'
  | 'INVALID_ZIP'
  | 'CORRUPTED'
  | 'EMPTY'
  | 'TOO_LARGE'
  | 'TOO_MANY_ENTRIES'
  | 'FILE_TOO_LARGE'
  | 'UNSUPPORTED_STRUCTURE'
  | 'DUPLICATE_PATH'
  | 'PATH_TRAVERSAL'
  | 'SYMLINK'
  | 'DISK_FULL'
  | 'EXTRACTION_FAILED'
  | 'NO_PROJECT'
  | 'NO_ENTRY_POINT'
  | 'NO_COMPOSITION'
  | 'INSTALL_DISABLED'
  | 'INSTALL_FAILED'
  | 'RENDER_FAILED'
  | 'CANCELLED'
  | 'TIMEOUT';

export class ImportError extends Error {
  readonly code: ImportErrorCode;

  constructor(code: ImportErrorCode, message: string) {
    super(message);
    this.name = 'ImportError';
    this.code = code;
  }
}

export function toFriendlyMessage(error: unknown, fallback: string): string {
  if (error instanceof ImportError) return error.message;
  if (error instanceof Error && error.message) {
    if (/ENOENT|EPERM|EACCES|ENOSPC|syscall|at .*\(/i.test(error.message)) return fallback;
    return error.message;
  }
  return fallback;
}

export function isDiskFull(error: unknown): boolean {
  return (error as { code?: string } | undefined)?.code === 'ENOSPC';
}
