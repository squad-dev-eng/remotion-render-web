'use client';

import type { ProjectRecord } from '@/lib/types';
import { canRenderProject, readinessLabel, readinessTone } from './project-status';
import { formatBytes, formatResolution, formatSeconds } from './format';

interface ProjectPanelProps {
  project: ProjectRecord;
  selected: string;
  onSelect: (compositionId: string) => void;
  onRemove: () => void;
  disabled: boolean;
}

export function ProjectPanel({
  project,
  selected,
  onSelect,
  onRemove,
  disabled,
}: ProjectPanelProps): JSX.Element {
  const tone = readinessTone(project);
  const badgeClass = tone === 'ok' ? 'badge badge-ok' : tone === 'danger' ? 'badge badge-danger' : 'badge badge-warn';
  const assets = project.assets;

  return (
    <section className="panel" aria-labelledby="project-heading">
      <div className="panel-head">
        <div>
          <h2 id="project-heading">{project.name}</h2>
          <p className="panel-subtitle">{project.originalFileName}</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span className={badgeClass}>{readinessLabel(project)}</span>
          <button type="button" className="btn btn-ghost btn-small" onClick={onRemove} disabled={disabled}>
            Remove
          </button>
        </div>
      </div>

      <dl className="project-meta">
        <dt>Entry point</dt>
        <dd>{project.entryPoint ?? 'not detected'}</dd>
        <dt>Compositions</dt>
        <dd>{project.compositions.length}</dd>
        <dt>Remotion</dt>
        <dd>{project.dependencies.remotionVersion ?? 'unknown'}</dd>
        <dt>Lockfile</dt>
        <dd>{project.dependencies.lockfileType ?? 'none'}</dd>
        <dt>ZIP size</dt>
        <dd>{formatBytes(project.zipBytes)}</dd>
        <dt>Files</dt>
        <dd>{project.fileCount}</dd>
      </dl>

      <h3>Composition</h3>
      {project.compositions.length === 0 ? (
        <p className="hint">
          No compositions were detected. Check that the root file contains a Composition element.
        </p>
      ) : (
        <ul className="compositions" role="radiogroup" aria-label="Composition">
          {project.compositions.map((composition) => (
            <li key={composition.id}>
              <label className="composition" data-selected={selected === composition.id}>
                <span className="composition-label">
                  <input
                    type="radio"
                    name="composition"
                    value={composition.id}
                    checked={selected === composition.id}
                    onChange={() => onSelect(composition.id)}
                    disabled={disabled}
                  />
                  {composition.id}
                </span>
                <span className="composition-meta">
                  {formatResolution(composition.width, composition.height)}
                  {' / '}
                  {composition.fps > 0 ? `${composition.fps} fps` : 'fps unknown'}
                  {' / '}
                  {formatSeconds(composition.durationSeconds)}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}

      <div className="asset-row" aria-label="Detected assets">
        {assets.audio > 0 && <span className="chip">{assets.audio} audio</span>}
        {assets.music > 0 && <span className="chip">{assets.music} music</span>}
        {assets.sfx > 0 && <span className="chip">{assets.sfx} sfx</span>}
        {assets.voiceover > 0 && <span className="chip">{assets.voiceover} voiceover</span>}
        {assets.images > 0 && <span className="chip">{assets.images} images</span>}
        {assets.videos > 0 && <span className="chip">{assets.videos} video</span>}
        {assets.fonts > 0 && <span className="chip">{assets.fonts} fonts</span>}
        {assets.webgl && <span className="chip">WebGL</span>}
        {project.dependencies.hasThree && <span className="chip">Three.js</span>}
        {project.dependencies.hasReactThreeFiber && <span className="chip">React Three Fiber</span>}
        {assets.audio === 0 &&
          assets.images === 0 &&
          assets.videos === 0 &&
          assets.fonts === 0 &&
          !assets.webgl && <span className="chip">No assets detected</span>}
      </div>

      {(project.errors.length > 0 || project.warnings.length > 0) && (
        <ul className="issues">
          {project.errors.map((error) => (
            <li key={error} className="is-error">
              {error}
            </li>
          ))}
          {project.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
          {assets.audioNotes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}

      {!canRenderProject(project) && (
        <p className="hint" style={{ marginTop: '14px' }}>
          This project can be inspected but not rendered yet. Fix the issues above and upload it again.
        </p>
      )}
    </section>
  );
}
