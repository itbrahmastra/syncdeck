import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  FileCode2,
  FolderCog,
  History,
  Menu,
  Moon,
  Play,
  Square,
  Sun,
  X,
} from 'lucide-react';
import type {
  BrowserFolderPair,
  DestinationFolder,
  ExcludeRule,
  JobProgress,
  LogEntry,
  NavSection,
  RsyncOptions,
  SourceFolder,
  SpeedSample,
  SyncConfig,
  SyncMode,
  SyncRunRecord,
  SystemEnvInfo,
} from './types/sync';
import {
  DEFAULT_CONFIG,
  buildRsyncFlagArgs,
  makeId,
  resolveActiveJobs,
} from './lib/defaults';
import { downloadTextFile, generateBashScript } from './lib/scriptGenerator';
import { pickDirectory, runBrowserFolderSync } from './lib/browserSync';
import { loadConfig, loadHistory, loadTheme, saveConfig, saveHistory, saveTheme } from './lib/storage';
import { MonitorView } from './components/MonitorView';
import { FoldersView } from './components/FoldersView';
import { ScriptOptionsView } from './components/ScriptOptionsView';
import { HistoryView } from './components/HistoryView';
import { RsyncSetupModal } from './components/RsyncSetupModal';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof Activity }> = [
  { id: 'monitor', label: 'Monitor', icon: Activity },
  { id: 'folders', label: 'Folders', icon: FolderCog },
  { id: 'script', label: 'Options & Script', icon: FileCode2 },
  { id: 'history', label: 'History', icon: History },
];

const NAV_TITLE: Record<NavSection, string> = {
  monitor: 'Monitor',
  folders: 'Folders',
  script: 'Options & Script',
  history: 'History',
};

export default function App() {
  const [config, setConfig] = useState<SyncConfig>(() => loadConfig());
  const [history, setHistory] = useState<SyncRunRecord[]>(() => loadHistory());
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadTheme());
  const [activeNav, setActiveNav] = useState<NavSection>('monitor');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [mode, setMode] = useState<SyncMode>('local-rsync');
  const [envInfo, setEnvInfo] = useState<SystemEnvInfo | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [runElapsedSec, setRunElapsedSec] = useState(0);
  const [jobProgress, setJobProgress] = useState<Record<string, JobProgress>>({});
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [speedSamples, setSpeedSamples] = useState<SpeedSample[]>([]);
  const [browserPair, setBrowserPair] = useState<BrowserFolderPair>({
    sourceName: '',
    sourceHandle: null,
    destName: '',
    destHandle: null,
    fileCount: null,
    totalBytes: null,
  });

  const [rsyncModalOpen, setRsyncModalOpen] = useState(false);
  const [checkingEnv, setCheckingEnv] = useState(false);
  const [localConfigPath, setLocalConfigPath] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const runStartRef = useRef<number>(0);
  const configHydratedRef = useRef(false);

  const jobs = useMemo(() => resolveActiveJobs(config), [config]);

  // Load personal config from ~/.syncdeck/config.json (outside the Git repo) on startup.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/config');
        if (!res.ok) return;
        const json = (await res.json()) as {
          exists: boolean;
          configPath?: string;
          config?: Partial<SyncConfig> | null;
        };
        if (!active) return;
        if (json.configPath) setLocalConfigPath(json.configPath);
        if (json.exists && json.config) {
          setConfig({
            sources: Array.isArray(json.config.sources) ? json.config.sources : [],
            destinations: Array.isArray(json.config.destinations) ? json.config.destinations : [],
            excludes: Array.isArray(json.config.excludes) ? json.config.excludes : DEFAULT_CONFIG.excludes,
            options: { ...DEFAULT_CONFIG.options, ...(json.config.options || {}) },
          });
        }
      } catch {
        // Fallback silently to browser localStorage when backend config endpoint is unavailable
      } finally {
        if (active) configHydratedRef.current = true;
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Persist locally to both browser storage and ~/.syncdeck/config.json (debounced).
  useEffect(() => {
    saveConfig(config);
    if (!configHydratedRef.current) return;
    const timer = setTimeout(() => {
      void fetch('/api/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      }).catch(() => {
        // Ignore transient network errors
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [config]);

  useEffect(() => {
    saveHistory(history);
  }, [history]);

  useEffect(() => {
    saveTheme(theme);
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const refreshEnvInfo = useCallback(async () => {
    const uniquePaths = new Set<string>();
    for (const s of config.sources) {
      if (s.path.trim()) uniquePaths.add(s.path.trim());
      if (s.destinationOverrides) {
        for (const p of Object.values(s.destinationOverrides)) {
          if (p.trim()) uniquePaths.add(p.trim());
        }
      }
    }
    for (const d of config.destinations) {
      if (d.path.trim()) uniquePaths.add(d.path.trim());
    }
    setCheckingEnv(true);
    try {
      const query = encodeURIComponent(Array.from(uniquePaths).join('\n'));
      const res = await fetch(`/api/env?paths=${query}`);
      if (!res.ok) return;
      const json = (await res.json()) as SystemEnvInfo;
      setEnvInfo(json);
    } catch {
      // Ignore transient fetch errors
    } finally {
      setCheckingEnv(false);
    }
  }, [config.sources, config.destinations]);

  // Live host path & rsync version check via Express /api/env
  useEffect(() => {
    const timer = setTimeout(() => {
      void refreshEnvInfo();
    }, 350);
    return () => clearTimeout(timer);
  }, [refreshEnvInfo]);

  // Elapsed timer while running
  useEffect(() => {
    if (!isRunning) return;
    runStartRef.current = Date.now();
    setRunElapsedSec(0);
    const interval = setInterval(() => {
      setRunElapsedSec((Date.now() - runStartRef.current) / 1000);
    }, 250);
    return () => clearInterval(interval);
  }, [isRunning]);

  const appendLog = useCallback(
    (level: LogEntry['level'], message: string, jobLabel?: string) => {
      setLogs((prev) => {
        const next: LogEntry[] = [
          ...prev,
          { id: makeId('log'), timestamp: Date.now(), level, jobLabel, message },
        ];
        return next.length > 400 ? next.slice(next.length - 400) : next;
      });
    },
    [],
  );

  const pushSpeedSample = useCallback((bytesPerSec: number) => {
    setSpeedSamples((prev) => {
      const next = [...prev, { t: Date.now(), bytesPerSec }];
      return next.length > 60 ? next.slice(next.length - 60) : next;
    });
  }, []);

  const recordRun = useCallback(
    (rec: Omit<SyncRunRecord, 'id'>) => {
      setHistory((prev) => [{ id: makeId('run'), ...rec }, ...prev].slice(0, 100));
    },
    [],
  );

  const handleDownloadScript = useCallback(() => {
    const content = generateBashScript(config);
    downloadTextFile('backup_sync.sh', content, 'text/x-shellscript');
    appendLog('info', 'Exported updated bash script (backup_sync.sh).');
  }, [config, appendLog]);

  const handleExportConfig = useCallback(() => {
    downloadTextFile('syncdeck.local.json', `${JSON.stringify(config, null, 2)}\n`, 'application/json');
    appendLog('info', 'Exported local config backup (syncdeck.local.json).');
  }, [config, appendLog]);

  const handleImportConfig = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as Partial<SyncConfig>;
        if (!parsed || !Array.isArray(parsed.sources) || !Array.isArray(parsed.destinations)) {
          appendLog('error', 'Invalid config file: missing sources or destinations arrays.');
          return;
        }
        const next: SyncConfig = {
          sources: parsed.sources,
          destinations: parsed.destinations,
          excludes: Array.isArray(parsed.excludes) ? parsed.excludes : DEFAULT_CONFIG.excludes,
          options: { ...DEFAULT_CONFIG.options, ...(parsed.options || {}) },
        };
        setConfig(next);
        appendLog('info', `Imported ${next.sources.length} sources and ${next.destinations.length} destinations.`);
      } catch {
        appendLog('error', 'Could not parse JSON configuration file.');
      }
    },
    [appendLog],
  );

  const handleStopSync = useCallback(async () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    if (mode === 'local-rsync') {
      try {
        await fetch('/api/sync/stop', { method: 'POST' });
      } catch {
        // Ignore
      }
    }
    appendLog('warn', 'Stop requested. Cancelling active transfer...');
  }, [mode, appendLog]);

  const runLocalRsync = useCallback(async () => {
    if (jobs.length === 0) return;
    setActiveNav('monitor');
    setIsRunning(true);
    setSpeedSamples([]);
    const startedAt = Date.now();

    const initialMap: Record<string, JobProgress> = {};
    for (const j of jobs) {
      initialMap[j.id] = {
        jobId: j.id,
        status: 'queued',
        percent: 0,
        bytesTransferred: 0,
        totalBytes: 0,
        speedBytesPerSec: 0,
        etaSeconds: null,
        currentFile: '',
        filesCopied: 0,
        filesSkipped: 0,
      };
    }
    setJobProgress(initialMap);
    appendLog(
      'info',
      `Starting local rsync for ${jobs.length} pair${jobs.length === 1 ? '' : 's'}${config.options.dryRun ? ' (dry run)' : ''}.`,
    );

    const controller = new AbortController();
    abortRef.current = controller;

    let totalFilesCopied = 0;
    let totalBytes = 0;
    let completedCount = 0;
    let failedCount = 0;
    let finalStatus: SyncRunRecord['status'] = 'completed';
    const perJobBytes: Record<string, number> = {};
    const perJobFiles: Record<string, number> = {};

    try {
      const flags = buildRsyncFlagArgs(config.options, envInfo?.supportsProgress2 ?? true);
      const excludes = config.excludes.filter((e) => e.enabled && e.pattern.trim()).map((e) => e.pattern.trim());

      const response = await fetch('/api/sync/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobs: jobs.map((j) => ({
            id: j.id,
            sourceLabel: j.sourceLabel,
            sourcePath: j.sourcePath,
            destinationLabel: j.destinationLabel,
            destinationPath: j.destinationPath,
            zipBeforeSync: Boolean(j.zipBeforeSync),
          })),
          flags,
          excludes,
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const errBody = await response.json().catch(() => ({ error: 'Failed to start rsync.' }));
        appendLog('error', errBody.error || 'Failed to start rsync.');
        finalStatus = 'error';
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() || '';

        for (const block of blocks) {
          let eventName = 'message';
          let dataLine = '';
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLine += line.slice(5).trim();
            }
          }
          if (!dataLine) continue;
          const payload = JSON.parse(dataLine);

          if (eventName === 'job_start') {
            setJobProgress((prev) => ({
              ...prev,
              [payload.jobId]: {
                ...prev[payload.jobId],
                status: 'running',
                startedAt: Date.now(),
              },
            }));
            const j = jobs.find((item) => item.id === payload.jobId);
            if (j) {
              appendLog('info', `${j.sourcePath} → ${j.destinationPath}`, `${j.sourceLabel} → ${j.destinationLabel}`);
            }
          } else if (eventName === 'progress') {
            perJobBytes[payload.jobId] = payload.bytesTransferred || 0;
            perJobFiles[payload.jobId] = payload.filesCopied || 0;
            pushSpeedSample(payload.speedBytesPerSec || 0);
            setJobProgress((prev) => ({
              ...prev,
              [payload.jobId]: {
                ...prev[payload.jobId],
                status: 'running',
                percent: payload.percent ?? prev[payload.jobId]?.percent ?? 0,
                bytesTransferred: payload.bytesTransferred ?? prev[payload.jobId]?.bytesTransferred ?? 0,
                speedBytesPerSec: payload.speedBytesPerSec ?? 0,
                etaSeconds: payload.etaSeconds ?? null,
                currentFile: payload.currentFile || prev[payload.jobId]?.currentFile || '',
                statusText: payload.statusText ?? '',
                filesCopied: payload.filesCopied ?? prev[payload.jobId]?.filesCopied ?? 0,
              },
            }));
          } else if (eventName === 'file') {
            perJobFiles[payload.jobId] = payload.filesCopied || 0;
            const j = jobs.find((item) => item.id === payload.jobId);
            setJobProgress((prev) => ({
              ...prev,
              [payload.jobId]: {
                ...prev[payload.jobId],
                status: 'running',
                currentFile: payload.file,
                statusText: '',
                filesCopied: payload.filesCopied ?? prev[payload.jobId]?.filesCopied ?? 0,
              },
            }));
            appendLog('file', payload.file, j ? `${j.sourceLabel} → ${j.destinationLabel}` : undefined);
          } else if (eventName === 'log') {
            appendLog(payload.level || 'info', payload.message || '', payload.jobLabel);
          } else if (eventName === 'job_end') {
            if (payload.status === 'completed') completedCount += 1;
            if (payload.status === 'error') failedCount += 1;
            setJobProgress((prev) => ({
              ...prev,
              [payload.jobId]: {
                ...prev[payload.jobId],
                status: payload.status,
                percent: payload.status === 'completed' ? 100 : prev[payload.jobId]?.percent ?? 0,
                speedBytesPerSec: 0,
                etaSeconds: payload.status === 'completed' ? 0 : null,
                statusText: '',
                errorMessage: payload.errorMessage,
                finishedAt: Date.now(),
              },
            }));
          } else if (eventName === 'complete') {
            finalStatus = payload.status || 'completed';
          }
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        finalStatus = 'cancelled';
      } else {
        finalStatus = 'error';
        appendLog('error', err instanceof Error ? err.message : 'Unexpected sync error.');
      }
    } finally {
      abortRef.current = null;
      setIsRunning(false);
      totalBytes = Object.values(perJobBytes).reduce((a, b) => a + b, 0);
      totalFilesCopied = Object.values(perJobFiles).reduce((a, b) => a + b, 0);
      const finishedAt = Date.now();
      const durationSeconds = Math.max(0.1, (finishedAt - startedAt) / 1000);
      recordRun({
        startedAt,
        finishedAt,
        mode: 'local-rsync',
        dryRun: config.options.dryRun,
        status: finalStatus,
        jobsTotal: jobs.length,
        jobsCompleted: completedCount,
        jobsFailed: failedCount,
        filesCopied: totalFilesCopied,
        bytesTransferred: totalBytes,
        avgSpeedBytesPerSec: totalBytes / durationSeconds,
        destinationLabels: Array.from(new Set(jobs.map((j) => j.destinationLabel))),
        sourceLabels: Array.from(new Set(jobs.map((j) => j.sourceLabel))),
        durationSeconds,
      });
      appendLog(
        finalStatus === 'completed' ? 'done' : finalStatus === 'cancelled' ? 'warn' : 'error',
        `Sync ${finalStatus}: ${completedCount}/${jobs.length} pairs completed, ${totalFilesCopied} files copied.`,
      );
    }
  }, [jobs, config.options, config.excludes, envInfo?.supportsProgress2, appendLog, pushSpeedSample, recordRun]);

  const runBrowserDirect = useCallback(async () => {
    if (!browserPair.sourceHandle || !browserPair.destHandle) return;
    setActiveNav('monitor');
    setIsRunning(true);
    setSpeedSamples([]);
    const startedAt = Date.now();

    const controller = new AbortController();
    abortRef.current = controller;

    setJobProgress({
      'browser-direct': {
        jobId: 'browser-direct',
        status: 'running',
        percent: 0,
        bytesTransferred: 0,
        totalBytes: 0,
        speedBytesPerSec: 0,
        etaSeconds: null,
        currentFile: '',
        filesCopied: 0,
        filesSkipped: 0,
        startedAt,
      },
    });

    try {
      const excludes = config.excludes
        .filter((e) => e.enabled && e.pattern.trim())
        .map((e) => e.pattern.trim());

      const result = await runBrowserFolderSync({
        sourceHandle: browserPair.sourceHandle,
        destHandle: browserPair.destHandle,
        excludes,
        updateOnly: config.options.updateOnly,
        dryRun: config.options.dryRun,
        signal: controller.signal,
        callbacks: {
          onScanComplete: (fileCount, totalBytes) => {
            setBrowserPair((prev) => ({ ...prev, fileCount, totalBytes }));
          },
          onProgress: (update) => {
            if (update.speedBytesPerSec > 0) {
              pushSpeedSample(update.speedBytesPerSec);
            }
            setJobProgress((prev) => ({
              ...prev,
              'browser-direct': {
                ...prev['browser-direct'],
                status: 'running',
                ...update,
              },
            }));
          },
          onLog: (level, message) => appendLog(level, message, `${browserPair.sourceName} → ${browserPair.destName}`),
        },
      });

      const finishedAt = Date.now();
      const durationSeconds = Math.max(0.1, (finishedAt - startedAt) / 1000);
      setJobProgress((prev) => ({
        ...prev,
        'browser-direct': {
          ...prev['browser-direct'],
          status: result.status,
          percent: result.status === 'completed' ? 100 : prev['browser-direct']?.percent ?? 0,
          speedBytesPerSec: 0,
          etaSeconds: result.status === 'completed' ? 0 : null,
          finishedAt,
        },
      }));

      recordRun({
        startedAt,
        finishedAt,
        mode: 'browser-direct',
        dryRun: config.options.dryRun,
        status: result.status,
        jobsTotal: 1,
        jobsCompleted: result.status === 'completed' ? 1 : 0,
        jobsFailed: 0,
        filesCopied: result.filesCopied,
        bytesTransferred: result.bytesTransferred,
        avgSpeedBytesPerSec: result.avgSpeedBytesPerSec,
        destinationLabels: [browserPair.destName],
        sourceLabels: [browserPair.sourceName],
        durationSeconds,
      });

      appendLog(
        result.status === 'completed' ? 'done' : 'warn',
        `Browser sync ${result.status}: ${result.filesCopied} copied, ${result.filesSkipped} skipped.`,
      );
    } catch (err) {
      const finishedAt = Date.now();
      appendLog('error', err instanceof Error ? err.message : 'Browser folder sync failed.');
      setJobProgress((prev) => ({
        ...prev,
        'browser-direct': {
          ...prev['browser-direct'],
          status: 'error',
          errorMessage: err instanceof Error ? err.message : 'Failed',
          finishedAt,
        },
      }));
    } finally {
      abortRef.current = null;
      setIsRunning(false);
    }
  }, [browserPair, config.excludes, config.options.updateOnly, config.options.dryRun, appendLog, pushSpeedSample, recordRun]);

  const handleStartSync = useCallback(() => {
    if (isRunning) return;
    if (mode === 'browser-direct') {
      void runBrowserDirect();
    } else {
      void runLocalRsync();
    }
  }, [isRunning, mode, runBrowserDirect, runLocalRsync]);

  const handlePickBrowserSource = useCallback(async () => {
    try {
      const handle = await pickDirectory('read');
      if (handle) {
        setBrowserPair((prev) => ({
          ...prev,
          sourceHandle: handle,
          sourceName: handle.name,
          fileCount: null,
          totalBytes: null,
        }));
      }
    } catch (err) {
      appendLog('error', err instanceof Error ? err.message : 'Could not open source folder.');
    }
  }, [appendLog]);

  const handlePickBrowserDest = useCallback(async () => {
    try {
      const handle = await pickDirectory('readwrite');
      if (handle) {
        setBrowserPair((prev) => ({
          ...prev,
          destHandle: handle,
          destName: handle.name,
        }));
      }
    } catch (err) {
      appendLog('error', err instanceof Error ? err.message : 'Could not open destination folder.');
    }
  }, [appendLog]);

  const updateSources = useCallback((sources: SourceFolder[]) => {
    setConfig((prev) => ({ ...prev, sources }));
  }, []);

  const updateDestinations = useCallback((destinations: DestinationFolder[]) => {
    setConfig((prev) => ({ ...prev, destinations }));
  }, []);

  const updateOptions = useCallback((patch: Partial<RsyncOptions>) => {
    setConfig((prev) => ({ ...prev, options: { ...prev.options, ...patch } }));
  }, []);

  const updateExcludes = useCallback((excludes: ExcludeRule[]) => {
    setConfig((prev) => ({ ...prev, excludes }));
  }, []);

  const handleToggleSource = useCallback((sourceId: string) => {
    setConfig((prev) => ({
      ...prev,
      sources: prev.sources.map((s) => (s.id === sourceId ? { ...s, enabled: !s.enabled } : s)),
    }));
  }, []);

  const handleToggleDestination = useCallback((destId: string) => {
    setConfig((prev) => ({
      ...prev,
      destinations: prev.destinations.map((d) => (d.id === destId ? { ...d, enabled: !d.enabled } : d)),
    }));
  }, []);

  const handleResetProgress = useCallback(() => {
    if (isRunning) return;
    setJobProgress({});
    setSpeedSamples([]);
    setRunElapsedSec(0);
  }, [isRunning]);

  const canStart =
    mode === 'browser-direct'
      ? Boolean(browserPair.sourceHandle && browserPair.destHandle)
      : jobs.length > 0;

  return (
    <div className="flex min-h-screen bg-[#f5f6f8] text-slate-900 dark:bg-[#0b0f14] dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex dark:border-slate-800 dark:bg-slate-950">
        <div className="flex h-16 items-center gap-2.5 px-6">
          <img
            src="/syncdeck-icon.png"
            alt="SyncDeck logo"
            className="h-7 w-7 shrink-0 rounded-md object-cover"
          />
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap dark:text-slate-50">
            SyncDeck
          </span>
        </div>

        <nav className="flex flex-1 flex-col gap-1 px-3 py-3" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                className={`flex items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-2 text-left text-sm font-medium transition-colors ${
                  active
                    ? 'bg-slate-100 text-slate-900 dark:bg-slate-900 dark:text-slate-50'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900/60 dark:hover:text-slate-100'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-64 max-w-[80vw] flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
            <div className="flex h-16 items-center justify-between px-5">
              <div className="flex items-center gap-2.5">
                <img
                  src="/syncdeck-icon.png"
                  alt="SyncDeck logo"
                  className="h-7 w-7 shrink-0 rounded-md object-cover"
                />
                <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50">
                  SyncDeck
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close navigation menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex flex-1 flex-col gap-1 px-3 py-2">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-2.5 text-left text-sm font-medium ${
                      active
                        ? 'bg-slate-100 text-slate-900 dark:bg-slate-900 dark:text-slate-50'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm sm:px-8 dark:border-slate-800 dark:bg-slate-950/95">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-slate-500 sm:inline dark:text-slate-400">SyncDeck</span>
              <span className="hidden text-slate-300 sm:inline dark:text-slate-700">/</span>
              <h1 className="truncate font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                {NAV_TITLE[activeNav]}
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
              title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
            {isRunning ? (
              <button
                type="button"
                onClick={() => void handleStopSync()}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 transition-colors hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop Sync
              </button>
            ) : (
              <button
                type="button"
                disabled={!canStart}
                onClick={handleStartSync}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                {config.options.dryRun ? 'Start Dry Run' : 'Start Sync'}
              </button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 sm:px-8 sm:py-8">
          {activeNav === 'monitor' && (
            <MonitorView
              config={config}
              mode={mode}
              onModeChange={setMode}
              jobs={jobs}
              jobProgress={jobProgress}
              isRunning={isRunning}
              logs={logs}
              speedSamples={speedSamples}
              envInfo={envInfo}
              browserPair={browserPair}
              onPickBrowserSource={() => void handlePickBrowserSource()}
              onPickBrowserDest={() => void handlePickBrowserDest()}
              onStopSync={() => void handleStopSync()}
              onClearLogs={() => setLogs([])}
              onToggleDryRun={() => updateOptions({ dryRun: !config.options.dryRun })}
              onNavigate={setActiveNav}
              onDownloadScript={handleDownloadScript}
              onToggleSource={handleToggleSource}
              onToggleDestination={handleToggleDestination}
              onOpenRsyncCheck={() => {
                setRsyncModalOpen(true);
                void refreshEnvInfo();
              }}
              onResetProgress={handleResetProgress}
              runElapsedSec={runElapsedSec}
            />
          )}

          {activeNav === 'folders' && (
            <FoldersView
              config={config}
              envInfo={envInfo}
              isRunning={isRunning}
              localConfigPath={localConfigPath || envInfo?.configPath || null}
              onUpdateSources={updateSources}
              onUpdateDestinations={updateDestinations}
              onResetDefaults={() => setConfig(DEFAULT_CONFIG)}
              onExportConfig={handleExportConfig}
              onImportConfig={(file) => void handleImportConfig(file)}
            />
          )}

          {activeNav === 'script' && (
            <ScriptOptionsView
              config={config}
              envInfo={envInfo}
              isRunning={isRunning}
              onUpdateOptions={updateOptions}
              onUpdateExcludes={updateExcludes}
              onDownloadScript={handleDownloadScript}
              onOpenRsyncCheck={() => {
                setRsyncModalOpen(true);
                void refreshEnvInfo();
              }}
            />
          )}

          {activeNav === 'history' && (
            <HistoryView
              records={history}
              onClearHistory={() => setHistory([])}
            />
          )}
        </main>
      </div>

      {rsyncModalOpen && (
        <RsyncSetupModal
          envInfo={envInfo}
          checking={checkingEnv}
          onRecheck={() => void refreshEnvInfo()}
          onClose={() => setRsyncModalOpen(false)}
        />
      )}
    </div>
  );
}
