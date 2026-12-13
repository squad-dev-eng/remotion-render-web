'use client';

import { useCallback, useEffect, useState } from 'react';
import type { StorageSummary, StoredProjectInfo } from '@/lib/types';
import { formatBytes, formatDate } from './format';

interface StoragePanelProps {
  refreshKey: number;
  onProjectDeleted: (projectId: string) => void;
}

function displayBytes(bytes: number): string {
  return bytes > 0 ? formatBytes(bytes) : '0 B';
}

export function StoragePanel({ refreshKey, onProjectDeleted }: StoragePanelProps): JSX.Element {
  const [storage, setStorage] = useState<StorageSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/storage', { cache: 'no-store' });
      const data = (await response.json()) as { storage?: StorageSummary; error?: string };
      if (!response.ok || !data.storage) {
        setError(data.error ?? 'Storage usage could not be loaded.');
        return;
      }
      setStorage(data.storage);
      setError(null);
    } catch {
      setError('Storage usage could not be loaded. Check the server connection and retry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh, refreshKey]);

  const removeProject = async (project: StoredProjectInfo): Promise<void> => {
    const activeMessage =
      project.activeJobs > 0
        ? ` This will also stop ${project.activeJobs} active render${project.activeJobs === 1 ? '' : 's'}.`
        : '';
    const confirmed = window.confirm(
      `Permanently delete "${project.name}", its ${displayBytes(project.storageBytes)} of project and rendered files, and its job history?${activeMessage} This cannot be undone.`
    );
    if (!confirmed) return;

    setDeletingId(project.id);
    setError(null);
    try {
      const response = await fetch(`/api/projects/${project.id}`, { method: 'DELETE' });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        setError(data?.error ?? 'The project could not be deleted.');
        return;
      }

      onProjectDeleted(project.id);
      await refresh();
    } catch {
      setError('The project could not be deleted. Check the server connection and retry.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="panel" aria-labelledby="storage-heading">
      <div className="panel-head">
        <div>
          <h2 id="storage-heading">Project storage</h2>
          <p className="panel-subtitle">Usage inside the app data directory.</p>
        </div>
        <button type="button" className="btn btn-ghost btn-small" onClick={() => void refresh()} disabled={loading}>
          {loading ? 'Checking' : 'Refresh'}
        </button>
      </div>

      {error && (
        <p className="storage-error" role="alert">
          {error}
        </p>
      )}

      {storage ? (
        <>
          <div className="storage-total">
            <span>App data currently stored</span>
            <strong>{displayBytes(storage.dataDirBytes)}</strong>
          </div>
          <dl className="storage-breakdown">
            <div>
              <dt>Disk free</dt>
              <dd>{displayBytes(storage.diskFreeBytes)}</dd>
            </div>
            <div>
              <dt>Disk total</dt>
              <dd>{displayBytes(storage.diskTotalBytes)}</dd>
            </div>
            <div>
              <dt>Project files</dt>
              <dd>{displayBytes(storage.projectFilesBytes)}</dd>
            </div>
            <div>
              <dt>Rendered videos</dt>
              <dd>{displayBytes(storage.renderedFilesBytes)}</dd>
            </div>
            <div>
              <dt>Shared cache</dt>
              <dd>{displayBytes(storage.sharedCacheBytes)}</dd>
            </div>
            <div>
              <dt>Other data</dt>
              <dd>{displayBytes(storage.otherBytes)}</dd>
            </div>
          </dl>
          <p className="storage-measured">Measured {formatDate(storage.measuredAt)}</p>

          {storage.untrackedProjectBytes > 0 && (
            <p className="storage-warning">
              {displayBytes(storage.untrackedProjectBytes)} belongs to project folders without a saved project record.
            </p>
          )}
          {storage.untrackedOutputBytes > 0 && (
            <p className="storage-warning">
              {displayBytes(storage.untrackedOutputBytes)} belongs to render folders without a saved job record.
            </p>
          )}

          <h3 className="storage-list-heading">Projects on this server ({storage.projects.length})</h3>
          {storage.projects.length === 0 ? (
            <p className="empty">No stored projects.</p>
          ) : (
            <ul className="storage-project-list">
              {storage.projects.map((project) => (
                <li className="storage-project" key={project.id}>
                  <div className="storage-project-heading">
                    <div>
                      <h4>{project.name}</h4>
                      <p title={project.originalFileName}>{project.originalFileName}</p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-danger btn-small"
                      onClick={() => void removeProject(project)}
                      disabled={deletingId !== null}
                    >
                      {deletingId === project.id ? 'Deleting' : 'Delete'}
                    </button>
                  </div>
                  <dl className="storage-project-info">
                    <div>
                      <dt>Stored total</dt>
                      <dd>{displayBytes(project.storageBytes)}</dd>
                    </div>
                    <div>
                      <dt>Project files</dt>
                      <dd>{displayBytes(project.projectBytes)}</dd>
                    </div>
                    <div>
                      <dt>Rendered videos</dt>
                      <dd>{displayBytes(project.outputBytes)}</dd>
                    </div>
                    <div>
                      <dt>Original ZIP</dt>
                      <dd>{displayBytes(project.zipBytes)}</dd>
                    </div>
                    <div>
                      <dt>Files / compositions</dt>
                      <dd>
                        {project.fileCount} / {project.compositionCount}
                      </dd>
                    </div>
                    <div>
                      <dt>Readiness</dt>
                      <dd>{project.readiness.replaceAll('-', ' ')}</dd>
                    </div>
                    <div>
                      <dt>Uploaded</dt>
                      <dd>{formatDate(project.createdAt)}</dd>
                    </div>
                  </dl>
                  {project.activeJobs > 0 && (
                    <p className="storage-warning">
                      {project.activeJobs} active render{project.activeJobs === 1 ? '' : 's'} will be stopped if deleted.
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        !loading && <p className="empty">Storage information is unavailable.</p>
      )}
    </section>
  );
}
