'use client';

import { useEffect, useRef, useState } from 'react';
import type { Composition, JobRecord } from '@/lib/types';
import { formatElapsed } from './format';

interface RenderProgressProps {
  job: JobRecord;
  composition: Composition | null;
  live: boolean;
  onCancel: () => void;
}

interface Stage {
  key: string;
  label: string;
  detail: string;
}

const STAGES: Stage[] = [
  { key: 'prepare', label: 'Prepare', detail: 'Install packages' },
  { key: 'bundle', label: 'Bundle', detail: 'Compile the project' },
  { key: 'render', label: 'Render', detail: 'Draw the frames' },
  { key: 'encode', label: 'Encode', detail: 'Write the MP4' },
];

const FILM_CELLS = 52;

function stageIndexOf(job: JobRecord): number {
  switch (job.status) {
    case 'installing':
      return 0;
    case 'bundling':
      return 1;
    case 'rendering':
      return 2;
    case 'encoding':
      return 3;
    default:
      return -1;
  }
}

function CheckIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
      <path d="M3.2 8.4l3 3 6.6-6.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function humanPercent(percent: number): string {
  const clamped = Math.max(0, Math.min(100, percent));
  return clamped < 10 && clamped > 0 ? clamped.toFixed(1) : String(Math.round(clamped));
}

function humanRemaining(job: JobRecord): string {
  if (job.status === 'queued') return 'waiting';
  if (job.status === 'installing') return 'after setup';
  if (job.status === 'bundling') return 'after bundling';
  const ms = job.progress.etaMs;
  if (!ms || ms <= 0) return 'estimating';
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds <= 45) return 'under a minute';
  const minutes = Math.round(totalSeconds / 60);
  if (minutes < 60) return `about ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest > 0 ? `about ${hours}h ${rest}m` : `about ${hours}h`;
}

function describe(job: JobRecord, composition: Composition | null): { title: string; detail: string } {
  const frames = job.progress.framesRendered.toLocaleString();
  const total = job.progress.totalFrames.toLocaleString();
  const shape = composition
    ? `${composition.width} x ${composition.height} at ${composition.fps} fps`
    : 'this composition';

  switch (job.status) {
    case 'queued':
      return {
        title: 'Waiting in line',
        detail: 'Another render is finishing first. Renders run one at a time so the server stays responsive.',
      };
    case 'installing':
      return {
        title: 'Preparing the project',
        detail:
          'Installing the packages this project needs. The first render downloads them; later renders reuse them.',
      };
    case 'bundling':
      return {
        title: 'Packing the project',
        detail: 'Remotion is compiling the project into one bundle before the first frame is drawn.',
      };
    case 'rendering':
      return {
        title: `Drawing frame ${frames} of ${total}`,
        detail: `Headless Chrome is rendering ${shape}. Each frame is a full page render, so this is the slow part.`,
      };
    case 'encoding':
      return {
        title: 'Encoding the MP4',
        detail: 'FFmpeg is turning the rendered frames into the final video file.',
      };
    default:
      return { title: 'Working', detail: 'The server is preparing the render.' };
  }
}

function latestActivity(logs: string[]): string | null {
  for (let index = logs.length - 1; index >= 0; index -= 1) {
    const entry = logs[index];
    if (!entry) continue;
    const line = entry.trim();
    if (line.length < 4) continue;
    if (/^(Command:|Project root:|Entry point:|Rendering composition|Installing dependencies|Dependencies (already|installed)|Downloading from:|Error:|Warning:)/i.test(line)) {
      continue;
    }
    if (line.includes('│') || line.includes('|')) continue;
    if (/^[{}[\],]/.test(line) || line.startsWith('at ')) continue;
    return line.length > 92 ? `${line.slice(0, 89)}...` : line;
  }
  return null;
}

function ageLabel(updatedAt: string, nowMs: number): string {
  const updated = Date.parse(updatedAt);
  if (Number.isNaN(updated)) return 'just now';
  const seconds = Math.max(0, Math.round((nowMs - updated) / 1000));
  if (seconds < 3) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ago`;
}

export function RenderProgress({ job, composition, live, onCancel }: RenderProgressProps): JSX.Element {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [samples, setSamples] = useState<number[]>([]);
  const [instantFps, setInstantFps] = useState(0);
  const lastFrame = useRef<{ frames: number; at: number } | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    lastFrame.current = null;
    setSamples([]);
    setInstantFps(0);
  }, [job.id]);

  useEffect(() => {
    const frames = job.progress.framesRendered;
    const at = Date.now();
    const previous = lastFrame.current;

    if (!previous || frames < previous.frames) {
      lastFrame.current = { frames, at };
      return;
    }

    if (frames > previous.frames) {
      const elapsed = at - previous.at;
      if (elapsed > 250) {
        const instant = ((frames - previous.frames) / elapsed) * 1000;
        if (Number.isFinite(instant) && instant > 0) {
          setInstantFps(instant);
          setSamples((current) => [...current, instant].slice(-48));
        }
      }
      lastFrame.current = { frames, at };
    }
  }, [job.progress.framesRendered]);

  const percent = Math.max(0, Math.min(100, job.progress.percent));
  const percentLabel = humanPercent(percent);
  const activeStage = stageIndexOf(job);
  const { title, detail } = describe(job, composition);
  const activity = latestActivity(job.logs);
  const age = ageLabel(job.updatedAt, nowMs);

  const startedAt = job.startedAt ? Date.parse(job.startedAt) : Number.NaN;
  const liveElapsed = Number.isNaN(startedAt) ? 0 : Math.max(0, nowMs - startedAt);
  const elapsedMs = Math.max(job.progress.elapsedMs, liveElapsed);

  const frameCount = job.progress.framesRendered;
  const totalFrames = job.progress.totalFrames;
  const filledCells = Math.max(0, Math.min(FILM_CELLS, Math.floor((percent / 100) * FILM_CELLS)));
  const currentCell = percent < 100 ? filledCells : -1;

  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - percent / 100);

  const maxSample = Math.max(...samples, 1);
  const sparkPoints = samples
    .map((value, index) => {
      const x = samples.length <= 1 ? 0 : (index / (samples.length - 1)) * 100;
      const y = 26 - (value / maxSample) * 22;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const speed = instantFps > 0 ? instantFps : job.progress.fps;

  return (
    <section className="panel render-theater" aria-labelledby="progress-heading" data-status={job.status}>
      <div className="theater-head">
        <div className="theater-title">
          <p className="theater-kicker">Live render</p>
          <h2 id="progress-heading">{job.projectName}</h2>
          <p className="panel-subtitle">Composition {job.compositionId}</p>
        </div>
        <div className="live-pill" data-live={live ? 'true' : 'false'} role="status">
          <span className="live-dot" aria-hidden="true" />
          <span>{live ? 'Live' : 'Reconnecting'}</span>
          <span className="live-age">{live ? `updated ${age}` : 'retrying...'}</span>
        </div>
      </div>

      <div className="theater-grid">
        <div
          className="dial"
          data-waiting={percent <= 0 ? 'true' : 'false'}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent * 10) / 10}
          aria-valuetext={`${percentLabel}% complete, ${frameCount} of ${totalFrames} frames`}
        >
          <svg viewBox="0 0 120 120" className="dial-svg" aria-hidden="true">
            <circle className="dial-track" cx="60" cy="60" r={radius} />
            <circle
              className="dial-fill"
              cx="60"
              cy="60"
              r={radius}
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
            />
          </svg>
          <div className="dial-center">
            <span className="dial-percent">
              {percentLabel}
              <span className="dial-unit">%</span>
            </span>
            <span className="dial-sub">
              {frameCount.toLocaleString()} / {totalFrames.toLocaleString()} frames
            </span>
          </div>
        </div>

        <div className="theater-now">
          <p className="now-kicker">Right now</p>
          <p className="now-title">{title}</p>
          <p className="now-detail">{detail}</p>

          {activity && (
            <p className="activity">
              <span className="activity-label">Latest</span>
              <code>{activity}</code>
            </p>
          )}

          <dl className="theater-figures">
            <div>
              <dt>Time left</dt>
              <dd>{humanRemaining(job)}</dd>
            </div>
            <div>
              <dt>Elapsed</dt>
              <dd>{formatElapsed(elapsedMs)}</dd>
            </div>
            <div>
              <dt>Speed</dt>
              <dd>{speed > 0 ? `${speed.toFixed(1)} fps` : 'warming up'}</dd>
            </div>
          </dl>

          <div className="spark" aria-hidden="true">
            <span className="spark-label">Speed trend</span>
            {samples.length >= 2 ? (
              <svg viewBox="0 0 100 28" preserveAspectRatio="none">
                <polyline className="spark-line" points={sparkPoints} />
              </svg>
            ) : (
              <span className="spark-empty">first frames will set the pace</span>
            )}
          </div>
        </div>
      </div>

      <ol className="stage-rail">
        {STAGES.map((stage, index) => {
          const state = index < activeStage ? 'done' : index === activeStage ? 'active' : 'pending';
          return (
            <li className="stage" data-state={state} key={stage.key}>
              <span className="stage-mark" aria-hidden="true">
                {state === 'done' ? <CheckIcon /> : <span className="stage-node" />}
              </span>
              <span className="stage-text">
                <strong>{stage.label}</strong>
                <span>{stage.detail}</span>
              </span>
            </li>
          );
        })}
      </ol>

      <div className="filmstrip" aria-hidden="true">
        {Array.from({ length: FILM_CELLS }).map((_, index) => {
          const state = index < filledCells ? 'filled' : index === currentCell ? 'current' : 'pending';
          return <span className="film-cell" data-state={state} key={index} />;
        })}
      </div>
      <p className="film-caption">
        Frame timeline: {frameCount.toLocaleString()} of {totalFrames.toLocaleString()} frames drawn
      </p>

      <div className="theater-foot">
        <p className="reassure">
          <strong>This keeps running on the server.</strong> You can close this tab and come back:
          the job continues, and the renderer page picks it up again.
        </p>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Stop render
        </button>
      </div>

      <details className="log-details">
        <summary>Technical log ({job.logCount} lines)</summary>
        <p className="log-note">
          Live view shows the latest 80 lines. The full log is kept on the server after the render
          stops.
        </p>
        <pre className="log">{job.logs.join('\n') || 'Waiting for output...'}</pre>
      </details>
    </section>
  );
}
