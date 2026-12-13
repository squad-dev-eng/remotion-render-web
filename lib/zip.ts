import fs from 'node:fs';
import path from 'node:path';
import * as yauzl from 'yauzl';
import { ImportError, isDiskFull } from './errors';

const MB = 1024 * 1024;

function numberFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export interface ExtractionLimits {
  maxEntries: number;
  maxTotalUncompressed: number;
  maxFileSize: number;
}

export const defaultExtractionLimits: ExtractionLimits = {
  maxEntries: numberFromEnv('MAX_ZIP_ENTRIES', 20_000),
  maxTotalUncompressed: numberFromEnv('MAX_UNCOMPRESSED_MB', 2048) * MB,
  maxFileSize: numberFromEnv('MAX_FILE_MB', 1024) * MB,
};

export interface ZipValidationReport {
  entryCount: number;
  totalUncompressed: number;
  fileCount: number;
  directoryCount: number;
}

export function normalizeEntryName(name: string): string {
  return name.replace(/\\/g, '/');
}

export function isUnsafeEntryName(name: string): boolean {
  if (name.includes('\0')) return true;
  const normalized = normalizeEntryName(name);
  if (normalized.startsWith('/')) return true;
  if (/^[a-zA-Z]:/.test(normalized)) return true;
  for (const segment of normalized.split('/')) {
    if (segment === '..') return true;
    if (/[\u0000-\u001f]/.test(segment)) return true;
  }
  return false;
}

export function isSymlinkEntry(entry: yauzl.Entry): boolean {
  const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
  return mode === 0o120000;
}

function openZip(zipPath: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(zipPath)) {
      reject(new ImportError('NOT_FOUND', 'That file could not be found. Please choose the ZIP again.'));
      return;
    }
    yauzl.open(zipPath, { lazyEntries: true }, (err, zipfile) => {
      if (err || !zipfile) {
        reject(new ImportError('INVALID_ZIP', 'This file is not a valid ZIP archive.'));
        return;
      }
      resolve(zipfile);
    });
  });
}

export function validateZip(
  zipPath: string,
  limits: ExtractionLimits = defaultExtractionLimits
): Promise<ZipValidationReport> {
  return openZip(zipPath).then(
    (zipfile) =>
      new Promise<ZipValidationReport>((resolve, reject) => {
        let entryCount = 0;
        let fileCount = 0;
        let directoryCount = 0;
        let totalUncompressed = 0;
        const seen = new Set<string>();

        const fail = (error: ImportError): void => {
          try {
            zipfile.close();
          } catch {
            /* ignore */
          }
          reject(error);
        };

        zipfile.on('error', () => {
          fail(new ImportError('CORRUPTED', 'This ZIP archive is damaged and cannot be read.'));
        });

        zipfile.on('end', () => {
          if (entryCount === 0) {
            fail(new ImportError('EMPTY', 'This ZIP file is empty. Please choose a project ZIP.'));
            return;
          }
          resolve({ entryCount, totalUncompressed, fileCount, directoryCount });
        });

        zipfile.on('entry', (entry: yauzl.Entry) => {
          entryCount += 1;
          if (entryCount > limits.maxEntries) {
            fail(new ImportError('TOO_MANY_ENTRIES', 'This ZIP contains too many files to import safely.'));
            return;
          }

          const name = normalizeEntryName(entry.fileName);

          if (isUnsafeEntryName(entry.fileName)) {
            fail(new ImportError('PATH_TRAVERSAL', 'This ZIP contains an unsafe file path and cannot be imported.'));
            return;
          }

          if (isSymlinkEntry(entry)) {
            fail(new ImportError('SYMLINK', 'This ZIP contains links or special files that are not supported.'));
            return;
          }

          const isDir = entry.fileName.endsWith('/');
          const dedupeKey = isDir ? name.replace(/\/+$/, '') + '/' : name;
          if (seen.has(dedupeKey)) {
            fail(new ImportError('DUPLICATE_PATH', 'This ZIP contains duplicate entries and cannot be imported safely.'));
            return;
          }
          seen.add(dedupeKey);

          if (isDir) {
            directoryCount += 1;
          } else {
            fileCount += 1;
            totalUncompressed += entry.uncompressedSize;
            if (entry.uncompressedSize > limits.maxFileSize) {
              fail(new ImportError('FILE_TOO_LARGE', 'This ZIP contains a file that is too large to import.'));
              return;
            }
            if (totalUncompressed > limits.maxTotalUncompressed) {
              fail(new ImportError('TOO_LARGE', 'This ZIP is too large when unpacked. Please use a smaller project.'));
              return;
            }
          }

          zipfile.readEntry();
        });

        zipfile.readEntry();
      })
  );
}

export interface ExtractResult {
  fileCount: number;
  totalBytes: number;
}

export function extractZip(
  zipPath: string,
  destDir: string,
  limits: ExtractionLimits = defaultExtractionLimits,
  totalEntries = 0,
  onProgress?: (percent: number) => void
): Promise<ExtractResult> {
  const destRoot = path.resolve(destDir);

  return openZip(zipPath).then(
    (zipfile) =>
      new Promise<ExtractResult>((resolve, reject) => {
        let processed = 0;
        let fileCount = 0;
        let totalBytes = 0;
        let settled = false;

        const done = (result: ExtractResult): void => {
          if (settled) return;
          settled = true;
          try {
            zipfile.close();
          } catch {
            /* ignore */
          }
          onProgress?.(100);
          resolve(result);
        };

        const fail = (error: ImportError): void => {
          if (settled) return;
          settled = true;
          try {
            zipfile.close();
          } catch {
            /* ignore */
          }
          reject(error);
        };

        zipfile.on('error', (err) => {
          if (isDiskFull(err)) {
            fail(new ImportError('DISK_FULL', 'The server is out of disk space.'));
          } else {
            fail(new ImportError('CORRUPTED', 'This ZIP archive was damaged while being read.'));
          }
        });

        zipfile.on('end', () => done({ fileCount, totalBytes }));

        zipfile.on('entry', (entry: yauzl.Entry) => {
          const name = normalizeEntryName(entry.fileName);

          if (isUnsafeEntryName(entry.fileName) || isSymlinkEntry(entry)) {
            fail(new ImportError('UNSUPPORTED_STRUCTURE', 'This ZIP contains unsupported entries.'));
            return;
          }

          const target = path.resolve(destRoot, name);
          if (target !== destRoot && !target.startsWith(destRoot + path.sep)) {
            fail(new ImportError('PATH_TRAVERSAL', 'This ZIP contains an unsafe file path.'));
            return;
          }

          const isDir = entry.fileName.endsWith('/');

          const advance = (): void => {
            processed += 1;
            if (totalEntries > 0) {
              onProgress?.(Math.min(99, Math.round((processed / totalEntries) * 100)));
            }
            zipfile.readEntry();
          };

          if (isDir) {
            fs.promises
              .mkdir(target, { recursive: true })
              .then(advance)
              .catch(() => fail(new ImportError('EXTRACTION_FAILED', 'Some project files could not be extracted.')));
            return;
          }

          fs.promises
            .mkdir(path.dirname(target), { recursive: true })
            .then(() =>
              extractFile(
                zipfile,
                entry,
                target,
                limits.maxFileSize,
                limits.maxTotalUncompressed - totalBytes
              )
            )
            .then(({ bytes }) => {
              fileCount += 1;
              totalBytes += bytes;
              advance();
            })
            .catch((error) => {
              if (error instanceof ImportError) fail(error);
              else if (isDiskFull(error)) fail(new ImportError('DISK_FULL', 'The server is out of disk space.'));
              else fail(new ImportError('EXTRACTION_FAILED', 'Some project files could not be extracted.'));
            });
        });

        zipfile.readEntry();
      })
  );
}

function extractFile(
  zipfile: yauzl.ZipFile,
  entry: yauzl.Entry,
  target: string,
  maxFileSize = Number.MAX_SAFE_INTEGER,
  remainingBudget = Number.MAX_SAFE_INTEGER
): Promise<{ bytes: number }> {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    let settled = false;

    zipfile.openReadStream(entry, (err, readStream) => {
      if (err || !readStream) {
        reject(new ImportError('CORRUPTED', 'A file inside the ZIP could not be read.'));
        return;
      }

      const writeStream = fs.createWriteStream(target);

      const cleanup = (): void => {
        readStream.destroy();
        writeStream.destroy();
      };

      readStream.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > maxFileSize || bytes > remainingBudget) {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new ImportError('FILE_TOO_LARGE', 'A file inside this ZIP is larger than expected.'));
        }
      });

      readStream.on('error', () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new ImportError('CORRUPTED', 'A file inside the ZIP could not be read.'));
      });

      writeStream.on('error', (writeErr) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (isDiskFull(writeErr)) {
          reject(new ImportError('DISK_FULL', 'The server is out of disk space.'));
        } else {
          reject(new ImportError('EXTRACTION_FAILED', 'A file could not be saved.'));
        }
      });

      writeStream.on('finish', () => {
        if (settled) return;
        settled = true;
        resolve({ bytes });
      });

      readStream.pipe(writeStream);
    });
  });
}
