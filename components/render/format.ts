import type { JobStatus } from '@/lib/types';

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return 'unknown';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = value >= 10 || unit === 0 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[unit]}`;
}

export function formatElapsed(ms: number | null | undefined): string {
  if (!ms || ms <= 0) return '00:00';
  const total = Math.round(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number): string => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

export function formatEta(ms: number | null | undefined): string {
  if (!ms || ms <= 0) return 'calculating';
  const total = Math.round(ms / 1000);
  if (total < 60) return `~${total}s`;
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `~${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'unknown';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatSeconds(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return 'unknown';
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `${minutes}m ${rest}s`;
}

export function formatResolution(width: number, height: number): string {
  if (!width || !height) return 'unknown';
  return `${width} x ${height}`;
}

export function statusLabel(status: JobStatus): string {
  switch (status) {
    case 'queued':
      return 'Queued';
    case 'installing':
      return 'Installing dependencies';
    case 'bundling':
      return 'Bundling';
    case 'rendering':
      return 'Rendering';
    case 'encoding':
      return 'Encoding';
    case 'completed':
      return 'Completed';
    case 'failed':
      return 'Failed';
    case 'cancelled':
      return 'Cancelled';
    default:
      return status;
  }
}

export function statusTone(status: JobStatus): 'ok' | 'warn' | 'danger' | 'neutral' {
  if (status === 'completed') return 'ok';
  if (status === 'failed') return 'danger';
  if (status === 'cancelled') return 'warn';
  if (status === 'queued') return 'neutral';
  return 'warn';
}

export function toneClass(tone: 'ok' | 'warn' | 'danger' | 'neutral'): string {
  if (tone === 'ok') return 'badge badge-ok';
  if (tone === 'warn') return 'badge badge-warn';
  if (tone === 'danger') return 'badge badge-danger';
  return 'badge';
}
