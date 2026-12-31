export type SyncMode = 'local-rsync' | 'browser-direct';

export type NavSection = 'monitor' | 'folders' | 'script' | 'history';

export type JobStatus = 'idle' | 'queued' | 'running' | 'completed' | 'skipped' | 'error' | 'cancelled';

export interface SourceFolder {
  id: string;
  label: string;
  path: string;
  enabled: boolean;
  /** Create a .zip archive locally and copy only that archive instead of individual files. */
  zipBeforeSync?: boolean;
  /** Optional custom destination path keyed by destination id. */
  destinationOverrides?: Record<string, string>;
}

export interface DestinationFolder {
  id: string;
  label: string;
  varName: string;
  path: string;
  enabled: boolean;
}

export interface ExcludeRule {
  id: string;
  pattern: string;
  enabled: boolean;
}

export interface RsyncOptions {
  archive: boolean; // -a
  compress: boolean; // -z
  verbose: boolean; // -v
  updateOnly: boolean; // --update
  ignoreErrors: boolean; // --ignore-errors
  progress2: boolean; // --info=progress2
  deleteExtraneous: boolean; // --delete
  dryRun: boolean; // --dry-run
  checksum: boolean; // --checksum
  preserveSymlinks: boolean; // --links
  humanReadable: boolean; // --human-readable
  wholeFile: boolean; // -W / --whole-file
  inplace: boolean; // --inplace
  modifyWindow1: boolean; // --modify-window=1
}

export interface SyncConfig {
  sources: SourceFolder[];
  destinations: DestinationFolder[];
  excludes: ExcludeRule[];
  options: RsyncOptions;
}

export interface ResolvedJob {
  id: string;
  sourceId: string;
  sourceLabel: string;
  sourcePath: string;
  destinationId: string;
  destinationLabel: string;
  destinationPath: string;
  isOverride: boolean;
  zipBeforeSync?: boolean;
}

export interface JobProgress {
  jobId: string;
  status: JobStatus;
  percent: number;
  bytesTransferred: number;
  totalBytes: number;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  currentFile: string;
  statusText?: string;
  filesCopied: number;
  filesSkipped: number;
  errorMessage?: string;
  startedAt?: number;
  finishedAt?: number;
}

export interface LogEntry {
  id: string;
  timestamp: number;
  level: 'info' | 'file' | 'warn' | 'error' | 'done';
  jobLabel?: string;
  message: string;
}

export interface SpeedSample {
  t: number;
  bytesPerSec: number;
}

export interface SyncRunRecord {
  id: string;
  startedAt: number;
  finishedAt: number;
  mode: SyncMode;
  dryRun: boolean;
  status: 'completed' | 'error' | 'cancelled';
  jobsTotal: number;
  jobsCompleted: number;
  jobsFailed: number;
  filesCopied: number;
  bytesTransferred: number;
  avgSpeedBytesPerSec: number;
  destinationLabels: string[];
  sourceLabels: string[];
  durationSeconds: number;
}

export interface RsyncInstallation {
  path: string;
  version: string;
  shortVersion: string;
  supportsProgress2: boolean;
  isSystemDefault: boolean;
}

export interface SystemEnvInfo {
  platform: string;
  arch?: string;
  hostname: string;
  homeDir: string;
  rsyncAvailable: boolean;
  rsyncVersion: string | null;
  rsyncShortVersion?: string | null;
  rsyncBinaryPath?: string;
  rsyncIsOutdated?: boolean;
  supportsProgress2: boolean;
  rsyncInstallations?: RsyncInstallation[];
  brewAvailable?: boolean;
  brewVersion?: string | null;
  brewPath?: string | null;
  configPath?: string;
  pathChecks: Record<string, { exists: boolean; isDirectory: boolean; readable: boolean; writable: boolean }>;
}

export interface BrowseEntry {
  name: string;
  path: string;
}

export interface BrowseResponse {
  currentPath: string;
  parentPath: string | null;
  entries: BrowseEntry[];
  error?: string;
}

export interface BrowserFolderPair {
  sourceName: string;
  sourceHandle: FileSystemDirectoryHandle | null;
  destName: string;
  destHandle: FileSystemDirectoryHandle | null;
  fileCount: number | null;
  totalBytes: number | null;
}

export interface SyncDeckDesktopBridge {
  isDesktop: true;
  pickDirectory: (options?: { title?: string; defaultPath?: string }) => Promise<string | null>;
}

declare global {
  interface Window {
    syncdeckDesktop?: SyncDeckDesktopBridge;
  }
}
