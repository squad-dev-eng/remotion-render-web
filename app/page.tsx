import Link from 'next/link';
import { SiteNav } from '@/components/SiteNav';
import { SiteFooter } from '@/components/SiteFooter';
import { RenderConsole } from '@/components/RenderConsole';

export default function HomePage(): JSX.Element {
  return (
    <div className="app-page">
      <SiteNav />

      <main>
        <section className="container hero">
          <div className="hero-copy">
            <h1>Your Remotion project, rendered.</h1>
            <p>Upload a ZIP. The server prepares it and renders an MP4.</p>
            <div className="hero-actions">
              <Link href="/render" className="btn btn-primary">
                Open the renderer
              </Link>
              <a href="#how" className="btn btn-ghost">
                See how it works
              </a>
            </div>
            <p className="hero-note">Self-hosted. No desktop install.</p>
            <dl className="hero-facts">
              <div>
                <dt>Input</dt>
                <dd>ZIP</dd>
              </div>
              <div>
                <dt>Output</dt>
                <dd>MP4</dd>
              </div>
              <div>
                <dt>Engine</dt>
                <dd>Remotion 4.x</dd>
              </div>
            </dl>
          </div>
          <div className="hero-visual">
            <RenderConsole />
            <div className="queue">
              <div className="queue-head">
                <span>Queue</span>
                <span>1 at a time</span>
              </div>
              <ul className="queue-list">
                <li className="queue-row">
                  <span>Main</span>
                  <span className="queue-state">rendering</span>
                </li>
                <li className="queue-row">
                  <span>Reel</span>
                  <span>waiting</span>
                </li>
              </ul>
            </div>
          </div>
        </section>

        <section className="section" id="how">
          <div className="container">
            <div className="section-head">
              <h2>Upload, inspect, render, download</h2>
              <p>ZIP in, MP4 out.</p>
            </div>
            <ol className="steps">
              <li>
                <h3>Upload</h3>
                <p>Size and paths are checked.</p>
              </li>
              <li>
                <h3>Inspect</h3>
                <p>Source is read.</p>
              </li>
              <li>
                <h3>Prepare</h3>
                <p>Dependencies install.</p>
              </li>
              <li>
                <h3>Render</h3>
                <p>Remotion renders it.</p>
              </li>
              <li>
                <h3>Download</h3>
                <p>MP4 streams back.</p>
              </li>
            </ol>
          </div>
        </section>

        <section className="section">
          <div className="container">
            <div className="section-head">
              <h2>It inspects the project first</h2>
              <p>Read statically, never executed.</p>
            </div>
            <div className="split">
              <div>
                <h3>Project</h3>
                <dl className="spec">
                  <dt>Entry</dt>
                  <dd>package.json, scripts</dd>
                  <dt>Compositions</dt>
                  <dd>id, size, fps</dd>
                  <dt>Remotion</dt>
                  <dd>packages, version</dd>
                  <dt>Readiness</dt>
                  <dd>ready or not</dd>
                </dl>
              </div>
              <div>
                <h3>Assets</h3>
                <dl className="spec">
                  <dt>Audio</dt>
                  <dd>music, SFX, voice</dd>
                  <dt>Media</dt>
                  <dd>images and video</dd>
                  <dt>Fonts</dt>
                  <dd>woff, ttf, otf</dd>
                  <dt>Three.js</dt>
                  <dd>three, R3F</dd>
                </dl>
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="support">
          <div className="container">
            <div className="section-head">
              <h2>What it supports</h2>
              <p>Bounded by the Remotion CLI.</p>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Input</th>
                    <th scope="col">Status</th>
                    <th scope="col">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Remotion 4.x</td>
                    <td>Rendered</td>
                    <td>
                      From <code>package.json</code> or common paths.
                    </td>
                  </tr>
                  <tr>
                    <td>React, TSX</td>
                    <td>Rendered</td>
                    <td>Installed from the lockfile.</td>
                  </tr>
                  <tr>
                    <td>Three.js, R3F</td>
                    <td>Rendered</td>
                    <td>Software GL fallback.</td>
                  </tr>
                  <tr>
                    <td>Audio, fonts, media</td>
                    <td>Rendered</td>
                    <td>Served from public/.</td>
                  </tr>
                  <tr>
                    <td>ZIP archives</td>
                    <td>Only input</td>
                    <td>Unsafe paths rejected.</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="notice notice-inline">
              <h3>Rendering runs the project&rsquo;s code</h3>
              <p>Only upload projects you trust, and isolate the server.</p>
            </div>
          </div>
        </section>

        <section className="section">
          <div className="container">
            <div className="cta">
              <div>
                <h2>Bring a ZIP. Leave with an MP4.</h2>
                <p>No terminal, no desktop install. The server handles the rest.</p>
              </div>
              <Link href="/render" className="btn btn-primary">
                Open the renderer
              </Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
