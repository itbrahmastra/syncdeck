import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FolderOpen,
  FolderSync,
  HardDrive,
  RotateCcw,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  BrowserFolderPair,
  JobProgress,
  JobStatus,
  LogEntry,
  NavSection,
  ResolvedJob,
  SpeedSample,
  SyncConfig,
  SyncMode,
  SystemEnvInfo,
} from '../types/sync';
import { formatBytes, formatDuration, formatSpeed, formatTimestamp, shortenPath } from '../lib/format';
import { supportsDirectoryPicker } from '../lib/browserSync';
import { SpeedSparkline } from './SpeedSparkline';

interface MonitorViewProps {
  config: SyncConfig;
  mode: SyncMode;
  onModeChange: (mode: SyncMode) => void;
  jobs: ResolvedJob[];
  jobProgress: Record<string, JobProgress>;
  isRunning: boolean;
  logs: LogEntry[];
  speedSamples: SpeedSample[];
  envInfo: SystemEnvInfo | null;
  browserPair: BrowserFolderPair;
  onPickBrowserSource: () => void;
  onPickBrowserDest: () => void;
  onStopSync: () => void;
  onClearLogs: () => void;
  onToggleDryRun: () => void;
  onNavigate: (section: NavSection) => void;
  onDownloadScript: () => void;
  onToggleSource: (sourceId: string) => void;
  onToggleDestination: (destId: string) => void;
  onOpenRsyncCheck: () => void;
  onResetProgress: () => void;
  runElapsedSec: number;
}

const STATUS_LABEL: Record<JobStatus, string> = {
  idle: 'Ready',
  queued: 'Queued',
  running: 'Copying',
  completed: 'Done',
  skipped: 'Skipped',
  error: 'Error',
  cancelled: 'Stopped',
};

function statusTextClass(status: JobStatus): string {
  switch (status) {
    case 'running':
      return 'text-blue-600 dark:text-blue-400 font-medium';
    case 'completed':
      return 'text-emerald-700 dark:text-emerald-400 font-medium';
    case 'error':
      return 'text-red-600 dark:text-red-400 font-medium';
    case 'cancelled':
      return 'text-amber-700 dark:text-amber-400';
    default:
      return 'text-slate-500 dark:text-slate-400';
  }
}

export function MonitorView({
  config,
  mode,
  onModeChange,
  jobs,
  jobProgress,
  isRunning,
  logs,
  speedSamples,
  envInfo,
  browserPair,
  onPickBrowserSource,
  onPickBrowserDest,
  onStopSync,
  onClearLogs,
  onToggleDryRun,
  onNavigate,
  onDownloadScript,
  onToggleSource,
  onToggleDestination,
  onOpenRsyncCheck,
  onResetProgress,
  runElapsedSec,
}: MonitorViewProps) {
  const [logFilter, setLogFilter] = useState<'all' | 'file' | 'issue'>('all');

  const summary = useMemo(() => {
    if (mode === 'browser-direct') {
      const bp = jobProgress['browser-direct'];
      return {
        percent: bp?.percent ?? 0,
        bytesTransferred: bp?.bytesTransferred ?? 0,
        totalBytes: bp?.totalBytes ?? browserPair.totalBytes ?? 0,
        speedBytesPerSec: bp?.speedBytesPerSec ?? 0,
        etaSeconds: bp?.etaSeconds ?? null,
        currentFile: bp?.currentFile ?? '',
        statusText: bp?.statusText ?? '',
        filesCopied: bp?.filesCopied ?? 0,
        filesSkipped: bp?.filesSkipped ?? 0,
        activeJobLabel:
          browserPair.sourceName && browserPair.destName
            ? `${browserPair.sourceName} → ${browserPair.destName}`
            : 'Select folders to begin',
        completedJobs: bp?.status === 'completed' ? 1 : 0,
        failedJobs: bp?.status === 'error' ? 1 : 0,
        totalJobs: 1,
      };
    }

    const totalJobs = jobs.length;
    if (totalJobs === 0) {
      return {
        percent: 0,
        bytesTransferred: 0,
        totalBytes: 0,
        speedBytesPerSec: 0,
        etaSeconds: null,
        currentFile: '',
        statusText: '',
        filesCopied: 0,
        filesSkipped: 0,
        activeJobLabel: 'No active pairs',
        completedJobs: 0,
        failedJobs: 0,
        totalJobs: 0,
      };
    }

    let percentSum = 0;
    let bytesTransferred = 0;
    let totalBytes = 0;
    let filesCopied = 0;
    let filesSkipped = 0;
    let completedJobs = 0;
    let failedJobs = 0;
    let runningJob: ResolvedJob | null = null;
    let runningProg: JobProgress | null = null;

    for (const job of jobs) {
      const p = jobProgress[job.id];
      if (!p) continue;
      if (p.status === 'completed') {
        completedJobs += 1;
        percentSum += 100;
      } else if (p.status === 'error') {
        failedJobs += 1;
        percentSum += p.percent;
      } else {
        percentSum += p.percent;
      }
      bytesTransferred += p.bytesTransferred;
      totalBytes += p.totalBytes;
      filesCopied += p.filesCopied;
      filesSkipped += p.filesSkipped;
      if (p.status === 'running') {
        runningJob = job;
        runningProg = p;
      }
    }

    const activeLabel = runningJob
      ? `${runningJob.sourceLabel} → ${runningJob.destinationLabel}`
      : completedJobs === totalJobs
        ? 'All pairs synced'
        : `${totalJobs} configured pair${totalJobs === 1 ? '' : 's'}`;

    return {
      percent: percentSum / totalJobs,
      bytesTransferred,
      totalBytes,
      speedBytesPerSec: runningProg?.speedBytesPerSec ?? 0,
      etaSeconds: runningProg?.etaSeconds ?? null,
      currentFile: runningProg?.currentFile ?? '',
      statusText: runningProg?.statusText ?? '',
      filesCopied,
      filesSkipped,
      activeJobLabel: activeLabel,
      completedJobs,
      failedJobs,
      totalJobs,
    };
  }, [mode, jobs, jobProgress, browserPair]);

  const missingHostPaths = useMemo(() => {
    if (!envInfo) return [];
    const missing: string[] = [];
    for (const job of jobs) {
      const srcCheck = envInfo.pathChecks[job.sourcePath];
      if (srcCheck && !srcCheck.exists && !missing.includes(job.sourcePath)) {
        missing.push(job.sourcePath);
      }
    }
    return missing;
  }, [envInfo, jobs]);

  const filteredLogs = useMemo(() => {
    if (logFilter === 'all') return logs;
    if (logFilter === 'file') return logs.filter((l) => l.level === 'file');
    return logs.filter((l) => l.level === 'warn' || l.level === 'error');
  }, [logs, logFilter]);

  const browserPickerSupported = supportsDirectoryPicker();
  const hasProgressState = Object.keys(jobProgress).length > 0 || speedSamples.length > 0;

  return (
    <div className="flex flex-col gap-6">
      {/* Workspace Mode & Quick Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-4">
          <div
            className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-900"
            role="tablist"
            aria-label="Sync execution mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'local-rsync'}
              disabled={isRunning}
              onClick={() => onModeChange('local-rsync')}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === 'local-rsync'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Local rsync
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'browser-direct'}
              disabled={isRunning}
              onClick={() => onModeChange('browser-direct')}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === 'browser-direct'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Browser Folder Sync
            </button>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <input
              type="checkbox"
              checked={config.options.dryRun}
              disabled={isRunning}
              onChange={onToggleDryRun}
              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span className="whitespace-nowrap">Dry run (preview changes only)</span>
          </label>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
          <button
            type="button"
            onClick={onOpenRsyncCheck}
            className={`whitespace-nowrap rounded-md border px-2.5 py-1 font-mono text-[11px] transition-colors ${
              envInfo?.rsyncIsOutdated
                ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            {envInfo
              ? `${envInfo.platform === 'darwin' ? 'macOS' : envInfo.platform} · ${
                  envInfo.rsyncAvailable
                    ? `rsync ${envInfo.rsyncShortVersion || 'installed'}`
                    : 'rsync missing'
                } · Check`
              : 'Check rsync'}
          </button>
        </div>
      </div>

      {/* Outdated rsync notice on macOS */}
      {mode === 'local-rsync' && envInfo?.rsyncAvailable && envInfo.rsyncIsOutdated && !isRunning && (
        <div className="flex flex-col justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/70 px-5 py-3.5 sm:flex-row sm:items-center dark:border-amber-900/60 dark:bg-amber-950/30">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
            <div className="text-xs leading-relaxed text-amber-900 dark:text-amber-200">
              <p className="font-medium">
                Older rsync detected ({envInfo.rsyncShortVersion || 'legacy macOS'}).
              </p>
              <p className="mt-0.5 text-amber-800/90 dark:text-amber-300/90">
                Upgrade with Homebrew (64-bit) to unlock <span className="font-mono">--info=progress2</span> combined speed and ETA.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenRsyncCheck}
            className="shrink-0 whitespace-nowrap rounded-md bg-amber-800 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-amber-900 dark:bg-amber-700 dark:hover:bg-amber-600"
          >
            Upgrade Steps
          </button>
        </div>
      )}

      {/* Honest Host Path Notice (only shown when local paths aren't mounted here) */}
      {mode === 'local-rsync' && missingHostPaths.length > 0 && !isRunning && (
        <div className="flex flex-col justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/70 px-5 py-4 sm:flex-row sm:items-center dark:border-amber-900/60 dark:bg-amber-950/30">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
            <div className="text-xs leading-relaxed text-amber-900 dark:text-amber-200">
              <p className="font-medium">
                Your macOS paths aren&apos;t mounted on this host ({missingHostPaths.length}{' '}
                source folder{missingHostPaths.length === 1 ? '' : 's'} not found locally).
              </p>
              <p className="mt-0.5 text-amber-800/90 dark:text-amber-300/90">
                Use Browser Folder Sync to copy real local folders directly, adjust paths for this machine, or download the updated bash script for your Mac.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onModeChange('browser-direct')}
              className="whitespace-nowrap rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-50 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200"
            >
              Pick Browser Folders
            </button>
            <button
              type="button"
              onClick={onDownloadScript}
              className="whitespace-nowrap rounded-md bg-amber-800 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-amber-900 dark:bg-amber-700 dark:hover:bg-amber-600"
            >
              Download .sh
            </button>
          </div>
        </div>
      )}

      {/* Browser Folder Picker Strip (Browser-Direct Mode) */}
      {mode === 'browser-direct' && (
        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-950">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-3 rounded-md border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60">
                <div className="min-w-0">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Source folder</div>
                  <div className="mt-0.5 truncate font-mono text-sm font-medium text-slate-900 dark:text-slate-100">
                    {browserPair.sourceName || 'Not selected'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!browserPickerSupported || isRunning}
                  onClick={onPickBrowserSource}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  Select
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-md border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60">
                <div className="min-w-0">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Destination folder</div>
                  <div className="mt-0.5 truncate font-mono text-sm font-medium text-slate-900 dark:text-slate-100">
                    {browserPair.destName || 'Not selected'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!browserPickerSupported || isRunning}
                  onClick={onPickBrowserDest}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <HardDrive className="h-3.5 w-3.5" />
                  Select
                </button>
              </div>
            </div>

            {!browserPickerSupported && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Direct folder copying requires Chrome, Edge, or Brave (File System Access API).
              </p>
            )}
          </div>
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            Applies your active exclude rules ({config.excludes.filter((e) => e.enabled).map((e) => e.pattern).join(', ') || 'none'})
            {config.options.updateOnly ? ' · Copies only newer or missing files (--update)' : ' · Copies all matching files'}
          </p>
        </div>
      )}

      {/* Dominant Anchor: Live Progress + Current File + Speed Sparkline */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
          <div className="flex flex-col gap-5 lg:col-span-7">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {summary.activeJobLabel}
                  {config.options.dryRun && ' · Dry run'}
                </p>
                <div className="mt-1 flex items-baseline gap-3">
                  <span className="font-display text-4xl font-bold tracking-tight text-slate-900 tabular-nums dark:text-slate-50">
                    {summary.percent.toFixed(summary.percent === 0 || summary.percent === 100 ? 0 : 1)}%
                  </span>
                  <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                    {isRunning
                      ? `Elapsed ${formatDuration(runElapsedSec)}`
                      : summary.completedJobs > 0 && summary.completedJobs === summary.totalJobs
                        ? 'Sync complete'
                        : 'Idle'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {isRunning ? (
                  <button
                    type="button"
                    onClick={onStopSync}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    Stop
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={!hasProgressState}
                      onClick={onResetProgress}
                      title={hasProgressState ? 'Reset progress back to 0%' : 'Progress is already reset'}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset
                    </button>
                    <button
                      type="button"
                      onClick={onDownloadScript}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export .sh
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Smooth Progress Track (compositor scaleX animation) */}
            <div
              className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
              role="progressbar"
              aria-valuenow={Math.round(summary.percent)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Overall sync progress"
            >
              <div
                className={`h-full w-full origin-left rounded-full transition-transform duration-150 ease-out ${
                  summary.failedJobs > 0 && !isRunning
                    ? 'bg-amber-600 dark:bg-amber-500'
                    : summary.percent >= 100 && !isRunning
                      ? 'bg-emerald-600 dark:bg-emerald-500'
                      : 'bg-blue-600 dark:bg-blue-500'
                }`}
                style={{ transform: `scaleX(${Math.max(0, Math.min(1, summary.percent / 100))})` }}
              />
            </div>

            {/* Current File Being Copied */}
            <div className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 dark:text-slate-400">Current file</span>
              <div
                className="truncate rounded-md border border-slate-200 bg-slate-50/80 px-3 py-2 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-200"
                title={summary.currentFile || summary.statusText || 'Waiting for transfer to start'}
              >
                {summary.currentFile || summary.statusText || (isRunning ? 'Scanning files...' : 'Waiting for transfer to start')}
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <SpeedSparkline samples={speedSamples} isRunning={isRunning} />
          </div>
        </div>

        {/* Full-width 4-Column Metric Strip separated by subtle hairline */}
        <div className="mt-6 grid grid-cols-2 gap-6 border-t border-slate-200 pt-5 sm:grid-cols-4 dark:border-slate-800">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Transfer speed</div>
            <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-50">
              {formatSpeed(summary.speedBytesPerSec)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Time remaining</div>
            <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-50">
              {isRunning ? formatDuration(summary.etaSeconds) : summary.percent >= 100 ? '0:00' : '—'}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Copied</div>
            <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-50">
              {formatBytes(summary.bytesTransferred)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Files</div>
            <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-50">
              {summary.filesCopied}
              {summary.filesSkipped > 0 && (
                <span className="ml-1.5 text-xs font-normal text-slate-500 dark:text-slate-400">
                  / {summary.filesSkipped} skipped
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Active Queue Table (local-rsync mode) */}
      {mode === 'local-rsync' && (
        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
          <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Sync Queue</h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {jobs.length} active pair{jobs.length === 1 ? '' : 's'}
                {' · '}
                {config.destinations.filter((d) => d.enabled).length} destination
                {config.destinations.filter((d) => d.enabled).length === 1 ? '' : 's'}
                {' · '}
                {config.sources.filter((s) => s.enabled).length} source
                {config.sources.filter((s) => s.enabled).length === 1 ? '' : 's'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('folders')}
              className="whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Manage Folders
            </button>
          </div>

          {/* Quick Selection Strip */}
          {(config.destinations.length > 0 || config.sources.length > 0) && (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-slate-200 bg-slate-50/50 px-5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/30">
              {config.destinations.length > 0 && (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-slate-400 dark:text-slate-500">Destinations:</span>
                  {config.destinations.map((dest) => (
                    <label
                      key={dest.id}
                      className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-slate-700 dark:text-slate-300"
                    >
                      <input
                        type="checkbox"
                        checked={dest.enabled}
                        disabled={isRunning}
                        onChange={() => onToggleDestination(dest.id)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span>{dest.label}</span>
                    </label>
                  ))}
                </div>
              )}
              {config.sources.length > 0 && (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-slate-400 dark:text-slate-500">Sources:</span>
                  {config.sources.map((src) => (
                    <label
                      key={src.id}
                      className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-slate-700 dark:text-slate-300"
                    >
                      <input
                        type="checkbox"
                        checked={src.enabled}
                        disabled={isRunning}
                        onChange={() => onToggleSource(src.id)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span>{src.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          {jobs.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
              <FolderSync className="h-6 w-6 text-slate-400" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No source or destination folders selected</p>
              <button
                type="button"
                onClick={() => onNavigate('folders')}
                className="rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
              >
                Add or Select Folders
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                    <th className="px-5 py-2.5 font-medium">Source → Destination</th>
                    <th className="px-3 py-2.5 font-medium">Host path</th>
                    <th className="w-40 px-3 py-2.5 font-medium">Progress</th>
                    <th className="px-3 py-2.5 text-right font-medium">Speed</th>
                    <th className="px-3 py-2.5 text-right font-medium">ETA</th>
                    <th className="px-5 py-2.5 text-right font-medium">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                  {jobs.map((job) => {
                    const p = jobProgress[job.id];
                    const status: JobStatus = p?.status ?? 'idle';
                    const pct = p?.percent ?? 0;
                    const srcCheck = envInfo?.pathChecks[job.sourcePath];
                    const dstCheck = envInfo?.pathChecks[job.destinationPath];
                    return (
                      <tr
                        key={job.id}
                        className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-900/40"
                      >
                        <td className="px-5 py-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {job.sourceLabel} <span className="text-slate-400">→</span> {job.destinationLabel}
                            {job.zipBeforeSync && (
                              <span className="ml-2 font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400">
                                (.zip)
                              </span>
                            )}
                          </div>
                          <div
                            className="mt-0.5 max-w-[320px] truncate font-mono text-[11px] text-slate-500 dark:text-slate-400"
                            title={`${job.sourcePath} → ${job.destinationPath}`}
                          >
                            {shortenPath(job.sourcePath, 30)} → {shortenPath(job.destinationPath, 30)}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-slate-500 dark:text-slate-400">
                          {!envInfo ? (
                            'Checking...'
                          ) : srcCheck?.exists && dstCheck?.exists ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Mounted
                            </span>
                          ) : !srcCheck?.exists ? (
                            'Source missing'
                          ) : (
                            'Target will create'
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2.5">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                              <div
                                className={`h-full w-full origin-left rounded-full transition-transform duration-150 ${
                                  status === 'error'
                                    ? 'bg-red-500'
                                    : status === 'completed'
                                      ? 'bg-emerald-600 dark:bg-emerald-500'
                                      : 'bg-blue-600 dark:bg-blue-500'
                                }`}
                                style={{ transform: `scaleX(${Math.max(0, Math.min(1, pct / 100))})` }}
                              />
                            </div>
                            <span className="w-10 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {Math.round(pct)}%
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {p?.speedBytesPerSec ? formatSpeed(p.speedBytesPerSec) : '—'}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {status === 'running' ? formatDuration(p?.etaSeconds ?? null) : '—'}
                        </td>
                        <td className={`px-5 py-3 text-right ${statusTextClass(status)}`}>
                          {STATUS_LABEL[status]}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Live Transfer Log */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <div className="flex items-center gap-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Transfer Log</h2>
            <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5 dark:bg-slate-900">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'file', label: 'Files' },
                  { id: 'issue', label: 'Issues' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLogFilter(tab.id)}
                  className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                    logFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={onClearLogs}
            disabled={logs.length === 0}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 text-xs text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-slate-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </button>
        </div>

        <div className="sync-scroll max-h-64 min-h-[140px] overflow-y-auto px-5 py-3 font-mono text-xs leading-6">
          {filteredLogs.length === 0 ? (
            <p className="py-6 text-center font-sans text-xs text-slate-400 dark:text-slate-500">
              Transfer events and copied file paths will appear here during sync.
            </p>
          ) : (
            filteredLogs.map((entry) => (
              <div
                key={entry.id}
                className="flex items-baseline gap-3 border-b border-slate-100 py-0.5 last:border-0 dark:border-slate-900"
              >
                <span className="shrink-0 tabular-nums text-slate-400 dark:text-slate-600">
                  {formatTimestamp(entry.timestamp)}
                </span>
                {entry.jobLabel && (
                  <span className="shrink-0 text-slate-500 dark:text-slate-400">[{entry.jobLabel}]</span>
                )}
                <span
                  className={`min-w-0 break-all ${
                    entry.level === 'error'
                      ? 'text-red-600 dark:text-red-400'
                      : entry.level === 'warn'
                        ? 'text-amber-700 dark:text-amber-400'
                        : entry.level === 'done'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {entry.message}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
