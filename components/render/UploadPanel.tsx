'use client';

import { useRef, useState, type DragEvent } from 'react';

interface UploadPanelProps {
  maxUploadMb: number;
  onFile: (file: File) => void;
}

export function UploadPanel({ maxUploadMb, onFile }: UploadPanelProps): JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleDragOver = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>): void => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) onFile(file);
  };

  return (
    <section className="panel" aria-labelledby="upload-heading">
      <div className="panel-head">
        <div>
          <h2 id="upload-heading">Upload a project</h2>
          <p className="panel-subtitle">A ZIP of the Remotion project, including package.json.</p>
        </div>
      </div>

      <div
        className={`dropzone${dragging ? ' is-dragging' : ''}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <svg className="dropzone-icon" width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M12 16V4m0 0 4 4m-4-4L8 8" />
          <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
        </svg>
        <h3>Drop a project ZIP</h3>
        <p>Up to {maxUploadMb} MB. Only .zip archives. The server checks every entry before extracting.</p>
        <button type="button" className="btn btn-primary" onClick={() => inputRef.current?.click()}>
          Choose ZIP
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".zip,application/zip"
          className="hidden-input"
          aria-label="Choose a project ZIP"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onFile(file);
            event.target.value = '';
          }}
        />
      </div>

      <p className="hint" style={{ marginTop: '14px' }}>
        Rendering executes the project&rsquo;s code. Only upload projects you trust.
      </p>
    </section>
  );
}
