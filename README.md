# Remotion Render Station (web edition)

A self-hosted web app that turns a Remotion project ZIP into an MP4. Upload the
project, the server inspects it, installs its dependencies when needed, runs the
real Remotion CLI, and streams the finished video back to the browser.

This is the browser-based counterpart of the Windows desktop app. It renders on
the machine that runs the server — no cloud rendering, no developer machine, no
simulated jobs.

## What it does

- Accepts a Remotion project ZIP, with validation before extraction.
- Detects the project root, entry point, compositions, resolution, fps, duration,
  lockfile and assets without executing project code.
- Installs dependencies with npm (`ci` when a lockfile exists), lifecycle scripts
  disabled.
- Renders a chosen composition with the real Remotion CLI and streams progress
  over server-sent events.
- Cancels jobs, enforces timeouts, keeps a job history, and serves the MP4 with
  HTTP range support for in-browser playback and download.
- Runs one render at a time by default, so small servers are not overwhelmed.
- Shows total app storage and per-project disk usage in the renderer, with a
  delete action for project files, known render outputs, and job history.

## Quick start

```bash
npm install
cp .env.example .env
npm run dev
```

Open <http://localhost:3000/render>, upload a ZIP, choose a composition and press
**Start render**.

### Production

```bash
npm install
npm run build
npm start
```

Set `PORT` to change the port. `npm start` serves the production build on
`http://localhost:3000` by default.

### Node.js hosting such as Render

The Node service must install Chromium's shared libraries before starting the
app. On a Debian/Ubuntu build image, use this build command:

```bash
bash scripts/install-render-deps.sh && npm ci --include=optional && npm run build
```

Use `npm start` as the start command. The script must run as root during the
build; it does not install anything into the uploaded project. The optional
package install prevents esbuild from missing its platform-specific binary.

For a Blueprint deployment, `render.yaml` at the repository root contains a
ready-made Web Service configuration. In Render Dashboard, choose **Blueprint**
and connect this repository, or paste the build/start commands above into an
existing service.

### Docker

```bash
docker compose up --build
```

The image includes the Chromium libraries Remotion needs. Data lives in the
`render-data` volume. The container runs as a non-root user.

## How a render runs

1. `POST /api/projects` writes the ZIP to `.data/uploads/` and validates entry
   count, unpacked size, per-file size, duplicate paths, symlinks and traversal.
2. The archive is extracted to `.data/projects/<id>/files/`. Detection reads
   `package.json` and source statically.
3. `POST /api/projects/<id>/render` creates a job. The queue runs one job at a
   time by default.
4. If `node_modules` is missing, the server runs `npm ci` (lockfile) or
   `npm install`, with `--include=optional --ignore-scripts --no-audit --no-fund`
   and a restricted environment. Optional packages are required because esbuild
   uses platform-specific binaries such as `@esbuild/linux-x64`.
5. The project's local Remotion CLI renders the composition with
   `--concurrency=1 --gl=swangle --codec=h264`. Output goes to
   `.data/outputs/<job>/<composition>.mp4`.
6. Progress and logs are pushed over `GET /api/jobs/<id>/events`. The video is
   served from `GET /api/jobs/<id>/download` with range requests.

## Configuration

Copy `.env.example` to `.env` and adjust as needed. The important values:

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATA_DIR` | `./.data` | Uploads, projects, cache, jobs and outputs |
| `MAX_UPLOAD_MB` | `512` | Largest accepted ZIP |
| `MAX_ZIP_ENTRIES` | `20000` | Maximum entries in a ZIP |
| `MAX_UNCOMPRESSED_MB` | `2048` | Maximum unpacked size |
| `MAX_FILE_MB` | `1024` | Maximum size of one unpacked file |
| `MAX_CONCURRENT_RENDERS` | `1` | Parallel render slots |
| `RENDER_TIMEOUT_MINUTES` | `60` | Hard per-render limit |
| `INSTALL_TIMEOUT_MINUTES` | `15` | Dependency install limit |
| `ALLOW_DEPENDENCY_INSTALL` | `true` | Set `false` to require bundled `node_modules` |
| `REMOTION_GL` | `swangle` | Chromium graphics backend |
| `REMOTION_CHROMIUM_FLAGS` | unset | JSON passed to `--chromium-flags` |

## Offline use

Remotion downloads a pinned Chrome Headless Shell into each project's
`node_modules/.remotion/` on the first render, and npm needs the registry the
first time a project's dependencies are installed. After that, the extracted
project and its dependencies stay in `.data/`, so re-rendering the same project
does not need the network.

Do not assume a brand-new project with never-downloaded dependencies can render
offline. Provision it once while online, or set `ALLOW_DEPENDENCY_INSTALL=false`
and upload projects that already contain `node_modules`.

## Security

Rendering a Remotion project executes its code, and installing dependencies runs
npm on the uploaded project. This app is **not** a sandbox.

- Only upload projects you trust.
- The app has no built-in authentication. Put it behind an authenticating proxy
  or a firewall, or bind it to localhost.
- Child processes receive a reduced environment (no server secrets).
- ZIP entries are validated before writing: absolute paths, `..`, control
  characters, symlinks and duplicates are rejected.
- For untrusted uploads, run each render in a disposable container or VM with
  CPU, memory, disk and network limits.

The UI repeats the execution warning before upload.

## Project layout

```
app/                 Next.js App Router pages and API routes
components/          Landing page, docs and renderer UI
lib/
  zip.ts             ZIP validation and extraction
  detector.ts        Static project detection
  safe-eval.ts       Tiny arithmetic/string evaluator (no new Function)
  project-store.ts   Project persistence and deletion
  job-store.ts       Job persistence, log capping, subscribers
  storage.ts        On-disk storage measurement
  render-manager.ts  Queue, npm install, Remotion spawn, progress, cancel
.data/               Runtime data (gitignored)
```

## API

```
GET    /api/health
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
GET    /api/jobs/:id/download        range-supported MP4 (?inline=1 for playback)
```

## Development checks

```bash
npm run typecheck
npm run build
```

Test the import pipeline by uploading a ZIP of any real Remotion project through
`/render`, or with `curl`:

```bash
curl -F "file=@my-project.zip" http://localhost:3000/api/projects
```
