'use client';

import { useState } from 'react';
import type { JobRecord, ProjectRecord } from '@/lib/types';
import { LogView } from './LogView';
import { RenderProgress } from './RenderProgress';
import { formatBytes, formatElapsed, statusLabel, statusTone } from './format';

interface RenderPanelProps {
  project: ProjectRecord;
  job: JobRecord | null;
  selected: string;
  live: boolean;
  canRender: boolean;
  allowInstall: boolean;
  onStart: () => void;
  onCancel: () => void;
  onRenderAgain: () => void;
  onReset: () => void;
}

const ACTIVE_STATUSES = new Set(['queued', 'installing', 'bundling', 'rendering', 'encoding']);

function badgeClass(tone: 'ok' | 'warn' | 'danger' | 'neutral'): string {
  if (tone === 'ok') return 'badge badge-ok';
  if (tone === 'danger') return 'badge badge-danger';
  if (tone === 'warn') return 'badge badge-warn';
  return 'badge';
}

function CopyGuidance({ text }: { text: string }): JSX.Element {
  const [label, setLabel] = useState('Copy fix guidance');

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setLabel('Copied');
    } catch {
      setLabel('Copy failed');
    }
    setTimeout(() => setLabel('Copy fix guidance'), 2200);
  };

  return (
    <button type="button" className="btn btn-ghost" onClick={() => void copy()}>
      {label}
    </button>
  );
}

export function RenderPanel({
  project,
  job,
  selected,
  live,
  canRender,
  allowInstall,
  onStart,
  onCancel,
  onRenderAgain,
  onReset,
}: RenderPanelProps): JSX.Element {
  if (job && ACTIVE_STATUSES.has(job.status)) {
    const composition = project.compositions.find((item) => item.id === job.compositionId) ?? null;
    return <RenderProgress job={job} composition={composition} live={live} onCancel={onCancel} />;
  }

  if (job && job.status === 'completed') {
    return (
      <section className="panel" aria-labelledby="result-heading">
        <div className="panel-head">
          <div>
            <h2 id="result-heading">Render complete</h2>
            <p className="panel-subtitle">
              {job.projectName} / {job.compositionId}
            </p>
          </div>
          <span className="badge badge-ok">Completed</span>
        </div>

        <video
          className="result-video"
          controls
          preload="metadata"
          src={`/api/jobs/${job.id}/download?inline=1`}
        >
          Your browser cannot play this MP4.
        </video>

        <dl className="metrics">
          <div>
            <dt>output size</dt>
            <dd>{formatBytes(job.outputBytes)}</dd>
          </div>
          <div>
            <dt>rendered frames</dt>
            <dd>{job.progress.framesRendered}</dd>
          </div>
          <div>
            <dt>elapsed</dt>
            <dd>{formatElapsed(job.progress.elapsedMs)}</dd>
          </div>
          <div>
            <dt>job</dt>
            <dd>{job.id.slice(4, 12)}</dd>
          </div>
        </dl>

        <div className="render-actions">
          <a className="btn btn-primary" href={`/api/jobs/${job.id}/download`}>
            Download MP4
          </a>
          <a
            className="btn btn-ghost"
            href={`/api/jobs/${job.id}/download?inline=1`}
            target="_blank"
            rel="noreferrer"
          >
            Play in new tab
          </a>
          <button type="button" className="btn btn-ghost" onClick={onRenderAgain} disabled={!canRender}>
            Render again
          </button>
          <button type="button" className="btn btn-ghost" onClick={onReset}>
            Start over
          </button>
        </div>

        <details className="log-details">
          <summary>Technical log ({job.logCount} lines)</summary>
          <LogView lines={job.logs} />
        </details>
      </section>
    );
  }

  if (job && (job.status === 'failed' || job.status === 'cancelled')) {
    const diagnosis = job.diagnosis;
    const percent = Math.round(job.progress.percent);
    const stoppedEarly = job.progress.framesRendered > 0;

    const guidance = diagnosis
      ? [
          diagnosis.title,
          '',
          diagnosis.summary,
          diagnosis.file
            ? `\nFile: ${diagnosis.file}${diagnosis.line ? `:${diagnosis.line}` : ''}`
            : '',
          `\nHow to fix: ${diagnosis.hint}`,
        ]
          .filter(Boolean)
          .join('\n')
      : '';

    return (
      <section className="panel failure-panel" aria-labelledby="failed-heading">
        <div className="panel-head">
          <div>
            <h2 id="failed-heading">
              {job.status === 'failed' ? 'The render stopped' : 'Render cancelled'}
            </h2>
            <p className="panel-subtitle">
              {job.projectName} / {job.compositionId}
            </p>
          </div>
          <span className={badgeClass(statusTone(job.status))}>{statusLabel(job.status)}</span>
        </div>

        {stoppedEarly && (
          <p className="failure-progress">
            Stopped at frame {job.progress.framesRendered.toLocaleString()} of{' '}
            {job.progress.totalFrames.toLocaleString()} ({percent}%). Nothing was saved as a video.
          </p>
        )}

        {job.status === 'cancelled' ? (
          <p className="failure-summary">
            You stopped this render before it finished, so there is no video. You can start it again
            whenever you are ready.
          </p>
        ) : diagnosis ? (
          <>
            <div className="failure-hero">
              <h3>{diagnosis.title}</h3>
              <p className="failure-summary">{diagnosis.summary}</p>
            </div>

            {(diagnosis.file || diagnosis.code.length > 0) && (
              <div className="diagnosis">
                <div className="diagnosis-head">
                  <span>Where it broke</span>
                  {diagnosis.file && (
                    <code>
                      {diagnosis.file}
                      {diagnosis.line ? `:${diagnosis.line}` : ''}
                    </code>
                  )}
                </div>
                {diagnosis.code.length > 0 && (
                  <pre className="diagnosis-code">
                    {diagnosis.code.map((line) => (
                      <span className="code-line" data-highlight={line.highlight} key={line.number}>
                        <span className="code-number">{String(line.number).padStart(3, ' ')}</span>
                        <span className="code-text">{line.text}</span>
                      </span>
                    ))}
                  </pre>
                )}
              </div>
            )}

            <div className="diagnosis-hint">
              <strong>How to fix it</strong>
              <p>{diagnosis.hint}</p>
            </div>
          </>
        ) : (
          <p className="failure-summary">
            {job.error ?? 'The render stopped before the reason was recorded. Open the log below.'}
          </p>
        )}

        <div className="render-actions">
          {job.status === 'failed' && (
            <button type="button" className="btn btn-primary" onClick={onStart} disabled={!canRender}>
              Try again
            </button>
          )}
          {job.status === 'cancelled' && (
            <button type="button" className="btn btn-primary" onClick={onStart} disabled={!canRender}>
              Start render
            </button>
          )}
          {guidance && <CopyGuidance text={guidance} />}
          <button type="button" className="btn btn-ghost" onClick={onReset}>
            Start over
          </button>
        </div>

        <details className="log-details">
          <summary>Technical log ({job.logCount} lines)</summary>
          <LogView lines={job.logs} />
        </details>
      </section>
    );
  }

  return (
    <section className="panel" aria-labelledby="render-heading">
      <div className="panel-head">
        <div>
          <h2 id="render-heading">Render</h2>
          <p className="panel-subtitle">
            {selected ? `Composition ${selected}` : 'Choose a composition above.'}
          </p>
        </div>
        <span className={canRender ? 'badge badge-ok' : 'badge badge-warn'}>
          {canRender ? 'Ready' : 'Blocked'}
        </span>
      </div>

      <p className="hint">
        Renders run one at a time. The first render installs dependencies and downloads a headless
        browser, so it takes longer than later renders of the same project.
      </p>
      {!allowInstall && (
        <p className="hint" style={{ marginTop: '8px' }}>
          Dependency installation is disabled on this server. The project must ship with node_modules.
        </p>
      )}
      {!canRender && (
        <p className="hint" style={{ marginTop: '8px' }}>
          This project needs an entry point and at least one composition before it can render.
        </p>
      )}

      <div className="render-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={onStart}
          disabled={!canRender || !selected || !project.entryPoint}
        >
          Start render
        </button>
      </div>
    </section>
  );
}
