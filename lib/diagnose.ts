import type { JobDiagnosis, JobDiagnosisLine } from './types';

/**
 * Turns Remotion / React / npm output into one plain-language explanation.
 *
 * The goal is not to classify every possible failure, but to tell a non-technical
 * person what broke, where, and what to change. When nothing matches, the last
 * meaningful error line is surfaced instead of a generic "render failed".
 */

const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;

function clean(line: string): string {
  return line.replace(ANSI, '').replace(/\r/g, '');
}

interface ProjectFrame {
  file: string;
  line: number;
}

interface ExcerptEntry {
  number: number;
  text: string;
}

interface ExcerptGroup {
  start: number;
  end: number;
  entries: ExcerptEntry[];
}

function projectFrames(lines: string[]): ProjectFrame[] {
  const frames: ProjectFrame[] = [];
  const seen = new Set<string>();

  for (const raw of lines) {
    const line = clean(raw);
    if (line.includes('node_modules')) continue;

    const rawMatch = line.match(
      /\(?((?:\.\/)?(?:src|app|components|remotion|public|lib)\/[^():\s]+\.(?:tsx?|jsx?|mjs|cjs)):(\d+)(?::\d+)?\)?/
    );
    if (!rawMatch) continue;

    // Extract groups manually to avoid TS indexed-access warnings.
    const full = rawMatch![0];
    const file = rawMatch![1]!.replace(/^\.\//, '');
    const frame = rawMatch![2]!;
    const key = file + ':' + frame;
    if (seen.has(key)) continue;
    seen.add(key);
    frames.push({ file, line: Number(frame) });
  }

  return frames;
}

function excerptGroups(lines: string[]): ExcerptGroup[] {
  const groups: ExcerptGroup[] = [];
  let entries: ExcerptEntry[] = [];

  const flush = (): void => {
    if (entries.length === 0) return;
    groups.push({
      start: entries[0]!.number,
      end: entries[entries.length - 1]!.number,
      entries,
    });
    entries = [];
  };

  for (const raw of lines) {
    const line = clean(raw);
    const match = line.match(/^\s*(\d+)\s*[│|]\s?(.*)$/);

    if (!match) {
      flush();
      continue;
    }

    const number: number = Number(match[1]);
    const previous = entries[entries.length - 1];
    if (previous && number !== previous.number + 1) flush();
    entries.push({ number, text: match[2]!.replace(/\s+$/, '') });
  }

  flush();
  return groups;
}

interface HookSpot {
  line: number;
  text: string;
  returnLine: number | null;
}

const HOOK_CALL = /(?:^|[={(\s])(use[A-Z][A-Za-z0-9_]*)\s*\(/;

function findConditionalHook(group: ExcerptGroup | null): HookSpot | null {
  if (!group || group.entries.length === 0) return null;
  for (let index = 0; index < group.entries.length; index += 1) {
    const entry = group.entries[index] as ExcerptEntry;
    if (!/\breturn\b/.test(entry.text)) continue;

    for (let next = index + 1; next < group.entries.length; next += 1) {
      const candidate = group.entries[next];
      if (HOOK_CALL.test(candidate!.text)) {
        return { line: candidate!.number, text: candidate!.text, returnLine: entry!.number };
      }
    }
  }

  for (let index = group.entries.length - 1; index >= 0; index -= 1) {
    const entry = group.entries[index];
    if (HOOK_CALL.test(entry!.text)) {
      return { line: entry!.number, text: entry!.text, returnLine: null };
    }
  }

  return null;
}

function pickHookGroup(groups: ExcerptGroup[]): ExcerptGroup | null {
  for (let index = groups.length - 1; index >= 0; index -= 1) {
    const g = groups[index];
    if (g && g.entries && g.entries.some((entry) => HOOK_CALL.test(entry!.text))) return g;
  }
  return groups.length > 0 ? (groups[groups.length - 1] as ExcerptGroup | null) : null;
}

function toDiagnosisLines(
  group: ExcerptGroup | null,
  highlight: number | null
): JobDiagnosisLine[] {
  if (!group || group!.entries.length === 0) return [];
  return group!.entries
    .slice(0, 12)
    .map((entry) => ({
      number: entry.number,
      text: entry.text,
      highlight: highlight !== null && entry.number === highlight,
    }));
}

function failingFrame(text: string): number | null {
  const match =
    text.match(/while rendering frame (\d+)/i) ??
    text.match(/rendering frame (\d+)/i) ??
    text.match(/frame (\d+) (?:failed|threw)/i);
  return match ? Number(match![1]) : null;
}

function lastMeaningfulError(lines: string[]): string | null {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index];
    if (!line) continue;
    const trimmed = line.trim();
    if (trimmed.length < 8) continue;
    if (/^\s*at\s/.test(trimmed)) continue;
    if (trimmed.includes('│') || trimmed.includes('|')) continue;
    if (/^\+?\s*\S*\.mp4\b/.test(trimmed)) continue;
    if (/\b(0 errors|compiled successfully|render complete)\b/i.test(trimmed)) continue;
    if (/\b(error|failed|failure|exception|cannot|unable|not found|denied)\b/i.test(trimmed)) {
      return trimmed.length > 260 ? `${trimmed.slice(0, 257)}...` : trimmed;
    }
  }
  return null;
}

function truncateValue(value: string, max = 220): string {
  const single = value.replace(/\s+/g, ' ').trim();
  return single.length > max ? `${single.slice(0, max - 3)}...` : single;
}

export interface DiagnoseInput {
  logs: string[];
  phase: 'install' | 'render' | 'unknown';
  fallback: string;
}

export function diagnoseFailure(input: DiagnoseInput): JobDiagnosis {
  const lines = input.logs.map(clean);
  const text = lines.join('\n');
  const lower = text.toLowerCase();
  const frames = projectFrames(lines);
  const groups = excerptGroups(lines);
  const frameNumber = failingFrame(text);

  // Build result with all required fields
  const base: JobDiagnosis = {
    kind: 'unknown' as const,
    title: 'Remotion stopped unexpectedly',
    summary: 'The render stopped without a clear error message.',
    hint: 'Open the technical log below for the full output.',
    file: null,
    line: null,
    code: [],
  };

  if (/\b(took too long|timed out|timeout)\b/i.test(input.fallback) || /\btimeout\b/i.test(lower)) {
    return {
      ...base,
      kind: 'timeout' as const,
      title: 'The render hit the time limit',
      summary:
        'The server stopped this render because it ran longer than the configured limit. The project is probably fine, just large or heavy for this machine.',
      hint: 'Raise RENDER_TIMEOUT_MINUTES on the server, render a shorter composition, or lower the resolution and frame rate, then try again.',
    };
  }

  if (input.phase === 'install' || /\bnpm err!/i.test(text)) {
    const npmLine = [...lines].reverse().find((line) => /\bnpm err!/i.test(line));
    return {
      ...base,
      kind: 'install' as const,
      title: 'The project dependencies could not be installed',
      summary: npmLine
        ? 'npm stopped with: ' + truncateValue(npmLine!)
        : 'npm could not download or install the packages this project lists in package.json.',
      hint:
        'Check that every package name and version in package.json exists on the npm registry, that the server can reach registry.npmjs.org, and that a lockfile is not out of date. Then upload the ZIP again.',
    };
  }

  if (
    /#310|#300|rendered more hooks than|rendered fewer hooks than|hooks than during the previous render|hooks than expected/i.test(
      text
    )
  ) {
    const component =
      frames.find(
        (frame): frame is { file: string; line: number } => frame.file.endsWith('.tsx') && frame.file.includes('components')
      ) ??
      frames.find((frame): frame is { file: string; line: number } => frame.file.endsWith('.tsx')) ??
      frames[frames.length - 1] ?? null;
    const group = pickHookGroup(groups);
    const hook = group ? findConditionalHook(group) : null;
    const file = component?.file ?? null;
    const line = hook?.line ?? component?.line ?? null;
    const where = file ? file + ' around line ' + line : 'the component shown in the log';

    return {
      ...base,
      kind: 'react-hooks' as const,
      title: 'A component breaks the rules of React hooks',
      summary:
        'React stopped because a component ran a different number of hooks from one frame to the next. This almost always means a hook is called after an early return, so it runs on some frames but not others.',
      hint: 'Open ' + where + ' and move every hook call above the early return. The same hooks must run on every frame, even frames where the element is invisible. In practice: read the time and layout first, then return null if the element is not visible yet.',
      file,
      line,
      code: toDiagnosisLines(group, line),
    };
  }

  if (
    /failed to launch the browser|error while loading shared libraries|libnss3|libatk|libgbm|chrome-headless-shell|browser executable|target closed|browser has disconnected|protocol error/i.test(
      lower
    )
  ) {
    return {
      ...base,
      kind: 'browser' as const,
      title: 'The headless browser did not start',
      summary:
        'Remotion renders inside a headless Chrome build. On this server it either could not launch or lost its connection during rendering.',
      hint:
        'If you run the Docker image, make sure it was built from the included Dockerfile and that the container has at least 1 GB of shared memory. On a bare Linux server, install the Chromium shared libraries listed in the documentation.',
    };
  }

  if (/could not find composition|composition .* not found|no composition with|composition id .* does not exist/i.test(lower)) {
    return {
      ...base,
      kind: 'composition' as const,
      title: 'That composition could not be found',
      summary:
        'The composition selected in the browser does not exist in the project when Remotion reads it. The ZIP may have been changed after it was inspected.',
      hint: 'Upload the ZIP again so the composition list is refreshed, then choose the composition from the new list.',
    };
  }

  if (/javascript heap out of memory|err_memory|out of memory|allocation failed/i.test(lower)) {
    return {
      ...base,
      kind: 'memory' as const,
      title: 'The server ran out of memory',
      summary:
        'Remotion or Chrome needed more memory than the server could give it while rendering this frame.',
      hint:
        'Render a shorter or lower-resolution composition, close other work on the server, or raise the Node memory limit (for example NODE_OPTIONS=--max-old-space-size=4096).',
    };
  }

  if (/enospc|no space left on device|disk quota/i.test(lower)) {
    return {
      ...base,
      kind: 'disk' as const,
      title: 'The server ran out of disk space',
      summary:
        'There was not enough free space to write the rendered frames or the final MP4.',
      hint: 'Free space on the disk that holds the data directory, remove old projects and renders, then try again.',
    };
  }

  if (/error while opening encoder|could not open codec|invalid data found when processing input|ffmpeg.*(error|failed)|unknown encoder/i.test(lower)) {
    return {
      ...base,
      kind: 'codec' as const,
      title: 'The MP4 encoder failed',
      summary:
        'Remotion finished drawing frames but the H.264 encoder could not write the video file.',
      hint:
        'Make sure the FFmpeg build that ships with this Remotion version is available to the server, and try the default H.264 codec again.',
    };
  }

  if (/staticfile|err_file_not_found|failed to load resource|net::err_|404 \(not found\)/i.test(lower)) {
    return {
      ...base,
      kind: 'asset' as const,
      title: 'A file used by the project is missing',
      summary:
        'The project references an image, video, audio file or font that is not inside the ZIP.',
      hint: 'Add the missing file to the project at the path used in the code, or remove the reference, then upload a new ZIP.',
    };
  }

  if (/failed to resolve entry|entry point.*(not found|missing)|could not find.*entry|no entry point/i.test(lower)) {
    return {
      ...base,
      kind: 'entry-point' as const,
      title: 'The project entry point could not be read',
      summary:
        'Remotion could not load the file that registers the compositions.',
      hint: 'Check the remotion.entryPoint value in package.json and make sure that file exists in the ZIP.',
    };
  }

  const missingRelative = text.match(/Cannot find module ['"](\.[^'"]+)['"]/i);
  if (missingRelative) {
    return {
      ...base,
      kind: 'missing-file' as const,
      title: 'A file the project imports is missing',
      summary:
        'The project imports ' + missingRelative![1] + ', but that file is not in the ZIP.',
      hint: 'Add the missing file to the project, or correct the import path, then upload a new ZIP.',
    };
  }

  const missingPackage =
    text.match(/Cannot find module ['"]([^'"./][^'"]*)['"]/i) ??
    text.match(/Can't resolve ['"]([^'"./][^'"]*)['"]/i) ??
    text.match(/Module not found:.*?['"]([^'"./][^'"]*)['"]/i);
  if (missingPackage) {
    return {
      ...base,
      kind: 'missing-module' as const,
      title: 'The project uses a package that is not installed',
      summary:
        'The project imports ' + missingPackage![1] + ', but that package was not installed from package.json.',
      hint:
        'Add "' + missingPackage![1] + '" to the dependencies in package.json, upload the ZIP again, and let the station install it.',
    };
  }

  const lastError = lastMeaningfulError(lines);
  return {
    ...base,
    kind: 'unknown' as const,
    title: 'Remotion stopped unexpectedly',
    summary: lastError
      ? 'The last error was: ' + truncateValue(lastError)
      : truncateValue(input.fallback) || 'The render stopped without a clear error message.',
    hint:
      'Open the technical log below for the full output. If it repeats, share the last lines with whoever built the project.',
  };
}
