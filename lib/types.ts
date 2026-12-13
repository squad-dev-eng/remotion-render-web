export interface Composition {
  id: string;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  durationSeconds: number;
}

export interface DependencyInfo {
  remotionVersion: string | null;
  reactVersion: string | null;
  remotionPackages: string[];
  hasThree: boolean;
  hasReactThreeFiber: boolean;
  hasLockfile: boolean;
  lockfileType: string | null;
}

export interface AssetInfo {
  audio: number;
  music: number;
  sfx: number;
  voiceover: number;
  images: number;
  videos: number;
  fonts: number;
  webgl: boolean;
  audioNotes: string[];
}

export type Readiness =
  | 'ready-for-dependency-preparation'
  | 'missing-dependencies'
  | 'needs-attention'
  | 'unsupported';

export interface ProjectRecord {
  id: string;
  name: string;
  originalFileName: string;
  createdAt: string;
  /** Path relative to the project's files directory. Empty string means the files directory itself. */
  projectRoot: string;
  entryPoint: string | null;
  compositions: Composition[];
  dependencies: DependencyInfo;
  assets: AssetInfo;
  readiness: Readiness;
  errors: string[];
  warnings: string[];
  zipBytes: number;
  fileCount: number;
}

export interface StoredProjectInfo {
  id: string;
  name: string;
  originalFileName: string;
  createdAt: string;
  zipBytes: number;
  fileCount: number;
  compositionCount: number;
  readiness: Readiness;
  projectBytes: number;
  outputBytes: number;
  storageBytes: number;
  activeJobs: number;
}

export interface StorageSummary {
  measuredAt: string;
  dataDirBytes: number;
  diskTotalBytes: number;
  diskFreeBytes: number;
  projectFilesBytes: number;
  renderedFilesBytes: number;
  sharedCacheBytes: number;
  otherBytes: number;
  untrackedProjectBytes: number;
  untrackedOutputBytes: number;
  projects: StoredProjectInfo[];
}

export type JobStatus =
  | 'queued'
  | 'installing'
  | 'bundling'
  | 'rendering'
  | 'encoding'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface JobProgress {
  percent: number;
  framesRendered: number;
  totalFrames: number;
  fps: number;
  elapsedMs: number;
  etaMs: number;
}

export type JobFailureKind =
  | 'react-hooks'
  | 'install'
  | 'missing-module'
  | 'missing-file'
  | 'browser'
  | 'composition'
  | 'memory'
  | 'disk'
  | 'codec'
  | 'asset'
  | 'entry-point'
  | 'timeout'
  | 'unknown';

export interface JobDiagnosisLine {
  number: number;
  text: string;
  highlight: boolean;
}

export interface JobDiagnosis {
  kind: JobFailureKind;
  title: string;
  summary: string;
  hint: string;
  file: string | null;
  line: number | null;
  code: JobDiagnosisLine[];
}

export interface JobRecord {
  id: string;
  projectId: string;
  projectName: string;
  compositionId: string;
  status: JobStatus;
  progress: JobProgress;
  logs: string[];
  /** Total retained log lines. Live events only carry a tail, this keeps the count accurate. */
  logCount: number;
  error: string | null;
  diagnosis: JobDiagnosis | null;
  outputFile: string | null;
  outputBytes: number | null;
  createdAt: string;
  /** Touched whenever progress, status or a log line changes. Used as a liveness heartbeat. */
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface HealthInfo {
  ok: boolean;
  node: string;
  platform: string;
  dataDir: string;
  maxUploadMb: number;
  maxConcurrentRenders: number;
  allowDependencyInstall: boolean;
  gl: string;
  /** Frames Remotion renders in parallel inside one job. */
  concurrency: number;
}
