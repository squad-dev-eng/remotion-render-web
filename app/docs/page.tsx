import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteNav } from '@/components/SiteNav';
import { SiteFooter } from '@/components/SiteFooter';

export const metadata: Metadata = {
  title: 'Documentation',
  description:
    'How Remotion Render Station imports, inspects and renders a Remotion project on a Node server, plus deployment, limits and security notes.',
};

export default function DocsPage(): JSX.Element {
  return (
    <div className="app-page">
      <SiteNav />

      <main>
        <div className="container">
          <article className="doc">
            <h1>Documentation</h1>
            <p>
              Remotion Render Station is a small, self-hosted web application that turns a Remotion
              project ZIP into an MP4. It runs the real Remotion CLI on the same machine as the web
              server. Nothing is simulated: a job either produces a video file or a real error.
            </p>

            <h2>What you need</h2>
            <ul>
              <li>Node.js 20 or newer on the server.</li>
              <li>Roughly 2 GB of free disk for the runtime plus room for uploads and outputs.</li>
              <li>
                A Remotion project that runs locally. A project that cannot run with{' '}
                <code>npx remotion render</code> will not run here either.
              </li>
              <li>
                Internet access the first time a project is rendered, unless its dependencies are
                already installed and the matching headless browser has been cached.
              </li>
            </ul>

            <h2>Run it locally</h2>
            <pre>{`npm install
cp .env.example .env
npm run dev`}</pre>
            <p>
              Open <code>http://localhost:3000</code>, go to the renderer, upload a ZIP and press{' '}
              <strong>Start render</strong>. Prepared dependencies, browser binaries and outputs live
              in <code>.data/</code>.
            </p>

            <h2>Run it on a server</h2>
            <pre>{`npm install
npm run build
npm start`}</pre>
            <p>
              The app listens on port 3000 by default. Set <code>PORT</code> to change it. For a
              long-running deployment use a process manager or a container.
            </p>

            <h3>Node.js hosting such as Render</h3>
            <pre>{`bash scripts/install-render-deps.sh && npm ci --include=optional && npm run build`}</pre>
            <p>
              Use <code>npm start</code> as the start command. The build script installs Chromium
              shared libraries on Debian/Ubuntu and must run as root. It also includes optional
              packages so esbuild can load its Linux binary.
            </p>

            <h3>Docker</h3>
            <pre>{`docker compose up --build`}</pre>
            <p>
              The bundled image installs the Chromium libraries Remotion needs and stores all data in
              the <code>render-data</code> volume. The container runs as a non-root user.
            </p>

            <h2>How a render works</h2>
            <ol>
              <li>
                <strong>Upload.</strong> The ZIP is written to a temporary upload directory, then
                validated: entry count, unpacked size, per-file size, duplicate paths, symlinks and
                path traversal are checked before extraction.
              </li>
              <li>
                <strong>Inspect.</strong> Once extracted, the server reads <code>package.json</code>{' '}
                and source files statically. It finds the entry point, composition IDs, resolution,
                frame rate, duration, lockfile type and assets. Project code is not executed here.
              </li>
              <li>
                <strong>Prepare.</strong> On render, if <code>node_modules</code> is missing, the
                server runs <code>npm ci</code> when a <code>package-lock.json</code> exists and{' '}
                <code>npm install</code> otherwise, with lifecycle scripts disabled. The first
                render also downloads Remotion&rsquo;s headless browser into the project&rsquo;s
                node_modules. Optional packages are included so platform-specific binaries such as{' '}
                <code>@esbuild/linux-x64</code> are installed.
              </li>
              <li>
                <strong>Render.</strong> The Remotion CLI runs inside the project root with{' '}
                <code>--concurrency=1</code>, <code>--gl=swangle</code>, <code>--codec=h264</code>{' '}
                and <code>--overwrite</code>. Output is written to <code>.data/outputs/&lt;job&gt;/</code>.
              </li>
              <li>
                <strong>Download.</strong> The completed MP4 can be played in the browser or
                downloaded. The file is streamed with range support.
              </li>
            </ol>

            <h2>Storage and project cleanup</h2>
            <p>
              The renderer&rsquo;s <strong>Project storage</strong> panel shows the data directory
              size, free and total disk space, shared caches, and the extracted files and known
              rendered outputs for each project. Refresh the panel after other processes change
              files on the server.
            </p>
            <p>
              Use a project&rsquo;s <strong>Delete</strong> action after saving any video you need.
              It removes the extracted project, its known render outputs, and its job history.
              Shared npm and browser caches are separate and remain available to speed up future
              renders.
            </p>

            <h2>Configuration</h2>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Variable</th>
                    <th scope="col">Default</th>
                    <th scope="col">Meaning</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <code>DATA_DIR</code>
                    </td>
                    <td>
                      <code>./.data</code>
                    </td>
                    <td>Uploads, extracted projects, job records, cache and outputs.</td>
                  </tr>
                  <tr>
                    <td>
                      <code>MAX_UPLOAD_MB</code>
                    </td>
                    <td>
                      <code>512</code>
                    </td>
                    <td>Largest ZIP accepted by the upload endpoint.</td>
                  </tr>
                  <tr>
                    <td>
                      <code>MAX_ZIP_ENTRIES</code>
                    </td>
                    <td>
                      <code>20000</code>
                    </td>
                    <td>Maximum number of entries in a ZIP.</td>
                  </tr>
                  <tr>
                    <td>
                      <code>MAX_UNCOMPRESSED_MB</code>
                    </td>
                    <td>
                      <code>2048</code>
                    </td>
                    <td>Maximum total unpacked size.</td>
                  </tr>
                  <tr>
                    <td>
                      <code>MAX_FILE_MB</code>
                    </td>
                    <td>
                      <code>1024</code>
                    </td>
                    <td>Maximum size of a single unpacked file.</td>
                  </tr>
                  <tr>
                    <td>
                      <code>MAX_CONCURRENT_RENDERS</code>
                    </td>
                    <td>
                      <code>1</code>
                    </td>
                    <td>How many projects may render at the same time.</td>
                  </tr>
                  <tr>
                    <td>
                      <code>RENDER_TIMEOUT_MINUTES</code>
                    </td>
                    <td>
                      <code>60</code>
                    </td>
                    <td>Hard limit for one render, including bundling.</td>
                  </tr>
                  <tr>
                    <td>
                      <code>INSTALL_TIMEOUT_MINUTES</code>
                    </td>
                    <td>
                      <code>15</code>
                    </td>
                    <td>Hard limit for dependency installation.</td>
                  </tr>
                  <tr>
                    <td>
                      <code>ALLOW_DEPENDENCY_INSTALL</code>
                    </td>
                    <td>
                      <code>true</code>
                    </td>
                    <td>
                      Set to <code>false</code> to require projects that already contain{' '}
                      <code>node_modules</code>.
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <code>REMOTION_GL</code>
                    </td>
                    <td>
                      <code>swangle</code>
                    </td>
                    <td>Graphics backend passed to Remotion.</td>
                  </tr>
                  <tr>
                    <td>
                      <code>REMOTION_CHROMIUM_FLAGS</code>
                    </td>
                    <td>unset</td>
                    <td>
                      Optional JSON forwarded as <code>--chromium-flags</code>, for example{' '}
                      <code>{'{"no-sandbox":true}'}</code>.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <h2>Security</h2>
            <p>
              A Remotion project is a Node program. Rendering it executes its code, and dependency
              installation runs npm on a chosen project. This application is not a sandbox. Only
              upload projects you trust.
            </p>
            <ul>
              <li>The app has no accounts. Put it behind your own authentication or firewall.</li>
              <li>
                Render jobs run with a reduced environment: no server secrets are passed to the
                child process.
              </li>
              <li>
                ZIP entries are validated before extraction. Symlinks, absolute paths,{' '}
                <code>..</code> segments and duplicate entries are rejected.
              </li>
              <li>
                For untrusted uploads, run each render in a disposable container or virtual machine
                with CPU, memory, disk and network limits.
              </li>
            </ul>

            <h2>Limits and troubleshooting</h2>
            <h3>&quot;Dependencies could not be installed&quot;</h3>
            <p>
              The server could not reach the npm registry, the lockfile is inconsistent, or the
              project needs a native build step that <code>--ignore-scripts</code> skipped. Check the
              render log for the first failing package.
            </p>
            <h3>The render fails right after bundling</h3>
            <p>
              Usually the headless browser could not start. On Linux, install the Chromium shared
              libraries (the Docker image already includes them). In containers you may need{' '}
              <code>{'REMOTION_CHROMIUM_FLAGS={"no-sandbox":true}'}</code>.
            </p>
            <h3>WebGL or Three.js scenes render black</h3>
            <p>
              The default <code>swangle</code> backend is software rendering and works without a GPU,
              but it is slower. Confirm the scene renders with the same GL backend locally before
              treating it as a hosting problem.
            </p>
            <h3>The render was interrupted</h3>
            <p>
              Jobs left running when the server restarted are marked failed on the next boot. Start
              the render again; completed files stay in <code>.data/outputs/</code>.
            </p>

            <h2>API</h2>
            <p>The renderer uses the same endpoints, which you can call directly:</p>
            <pre>{`GET    /api/health
GET    /api/storage
GET    /api/projects
POST   /api/projects                 multipart form field: file
GET    /api/projects/:id
DELETE /api/projects/:id
POST   /api/projects/:id/render      { "compositionId": "Main" }
GET    /api/jobs?limit=20
GET    /api/jobs/:id
GET    /api/jobs/:id/events          server-sent events
POST   /api/jobs/:id/cancel
GET    /api/jobs/:id/download        range-supported MP4`}</pre>

            <p>
              <Link href="/render" className="text-link">
                Open the renderer
              </Link>
            </p>
          </article>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
