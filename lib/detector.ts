import fs from 'node:fs';
import path from 'node:path';
import type {
  AssetInfo,
  Composition,
  DependencyInfo,
  ProjectRecord,
  Readiness,
} from './types';
import { safeEval } from './safe-eval';

const MAX_ROOT_SEARCH_DEPTH = 4;
const MAX_WALK_FILES = 5000;
const SKIP_DIRS = new Set(['node_modules', '.git', '.cache', 'dist', 'build', '.next']);

const AUDIO_EXT = /\.(mp3|wav|aac|m4a|ogg|flac)$/i;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|avif)$/i;
const VIDEO_EXT = /\.(mp4|mov|webm|mkv|avi)$/i;
const FONT_EXT = /\.(woff2?|ttf|otf|eot)$/i;

function packageLooksLikeRemotion(dir: string): boolean {
  try {
    const raw = fs.readFileSync(path.join(dir, 'package.json'), 'utf-8');
    return /"(?:remotion|@remotion\/cli)"\s*:/.test(raw);
  } catch {
    return false;
  }
}

/**
 * Find the project root inside an extracted archive.
 *
 * A ZIP can contain several package.json files (examples, tooling, nested
 * packages). Prefer the shallowest directory that actually depends on
 * Remotion; fall back to the shallowest package.json when none does.
 */
export function findProjectRoot(extractedPath: string): string | null {
  const queue: Array<{ dir: string; depth: number }> = [{ dir: extractedPath, depth: 0 }];
  const candidates: string[] = [];

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    const { dir, depth } = current;
    try {
      if (fs.existsSync(path.join(dir, 'package.json'))) {
        if (packageLooksLikeRemotion(dir)) return dir;
        candidates.push(dir);
      }
    } catch {
      /* ignore */
    }
    if (depth >= MAX_ROOT_SEARCH_DEPTH) continue;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (SKIP_DIRS.has(entry.name)) continue;
      queue.push({ dir: path.join(dir, entry.name), depth: depth + 1 });
    }
  }

  return candidates[0] ?? null;
}

const ENTRY_CANDIDATES = [
  'src/index.ts',
  'src/index.tsx',
  'src/index.js',
  'src/index.jsx',
  'src/main.ts',
  'src/main.tsx',
  'index.ts',
  'index.tsx',
  'index.js',
];

export function detectEntryPoint(projectRoot: string): string | null {
  const readPackage = (): Record<string, unknown> => {
    try {
      return JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf-8')) as Record<string, unknown>;
    } catch {
      return {};
    }
  };

  const isInside = (candidate: string): boolean => {
    const resolved = path.resolve(projectRoot, candidate);
    return resolved.startsWith(projectRoot + path.sep) && fs.existsSync(resolved);
  };

  const pkg = readPackage();
  const remotion = pkg['remotion'] as { entryPoint?: unknown } | undefined;
  if (remotion && typeof remotion.entryPoint === 'string' && isInside(remotion.entryPoint)) {
    return remotion.entryPoint;
  }

  const scripts = (pkg['scripts'] ?? {}) as Record<string, unknown>;
  for (const value of Object.values(scripts)) {
    if (typeof value !== 'string') continue;
    const match = value.match(/remotion\s+(?:render|studio|still)\s+(\S+)/);
    const candidate = match?.[1];
    if (candidate && isInside(candidate)) return candidate;
  }

  for (const candidate of ENTRY_CANDIDATES) {
    if (isInside(candidate)) return candidate;
  }
  return null;
}

export function inspectDependencies(projectRoot: string): DependencyInfo {
  let pkg: Record<string, unknown> = {};
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf-8')) as Record<string, unknown>;
  } catch {
    pkg = {};
  }

  const deps = (pkg['dependencies'] ?? {}) as Record<string, string>;
  const devDeps = (pkg['devDependencies'] ?? {}) as Record<string, string>;
  const all: Record<string, string> = { ...deps, ...devDeps };

  const remotionPackages = Object.keys(all).filter((key) => key === 'remotion' || key.startsWith('@remotion/'));
  const remotionVersion = all['remotion'] ?? all['@remotion/cli'] ?? null;

  let lockfileType: string | null = null;
  const lockCandidates: Array<[string, string]> = [
    ['package-lock.json', 'npm'],
    ['yarn.lock', 'yarn'],
    ['pnpm-lock.yaml', 'pnpm'],
    ['bun.lockb', 'bun'],
  ];
  for (const [file, type] of lockCandidates) {
    if (fs.existsSync(path.join(projectRoot, file))) {
      lockfileType = type;
      break;
    }
  }

  return {
    remotionVersion,
    reactVersion: all['react'] ?? null,
    remotionPackages,
    hasThree: Object.prototype.hasOwnProperty.call(all, 'three'),
    hasReactThreeFiber: Object.prototype.hasOwnProperty.call(all, '@react-three/fiber'),
    hasLockfile: lockfileType !== null,
    lockfileType,
  };
}

interface WalkState {
  count: number;
}

function walk(
  root: string,
  state: WalkState,
  cb: (fullPath: string, rel: string) => void,
  depth = 0
): void {
  if (depth > 6 || state.count > MAX_WALK_FILES) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (state.count > MAX_WALK_FILES) return;
    const full = path.join(root, entry.name);
    const rel = path.relative(root, full).split(path.sep).join('/');
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      walk(full, state, cb, depth + 1);
    } else {
      state.count += 1;
      cb(full, rel);
    }
  }
}

export function detectAssets(projectRoot: string): AssetInfo {
  const result: AssetInfo = {
    audio: 0,
    music: 0,
    sfx: 0,
    voiceover: 0,
    images: 0,
    videos: 0,
    fonts: 0,
    webgl: false,
    audioNotes: [],
  };

  const publicDir = path.join(projectRoot, 'public');
  if (fs.existsSync(publicDir)) {
    walk(publicDir, { count: 0 }, (_fullPath, rel) => {
      if (AUDIO_EXT.test(rel)) {
        result.audio += 1;
        const lower = rel.toLowerCase();
        if (lower.includes('music')) result.music += 1;
        if (lower.includes('sfx') || lower.includes('sound')) result.sfx += 1;
        if (lower.includes('voice') || lower.includes('vo')) result.voiceover += 1;
      } else if (IMAGE_EXT.test(rel)) {
        result.images += 1;
      } else if (VIDEO_EXT.test(rel)) {
        result.videos += 1;
      } else if (FONT_EXT.test(rel)) {
        result.fonts += 1;
      }
    });
  }

  const srcDir = path.join(projectRoot, 'src');
  if (fs.existsSync(srcDir)) {
    let webgl = false;
    const notes: string[] = [];
    walk(srcDir, { count: 0 }, (fullPath) => {
      if (!/\.(ts|tsx|js|jsx)$/.test(fullPath)) return;
      let content: string;
      try {
        content = fs.readFileSync(fullPath, 'utf-8');
      } catch {
        return;
      }
      if (/three|@react-three|WebGL|Canvas/.test(content)) webgl = true;
      if (
        /PLAY_VOICEOVER\s*=\s*true/i.test(content) &&
        /getRemotionEnvironment\(\)\.isRendering/i.test(content) &&
        notes.length === 0
      ) {
        notes.push(
          'This project plays voiceover only in preview mode. Renders may contain SFX only.'
        );
      }
    });
    result.webgl = webgl;
    result.audioNotes = notes;
  }

  return result;
}

function stripComments(source: string): string {
  let out = '';
  let i = 0;
  let quote: string | null = null;

  while (i < source.length) {
    const ch = source[i]!;
    if (quote) {
      out += ch;
      if (ch === '\\') {
        out += source[i + 1] ?? '';
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }

  return out;
}

function splitTopLevel(input: string, separator: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let quote: string | null = null;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    if (quote) {
      current += ch;
      if (ch === '\\') {
        current += input[i + 1] ?? '';
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(' || ch === '{' || ch === '[') depth += 1;
    else if (ch === ')' || ch === '}' || ch === ']') depth = Math.max(0, depth - 1);

    if (ch === separator && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }

  parts.push(current);
  return parts;
}

type ConstMap = Record<string, number | string>;

function buildConstMap(filePath: string, visited = new Set<string>()): ConstMap {
  const map: ConstMap = {};
  if (visited.has(filePath)) return map;
  visited.add(filePath);

  let content: string;
  try {
    content = stripComments(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return map;
  }

  const importRegex = /import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g;
  let match: RegExpExecArray | null;
  while ((match = importRegex.exec(content)) !== null) {
    const names = (match[1] ?? '').split(',').map((part) => part.trim()).filter(Boolean);
    const spec = match[2] ?? '';
    if (!spec.startsWith('.')) continue;
    const base = path.resolve(path.dirname(filePath), spec);
    const candidates = [
      base,
      base + '.ts',
      base + '.tsx',
      base + '.js',
      base + '.jsx',
      path.join(base, 'index.ts'),
      path.join(base, 'index.tsx'),
    ];
    const resolved = candidates.find((candidate) => fs.existsSync(candidate));
    if (!resolved) continue;
    const imported = buildConstMap(resolved, new Set(visited));
    for (const name of names) {
      const parts = name.split(/\s+as\s+/);
      const sourceName = parts[0]?.trim();
      const localName = parts[parts.length - 1]?.trim();
      if (!sourceName || !localName) continue;
      const value = imported[sourceName];
      if (value !== undefined) map[localName] = value;
    }
  }

  const constRegex = /(?:export\s+)?const\s+([^;]+);/g;
  while ((match = constRegex.exec(content)) !== null) {
    const declaration = match[1] ?? '';
    for (const part of splitTopLevel(declaration, ',')) {
      const trimmed = part.trim();
      const assignment = trimmed.match(/^([A-Za-z_$][\w$]*)\s*=\s*([\s\S]+)$/);
      if (!assignment) continue;
      const name = assignment[1]!;
      const expression = assignment[2]!.trim();
      const value = evaluateExpression(expression, map);
      if (value !== undefined) map[name] = value;
    }
  }

  return map;
}

function evaluateExpression(expression: string, scope: ConstMap): number | string | undefined {
  return safeEval(expression, scope);
}

function findRootFile(projectRoot: string): string | null {
  const candidates = [
    'src/Root.tsx',
    'src/Root.ts',
    'src/Root.jsx',
    'src/Root.js',
    'src/index.tsx',
    'src/index.ts',
    'src/index.jsx',
    'src/index.js',
  ];
  for (const candidate of candidates) {
    const full = path.join(projectRoot, candidate);
    if (!fs.existsSync(full)) continue;
    try {
      const content = fs.readFileSync(full, 'utf-8');
      if (content.includes('Composition') || content.includes('registerRoot')) return full;
    } catch {
      /* ignore */
    }
  }
  return null;
}

function readAttribute(attributes: string, name: string): { value: string; quoted: boolean } | undefined {
  const pattern = new RegExp(`(?:^|[^A-Za-z0-9_$])${name}\\s*=\\s*`);
  const match = pattern.exec(attributes);
  if (!match) return undefined;

  let index = match.index + match[0].length;
  while (index < attributes.length && /\s/.test(attributes[index]!)) index += 1;
  if (index >= attributes.length) return undefined;

  const first = attributes[index]!;

  if (first === '{') {
    let depth = 0;
    let quote: string | null = null;
    const start = index + 1;
    for (let i = index; i < attributes.length; i += 1) {
      const ch = attributes[i]!;
      if (quote) {
        if (ch === '\\') {
          i += 1;
          continue;
        }
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        quote = ch;
        continue;
      }
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) return { value: attributes.slice(start, i).trim(), quoted: false };
      }
    }
    return undefined;
  }

  if (first === '"' || first === "'") {
    const quote = first;
    let value = '';
    for (let i = index + 1; i < attributes.length; i += 1) {
      const ch = attributes[i]!;
      if (ch === '\\') {
        value += attributes[i + 1] ?? '';
        i += 1;
        continue;
      }
      if (ch === quote) return { value, quoted: true };
      value += ch;
    }
    return undefined;
  }

  let end = index;
  while (end < attributes.length && !/[\s/>]/.test(attributes[end]!)) end += 1;
  return { value: attributes.slice(index, end), quoted: false };
}

function extractCompositionAttributes(content: string): string[] {
  const blocks: string[] = [];
  let searchFrom = 0;

  while (searchFrom < content.length) {
    const open = content.indexOf('<Composition', searchFrom);
    if (open === -1) break;

    const afterTag = content[open + 12];
    if (afterTag && /[A-Za-z0-9_]/.test(afterTag)) {
      searchFrom = open + 12;
      continue;
    }

    let i = open + 12;
    let depth = 0;
    let quote: string | null = null;
    let closed = false;

    for (; i < content.length; i += 1) {
      const ch = content[i]!;
      if (quote) {
        if (ch === '\\') {
          i += 1;
          continue;
        }
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        quote = ch;
        continue;
      }
      if (ch === '{') {
        depth += 1;
        continue;
      }
      if (ch === '}') {
        depth = Math.max(0, depth - 1);
        continue;
      }
      if (depth === 0 && ch === '/' && content[i + 1] === '>') {
        blocks.push(content.slice(open + 12, i));
        searchFrom = i + 2;
        closed = true;
        break;
      }
      if (depth === 0 && ch === '>') {
        const close = content.indexOf('</Composition>', i);
        if (close === -1) {
          searchFrom = i + 1;
          closed = true;
          break;
        }
        blocks.push(content.slice(open + 12, i));
        searchFrom = close + 14;
        closed = true;
        break;
      }
    }

    if (!closed) break;
  }

  return blocks;
}

export function detectCompositions(projectRoot: string): Composition[] {
  const rootFile = findRootFile(projectRoot);
  if (!rootFile) return [];

  let content: string;
  try {
    content = stripComments(fs.readFileSync(rootFile, 'utf-8'));
  } catch {
    return [];
  }

  const constants = buildConstMap(rootFile);
  const blocks = extractCompositionAttributes(content);
  const results: Composition[] = [];
  const seen = new Set<string>();

  for (const attributes of blocks) {
    const idAttr = readAttribute(attributes, 'id');
    if (!idAttr) continue;
    const idValue = idAttr.quoted
      ? idAttr.value
      : evaluateExpression(idAttr.value, constants);
    if (idValue === undefined || idValue === null) continue;
    const id = String(idValue);
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const numeric = (name: string): number => {
      const attr = readAttribute(attributes, name);
      if (!attr) return 0;
      if (attr.quoted) return Number(attr.value) || 0;
      const value = evaluateExpression(attr.value, constants);
      return typeof value === 'number' && Number.isFinite(value) ? value : Number(attr.value) || 0;
    };

    const width = numeric('width');
    const height = numeric('height');
    const fps = numeric('fps');
    const durationInFrames = numeric('durationInFrames');

    results.push({
      id,
      width,
      height,
      fps,
      durationInFrames,
      durationSeconds: fps > 0 && durationInFrames > 0 ? durationInFrames / fps : 0,
    });
  }

  return results;
}

export interface ProjectDetection {
  projectRoot: string | null;
  entryPoint: string | null;
  dependencies: DependencyInfo;
  compositions: Composition[];
  assets: AssetInfo;
  readiness: Readiness;
  errors: string[];
  warnings: string[];
}

const EMPTY_DEPENDENCIES: DependencyInfo = {
  remotionVersion: null,
  reactVersion: null,
  remotionPackages: [],
  hasThree: false,
  hasReactThreeFiber: false,
  hasLockfile: false,
  lockfileType: null,
};

const EMPTY_ASSETS: AssetInfo = {
  audio: 0,
  music: 0,
  sfx: 0,
  voiceover: 0,
  images: 0,
  videos: 0,
  fonts: 0,
  webgl: false,
  audioNotes: [],
};

export function detectProject(projectPath: string): ProjectDetection {
  const errors: string[] = [];
  const warnings: string[] = [];

  const projectRoot = findProjectRoot(projectPath);
  if (!projectRoot) {
    return {
      projectRoot: null,
      entryPoint: null,
      dependencies: EMPTY_DEPENDENCIES,
      compositions: [],
      assets: EMPTY_ASSETS,
      readiness: 'unsupported',
      errors: ['No package.json was found. This does not look like a Remotion project.'],
      warnings,
    };
  }

  const entryPoint = detectEntryPoint(projectRoot);
  const dependencies = inspectDependencies(projectRoot);
  const compositions = detectCompositions(projectRoot);
  const assets = detectAssets(projectRoot);

  if (!entryPoint) warnings.push('No entry point was detected automatically.');
  if (compositions.length === 0) warnings.push('No compositions were detected.');
  if (!dependencies.hasLockfile) {
    warnings.push('No lockfile found. Dependency installation may be less reproducible.');
  }

  let pkg: Record<string, unknown> = {};
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf-8')) as Record<string, unknown>;
  } catch {
    errors.push('package.json could not be read.');
  }

  const deps = (pkg['dependencies'] ?? {}) as Record<string, string>;
  const devDeps = (pkg['devDependencies'] ?? {}) as Record<string, string>;
  const all: Record<string, string> = { ...deps, ...devDeps };
  const hasRemotion = Object.keys(all).some((key) => key === 'remotion' || key.startsWith('@remotion/'));

  if (!hasRemotion) {
    errors.push('Remotion is not listed as a dependency.');
  }

  let readiness: Readiness = 'ready-for-dependency-preparation';
  if (errors.length > 0) readiness = 'unsupported';
  else if (!dependencies.hasLockfile) readiness = 'missing-dependencies';
  else if (compositions.length === 0 || !entryPoint) readiness = 'needs-attention';

  return {
    projectRoot,
    entryPoint,
    dependencies,
    compositions,
    assets,
    readiness,
    errors,
    warnings,
  };
}

export type DetectedProject = Omit<ProjectRecord, 'id' | 'name' | 'originalFileName' | 'createdAt' | 'zipBytes' | 'fileCount'>;
