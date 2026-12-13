'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { HealthInfo, JobRecord, ProjectRecord } from '@/lib/types';
import { SiteNav } from '@/components/SiteNav';
import { SiteFooter } from '@/components/SiteFooter';
import { UploadPanel } from './UploadPanel';
import { ProjectPanel } from './ProjectPanel';
import { RenderPanel } from './RenderPanel';
import { JobHistory } from './JobHistory';
import { RuntimePanel } from './RuntimePanel';
import { StoragePanel } from './StoragePanel';
import { canRenderProject } from './project-status';

type Phase = 'idle' | 'uploading' | 'ready' | 'rendering' | 'complete' | 'error';

const ACTIVE_STATUSES = new Set<JobRecord['status']>([
  'queued',
  'installing',
  'bundling',
  'rendering',
  'encoding',
]);

export function RenderApp(): JSX.Element {
  const [phase, setPhase] = useState<Phase>('idle');
  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [job, setJob] = useState<JobRecord | null>(null);
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [selected, setSelected] = useState('');
  const [uploadPercent, setUploadPercent] = useState(0);
  const [uploadName, setUploadName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [storageRefreshKey, setStorageRefreshKey] = useState(0);

  const esRef = useRef<EventSource | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);

  const refreshStorage = useCallback(() => {
    setStorageRefreshKey((current) => current + 1);
  }, []);

  const refreshJobs = useCallback(async () => {
    try {
      const response = await fetch('/api/jobs?limit=10', { cache: 'no-store' });
      if (!response.ok) return;
      const data = (await response.json()) as { jobs?: JobRecord[] };
      setJobs(Array.isArray(data.jobs) ? data.jobs : []);
    } catch {
      /* The history is non-critical. */
    }
  }, []);

  const closeStream = useCallback(() => {
    esRef.current?.close();
    esRef.current = null;
    setLive(false);
  }, []);

  const subscribe = useCallback(
    (jobId: string) => {
      esRef.current?.close();

      const loadFullJob = async (): Promise<void> => {
        try {
          const response = await fetch(`/api/jobs/${jobId}`, { cache: 'no-store' });
          if (!response.ok) return;
          const data = (await response.json()) as { job?: JobRecord };
          if (data.job) setJob(data.job);
        } catch {
          /* The live copy is still usable. */
        }
      };

      const source = new EventSource(`/api/jobs/${jobId}/events`);
      setLive(true);

      source.addEventListener('job', (event) => {
        let next: JobRecord;
        try {
          next = JSON.parse((event as MessageEvent).data) as JobRecord;
        } catch {
          return;
        }

        setJob(next);

        if (next.status === 'completed') {
          setPhase('complete');
          setError(null);
          source.close();
          esRef.current = null;
          setLive(false);
          void loadFullJob();
          void refreshJobs();
          refreshStorage();
        } else if (next.status === 'failed') {
          setPhase('error');
          setError(null);
          source.close();
          esRef.current = null;
          setLive(false);
          void loadFullJob();
          void refreshJobs();
          refreshStorage();
        } else if (next.status === 'cancelled') {
          setJob(null);
          setPhase('ready');
          source.close();
          esRef.current = null;
          setLive(false);
          void refreshJobs();
          refreshStorage();
        } else {
          setPhase('rendering');
        }
      });

      source.onopen = () => setLive(true);
      source.onerror = () => setLive(false);

      esRef.current = source;
    },
    [refreshJobs, refreshStorage]
  );

  const openJob = useCallback(
    async (target: JobRecord) => {
      xhrRef.current?.abort();
      let found: ProjectRecord | null = null;

      try {
        const response = await fetch('/api/projects', { cache: 'no-store' });
        if (response.ok) {
          const data = (await response.json()) as { projects?: ProjectRecord[] };
          found = data.projects?.find((item) => item.id === target.projectId) ?? null;
        }
      } catch {
        /* Fall back to the job on its own. */
      }

      if (!found) {
        setError('That render belongs to a project that is no longer on this server.');
        return;
      }

      setProject(found);
      setSelected(target.compositionId);
      setJob(target);
      setError(null);

      if (ACTIVE_STATUSES.has(target.status)) {
        setPhase('rendering');
        subscribe(target.id);
      } else if (target.status === 'completed') {
        setPhase('complete');
        closeStream();
      } else if (target.status === 'failed') {
        setPhase('error');
        closeStream();
      } else {
        setPhase('ready');
        closeStream();
      }
    },
    [closeStream, subscribe]
  );

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const response = await fetch('/api/health', { cache: 'no-store' });
        if (response.ok && !cancelled) {
          setHealth((await response.json()) as HealthInfo);
        }
      } catch {
        /* The renderer still works without health information. */
      }

      let list: JobRecord[] = [];
      try {
        const response = await fetch('/api/jobs?limit=10', { cache: 'no-store' });
        if (response.ok) {
          const data = (await response.json()) as { jobs?: JobRecord[] };
          list = Array.isArray(data.jobs) ? data.jobs : [];
        }
      } catch {
        /* History is optional. */
      }

      if (cancelled) return;
      setJobs(list);

      const running = list.find((item) => ACTIVE_STATUSES.has(item.status));
      if (running) {
        await openJob(running);
      }
    })();

    return () => {
      cancelled = true;
      esRef.current?.close();
      xhrRef.current?.abort();
    };
  }, [openJob]);

  const uploadFile = useCallback(
    (file: File) => {
      if (!file.name.toLowerCase().endsWith('.zip')) {
        setError('Choose a ZIP archive.');
        setPhase('error');
        return;
      }

      const maxMb = health?.maxUploadMb ?? 512;
      if (file.size > maxMb * 1024 * 1024) {
        setError(`This ZIP is larger than the ${maxMb} MB limit.`);
        setPhase('error');
        return;
      }

      xhrRef.current?.abort();
      closeStream();

      setProject(null);
      setJob(null);
      setSelected('');
      setError(null);
      setUploadPercent(0);
      setUploadName(file.name);
      setPhase('uploading');

      const xhr = new XMLHttpRequest();
      xhrRef.current = xhr;
      xhr.open('POST', '/api/projects');
      xhr.responseType = 'json';

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          setUploadPercent(Math.min(100, Math.round((event.loaded / event.total) * 100)));
        }
      };

      xhr.onload = () => {
        const data = xhr.response as { project?: ProjectRecord; error?: string } | null;
        if (xhr.status >= 200 && xhr.status < 300 && data?.project) {
          setProject(data.project);
          setSelected(data.project.compositions[0]?.id ?? '');
          setUploadPercent(100);
          setPhase('ready');
          void refreshJobs();
          refreshStorage();
        } else {
          setError(data?.error ?? 'This project could not be imported.');
          setPhase('error');
        }
      };

      xhr.onerror = () => {
        setError('The upload could not reach the server.');
        setPhase('error');
      };

      const form = new FormData();
      form.append('file', file);
      xhr.send(form);
    },
    [closeStream, health, refreshJobs, refreshStorage]
  );

  const startRender = useCallback(async () => {
    if (!project || !selected) return;

    setError(null);
    setPhase('rendering');

    try {
      const response = await fetch(`/api/projects/${project.id}/render`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ compositionId: selected }),
      });
      const data = (await response.json()) as { job?: JobRecord; error?: string };

      if (!response.ok || !data.job) {
        setError(data.error ?? 'The render could not be started.');
        setPhase('error');
        return;
      }

      setJob(data.job);
      subscribe(data.job.id);
      void refreshJobs();
    } catch {
      setError('The render could not be started.');
      setPhase('error');
    }
  }, [project, selected, subscribe, refreshJobs]);

  const cancelRender = useCallback(async () => {
    if (!job) return;
    if (!window.confirm('Stop this render? The video will not be saved.')) return;

    try {
      await fetch(`/api/jobs/${job.id}/cancel`, { method: 'POST' });
    } catch {
      /* The job will still be checked below. */
    }

    closeStream();
    setJob(null);
    setPhase('ready');
    void refreshJobs();
  }, [job, closeStream, refreshJobs]);

  const removeProject = useCallback(async () => {
    if (!project) return;
    if (!window.confirm('Remove this project, its extracted files, and its rendered videos from the server?')) return;

    try {
      const response = await fetch(`/api/projects/${project.id}`, { method: 'DELETE' });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error ?? 'The project could not be removed.');
        return;
      }

      closeStream();
      xhrRef.current?.abort();
      setProject(null);
      setJob(null);
      setSelected('');
      setPhase('idle');
      setError(null);
      setUploadPercent(0);
      setUploadName('');
      void refreshJobs();
      refreshStorage();
    } catch {
      setError('The project could not be removed.');
    }
  }, [project, closeStream, refreshJobs, refreshStorage]);

  const resetAll = useCallback(() => {
    closeStream();
    xhrRef.current?.abort();
    setProject(null);
    setJob(null);
    setSelected('');
    setPhase('idle');
    setError(null);
    setUploadPercent(0);
    setUploadName('');
    void refreshJobs();
  }, [closeStream, refreshJobs]);

  const renderAgain = useCallback(() => {
    setJob(null);
    setPhase('ready');
    setError(null);
  }, []);

  const handleProjectDeleted = useCallback(
    (projectId: string) => {
      if (project?.id === projectId) {
        closeStream();
        setProject(null);
        setJob(null);
        setSelected('');
        setPhase('idle');
        setError(null);
      }
      void refreshJobs();
    },
    [closeStream, project?.id, refreshJobs]
  );

  const canRender = project ? canRenderProject(project) : false;
  const inspecting = uploadPercent >= 100;

  return (
    <div className="app-page">
      <SiteNav />

      <main>
        <div className="container-wide app-main">
          <div className="app-heading">
            <div>
              <h1>Render a project</h1>
              <p>Upload a Remotion ZIP. The server inspects it, prepares it, and renders an MP4.</p>
            </div>
            {health && (
              <p className="runtime-note">
                Node {health.node} / {health.platform} / {health.gl} / {health.concurrency}x frames
              </p>
            )}
          </div>

          {error && (
            <div className="banner-error" role="alert" style={{ marginBottom: '20px' }}>
              <p>{error}</p>
              <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
                x
              </button>
            </div>
          )}

          <div className="workspace">
            <div className="workspace-main">
              {phase === 'uploading' ? (
                <section className="upload-card" aria-labelledby="upload-heading" aria-live="polite">
                  <div className="upload-card-head">
                    <p className="upload-kicker">{inspecting ? 'Inspecting' : 'Uploading'}</p>
                    <h2 id="upload-heading">{uploadName}</h2>
                  </div>
                  <div className="progress-track" data-indeterminate={inspecting ? 'true' : 'false'}>
                    <div
                      className="progress-fill"
                      style={{ '--progress': uploadPercent / 100 } as CSSProperties}
                    />
                  </div>
                  <p className="upload-note">
                    {inspecting
                      ? 'The archive is on the server. Unpacking it and reading the project files now. Large projects can take a minute.'
                      : `${uploadPercent}% of the archive sent to the server.`}
                  </p>
                  <ol className="upload-steps">
                    <li data-state={inspecting ? 'done' : 'active'}>Send the ZIP</li>
                    <li data-state={inspecting ? 'active' : 'pending'}>Check and unpack</li>
                    <li data-state="pending">Show the compositions</li>
                  </ol>
                </section>
              ) : project ? (
                <ProjectPanel
                  project={project}
                  selected={selected}
                  onSelect={setSelected}
                  onRemove={removeProject}
                  disabled={phase === 'rendering' || phase === 'complete'}
                />
              ) : (
                <UploadPanel maxUploadMb={health?.maxUploadMb ?? 512} onFile={uploadFile} />
              )}

              {project && (
                <RenderPanel
                  project={project}
                  job={job}
                  selected={selected}
                  live={live}
                  canRender={canRender}
                  allowInstall={health?.allowDependencyInstall ?? true}
                  onStart={() => void startRender()}
                  onCancel={() => void cancelRender()}
                  onRenderAgain={renderAgain}
                  onReset={resetAll}
                />
              )}
            </div>

            <aside className="workspace-side">
              <RuntimePanel health={health} />
              <StoragePanel
                refreshKey={storageRefreshKey}
                onProjectDeleted={handleProjectDeleted}
              />
              <JobHistory
                jobs={jobs}
                onRefresh={() => void refreshJobs()}
                onOpen={(target) => void openJob(target)}
              />
            </aside>
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
