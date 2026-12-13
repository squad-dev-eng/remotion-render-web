'use client';

import Link from 'next/link';
import type { HealthInfo } from '@/lib/types';

export function RuntimePanel({ health }: { health: HealthInfo | null }): JSX.Element {
  return (
    <section className="panel" aria-labelledby="runtime-heading">
      <div className="panel-head">
        <div>
          <h2 id="runtime-heading">Server</h2>
          <p className="panel-subtitle">Runtime and limits.</p>
        </div>
        {health && !health.ok && <span className="badge badge-danger">Storage unavailable</span>}
      </div>

      {!health ? (
        <p className="empty">Checking server&hellip;</p>
      ) : (
        <div className="runtime">
          <div className="runtime-row">
            <span>Node</span>
            <span>{health.node}</span>
          </div>
          <div className="runtime-row">
            <span>Platform</span>
            <span>{health.platform}</span>
          </div>
          <div className="runtime-row">
            <span>Graphics</span>
            <span>{health.gl}</span>
          </div>
          <div className="runtime-row">
            <span>Render slots</span>
            <span>{health.maxConcurrentRenders}</span>
          </div>
          <div className="runtime-row">
            <span>Frame workers</span>
            <span>{health.concurrency}</span>
          </div>
          <div className="runtime-row">
            <span>Dependency install</span>
            <span>{health.allowDependencyInstall ? 'enabled' : 'disabled'}</span>
          </div>
          <div className="runtime-row">
            <span>Upload limit</span>
            <span>{health.maxUploadMb} MB</span>
          </div>
        </div>
      )}

      <div className="panel-divider" />
      <Link href="/docs" className="text-link">
        Deployment and security notes
      </Link>
    </section>
  );
}
