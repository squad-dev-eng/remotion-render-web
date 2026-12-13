'use client';

import type { JobRecord } from '@/lib/types';
import { formatDate, statusLabel, statusTone, toneClass } from './format';

interface JobHistoryProps {
  jobs: JobRecord[];
  onRefresh: () => void;
  onOpen: (job: JobRecord) => void;
}

const ACTIVE = new Set<JobRecord['status']>([
  'queued',
  'installing',
  'bundling',
  'rendering',
  'encoding',
]);

export function JobHistory({ jobs, onRefresh, onOpen }: JobHistoryProps): JSX.Element {
  return (
    <section className="panel" aria-labelledby="history-heading">
      <div className="panel-head">
        <div>
          <h2 id="history-heading">Recent renders</h2>
          <p className="panel-subtitle">Stored on this server.</p>
        </div>
        <button type="button" className="btn btn-ghost btn-small" onClick={onRefresh}>
          Refresh
        </button>
      </div>

      {jobs.length === 0 ? (
        <p className="empty">No renders on this server yet.</p>
      ) : (
        <div className="job-list">
          {jobs.map((job) => {
            const running = ACTIVE.has(job.status);
            return (
              <div className="job" key={job.id} data-active={running ? 'true' : 'false'}>
                <div className="job-top">
                  <span className="job-name">{job.projectName}</span>
                  <span className={toneClass(statusTone(job.status))}>{statusLabel(job.status)}</span>
                </div>
                <span className="job-meta">
                  {job.compositionId} / {formatDate(job.createdAt)}
                  {running ? ` / ${job.progress.percent.toFixed(0)}%` : ''}
                </span>

                {running && (
                  <div className="job-progress" aria-hidden="true">
                    <span style={{ width: `${Math.max(2, Math.min(100, job.progress.percent))}%` }} />
                  </div>
                )}

                <div className="job-actions">
                  {job.status === 'completed' && (
                    <>
                      <a
                        href={`/api/jobs/${job.id}/download?inline=1`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Play
                      </a>
                      <a href={`/api/jobs/${job.id}/download`}>Download MP4</a>
                    </>
                  )}
                  <button type="button" className="link-button" onClick={() => onOpen(job)}>
                    {running ? 'Watch progress' : job.status === 'completed' ? 'Open result' : 'Open details'}
                  </button>
                </div>

                {job.status === 'failed' && job.error && <p className="hint job-error">{job.error}</p>}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
