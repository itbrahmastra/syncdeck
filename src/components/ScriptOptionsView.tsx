import { useMemo, useState } from 'react';
import { Check, Copy, Download, Plus, RefreshCw, X } from 'lucide-react';
import type { ExcludeRule, RsyncOptions, SyncConfig, SystemEnvInfo } from '../types/sync';
import { COMMON_DEV_EXCLUDES, makeId } from '../lib/defaults';
import { generateBashScript } from '../lib/scriptGenerator';

interface ScriptOptionsViewProps {
  config: SyncConfig;
  envInfo: SystemEnvInfo | null;
  isRunning: boolean;
  onUpdateOptions: (patch: Partial<RsyncOptions>) => void;
  onUpdateExcludes: (excludes: ExcludeRule[]) => void;
  onDownloadScript: () => void;
  onOpenRsyncCheck: () => void;
}

const SPEED_PRESETS: Array<{
  id: string;
  label: string;
  hint: string;
  patch: Partial<RsyncOptions>;
}> = [
  {
    id: 'fast-local',
    label: 'Fast Local / SAN',
    hint: 'No compression, whole-file copy, 1s timestamp tolerance',
    patch: {
      compress: false,
      wholeFile: true,
      inplace: false,
      updateOnly: true,
      modifyWindow1: true,
    },
  },
  {
    id: 'wan',
    label: 'Slow Network / WAN',
    hint: 'Compression and delta transfer for lower bandwidth links',
    patch: {
      compress: true,
      wholeFile: false,
      inplace: false,
      updateOnly: true,
      modifyWindow1: false,
    },
  },
  {
    id: 'original',
    label: 'Original Flags',
    hint: 'Classic -azv with --update and --ignore-errors',
    patch: {
      compress: true,
      wholeFile: false,
      inplace: false,
      updateOnly: true,
      modifyWindow1: false,
      ignoreErrors: true,
    },
  },
];

const OPTION_ITEMS: Array<{ key: keyof RsyncOptions; flag: string; title: string; desc: string }> = [
  { key: 'archive', flag: '-a', title: 'Archive mode', desc: 'Preserve permissions, timestamps, and subdirectories.' },
  { key: 'wholeFile', flag: '--whole-file', title: 'Whole-file copy', desc: 'Skip delta checks; much faster on local SSDs, USB, and LAN/SAN drives.' },
  { key: 'compress', flag: '-z', title: 'Compress data', desc: 'Useful on slow WAN links; slows down local or SAN/NAS transfers.' },
  { key: 'inplace', flag: '--inplace', title: 'In-place writes', desc: 'Overwrite destination files directly instead of temp files + rename.' },
  { key: 'modifyWindow1', flag: '--modify-window=1', title: '1s timestamp window', desc: 'Avoid re-copying unchanged files when SMB/exFAT timestamps drift.' },
  { key: 'verbose', flag: '-v', title: 'Verbose file list', desc: 'Print each copied file path for live monitoring.' },
  { key: 'updateOnly', flag: '--update', title: 'Update only', desc: 'Skip files that are newer on the destination.' },
  { key: 'ignoreErrors', flag: '--ignore-errors', title: 'Ignore I/O errors', desc: 'Continue processing remaining files if errors occur.' },
  { key: 'progress2', flag: '--info=progress2', title: 'Overall progress2', desc: 'Report combined speed and ETA across transfer.' },
  { key: 'dryRun', flag: '--dry-run', title: 'Dry run', desc: 'Show what would be copied without modifying files.' },
  { key: 'deleteExtraneous', flag: '--delete', title: 'Delete extraneous', desc: 'Remove destination files missing from source.' },
  { key: 'checksum', flag: '--checksum', title: 'Checksum compare', desc: 'Skip based on checksum instead of time and size (slower).' },
  { key: 'humanReadable', flag: '--human-readable', title: 'Human-readable sizes', desc: 'Output sizes in KB/MB/GB format in terminal.' },
];

export function ScriptOptionsView({
  config,
  envInfo,
  isRunning,
  onUpdateOptions,
  onUpdateExcludes,
  onDownloadScript,
  onOpenRsyncCheck,
}: ScriptOptionsViewProps) {
  const [newPattern, setNewPattern] = useState('');
  const [copied, setCopied] = useState(false);

  const script = useMemo(() => generateBashScript(config), [config]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(script);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleAddExclude = (e: React.FormEvent) => {
    e.preventDefault();
    const pattern = newPattern.trim();
    if (!pattern) return;
    if (config.excludes.some((ex) => ex.pattern === pattern)) {
      setNewPattern('');
      return;
    }
    onUpdateExcludes([
      ...config.excludes,
      { id: makeId('exc'), pattern, enabled: true },
    ]);
    setNewPattern('');
  };

  const missingDevExcludes = useMemo(() => {
    const existing = new Set(config.excludes.map((ex) => ex.pattern.trim()));
    return COMMON_DEV_EXCLUDES.filter((pattern) => !existing.has(pattern));
  }, [config.excludes]);

  const handleAddDevExcludes = () => {
    if (missingDevExcludes.length === 0) return;
    onUpdateExcludes([
      ...config.excludes,
      ...missingDevExcludes.map((pattern) => ({
        id: makeId('exc'),
        pattern,
        enabled: true,
      })),
    ]);
  };

  const isPresetActive = (presetPatch: Partial<RsyncOptions>) =>
    Object.entries(presetPatch).every(
      ([key, value]) => config.options[key as keyof RsyncOptions] === value,
    );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Options &amp; Bash Script
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Configure rsync flags and exclude rules, then export your updated macOS shell script.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenRsyncCheck}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {envInfo?.rsyncShortVersion ? `Check rsync (${envInfo.rsyncShortVersion})` : 'Check rsync'}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy Script'}
          </button>
          <button
            type="button"
            onClick={onDownloadScript}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-700"
          >
            <Download className="h-3.5 w-3.5" />
            Download .sh
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Rsync Flags */}
        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Rsync Flags</h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Speed Presets</span>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {SPEED_PRESETS.map((preset) => {
              const active = isPresetActive(preset.patch);
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={isRunning}
                  onClick={() => onUpdateOptions(preset.patch)}
                  className={`flex flex-col items-start rounded-md border px-3 py-2 text-left transition-colors disabled:opacity-50 ${
                    active
                      ? 'border-blue-600 bg-blue-50/70 text-blue-900 dark:border-blue-500 dark:bg-blue-950/35 dark:text-blue-100'
                      : 'border-slate-200 bg-slate-50/60 text-slate-800 hover:bg-slate-100/80 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-900'
                  }`}
                >
                  <span className="whitespace-nowrap text-xs font-medium">{preset.label}</span>
                  <span className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                    {preset.hint}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800/80">
            {OPTION_ITEMS.map((item) => (
              <label
                key={item.key}
                className="flex cursor-pointer items-start justify-between gap-4 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
                      {item.title}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {item.flag}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{item.desc}</p>
                </div>
                <input
                  type="checkbox"
                  checked={config.options[item.key]}
                  disabled={isRunning}
                  onChange={(e) => onUpdateOptions({ [item.key]: e.target.checked })}
                  className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
              </label>
            ))}
          </div>
        </section>

        {/* Exclude Patterns */}
        <section className="flex flex-col rounded-lg border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-950">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Exclude Patterns
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Applied to local rsync, zip-only archives, and browser sync.
              </p>
            </div>
            <button
              type="button"
              disabled={isRunning || missingDevExcludes.length === 0}
              onClick={handleAddDevExcludes}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Plus className="h-3 w-3" />
              {missingDevExcludes.length > 0
                ? `Add Dev Excludes (${missingDevExcludes.length})`
                : 'Dev Excludes Added'}
            </button>
          </div>

          <form onSubmit={handleAddExclude} className="mt-4 flex items-center gap-2">
            <input
              type="text"
              value={newPattern}
              disabled={isRunning}
              onChange={(e) => setNewPattern(e.target.value)}
              placeholder="e.g. node_modules or *.log"
              className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={isRunning || !newPattern.trim()}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </button>
          </form>

          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800/80">
            {config.excludes.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">No exclude patterns configured.</p>
            ) : (
              config.excludes.map((rule) => (
                <div key={rule.id} className="flex items-center justify-between gap-3 py-2">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      disabled={isRunning}
                      onChange={(e) =>
                        onUpdateExcludes(
                          config.excludes.map((r) =>
                            r.id === rule.id ? { ...r, enabled: e.target.checked } : r,
                          ),
                        )
                      }
                      className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="truncate font-mono text-xs text-slate-800 dark:text-slate-200">
                      {rule.pattern}
                    </span>
                  </label>
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() =>
                      onUpdateExcludes(config.excludes.filter((r) => r.id !== rule.id))
                    }
                    className="rounded p-1 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                    aria-label={`Remove exclude ${rule.pattern}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Generated Script Preview */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Generated Script Preview
          </h3>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            chmod +x backup_sync.sh &amp;&amp; ./backup_sync.sh
          </span>
        </div>
        <pre className="sync-scroll max-h-[420px] overflow-auto bg-slate-950 p-5 font-mono text-xs leading-relaxed text-slate-100">
          <code>{script}</code>
        </pre>
      </section>
    </div>
  );
}
