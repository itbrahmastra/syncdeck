import { useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Copy, RefreshCw, X } from 'lucide-react';
import type { SystemEnvInfo } from '../types/sync';

interface RsyncSetupModalProps {
  envInfo: SystemEnvInfo | null;
  checking: boolean;
  onRecheck: () => void;
  onClose: () => void;
}

function CommandBlock({ command, label }: { command: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="flex items-start justify-between gap-3 rounded-md border border-slate-200 bg-slate-950 px-3.5 py-2.5 dark:border-slate-800">
      <div className="min-w-0 flex-1">
        {label && <div className="mb-1 text-[11px] text-slate-400">{label}</div>}
        <pre className="sync-scroll overflow-x-auto font-mono text-xs leading-5 text-slate-100">
          <code>{command}</code>
        </pre>
      </div>
      <button
        type="button"
        onClick={() => void handleCopy()}
        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:bg-slate-800"
        aria-label={`Copy command: ${label || command}`}
      >
        {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

export function RsyncSetupModal({ envInfo, checking, onRecheck, onClose }: RsyncSetupModalProps) {
  const defaultArch: 'arm64' | 'x64' = envInfo?.arch === 'x64' ? 'x64' : 'arm64';
  const [selectedArch, setSelectedArch] = useState<'arm64' | 'x64'>(defaultArch);

  const brewPrefix = selectedArch === 'arm64' ? '/opt/homebrew' : '/usr/local';
  const shellEnvCommand = `echo 'eval "$(${brewPrefix}/bin/brew shellenv)"' >> ~/.zprofile\neval "$(${brewPrefix}/bin/brew shellenv)"`;

  const isUpToDate = Boolean(envInfo?.rsyncAvailable && envInfo?.supportsProgress2);
  const isOutdated = Boolean(envInfo?.rsyncAvailable && !envInfo?.supportsProgress2);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rsync-setup-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-950">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h2 id="rsync-setup-title" className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Rsync Version &amp; Homebrew Setup
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              macOS ships with an older rsync that lacks combined real-time progress2 speed and ETA.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            aria-label="Close rsync version check"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="sync-scroll flex flex-1 flex-col gap-6 overflow-y-auto px-6 py-5">
          {/* Live Detection Status */}
          <section className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {isUpToDate ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                )}
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {!envInfo
                      ? 'Checking host environment...'
                      : isUpToDate
                        ? `Up-to-date rsync detected (${envInfo.rsyncShortVersion || '3.x'})`
                        : isOutdated
                          ? `Older rsync detected (${envInfo.rsyncShortVersion || 'pre-installed'})`
                          : 'rsync not found on this host'}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    {isUpToDate
                      ? 'Supports --info=progress2 for combined real-time transfer speed and ETA.'
                      : 'Install Homebrew (64-bit) and upgrade rsync to enable --info=progress2 and faster incremental transfers.'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={checking}
                onClick={onRecheck}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-900"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
                {checking ? 'Checking...' : 'Recheck Now'}
              </button>
            </div>

            {envInfo && (
              <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-200 pt-3 text-xs sm:grid-cols-3 dark:border-slate-800">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Active rsync binary</div>
                  <div className="mt-0.5 truncate font-mono text-slate-800 dark:text-slate-200" title={envInfo.rsyncBinaryPath || '—'}>
                    {envInfo.rsyncBinaryPath || 'Not found'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Homebrew</div>
                  <div className="mt-0.5 truncate font-mono text-slate-800 dark:text-slate-200">
                    {envInfo.brewAvailable ? envInfo.brewVersion || 'Installed' : 'Not installed'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Host architecture</div>
                  <div className="mt-0.5 font-mono text-slate-800 dark:text-slate-200">
                    {envInfo.platform === 'darwin' ? 'macOS' : envInfo.platform} · {envInfo.arch || 'unknown'}
                  </div>
                </div>
              </div>
            )}

            {envInfo?.rsyncVersion && (
              <div className="mt-3 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
                <div className="text-slate-500 dark:text-slate-400">Reported version output</div>
                <div className="mt-1 break-all font-mono text-[11px] text-slate-700 dark:text-slate-300">
                  {envInfo.rsyncVersion}
                </div>
              </div>
            )}

            {envInfo?.rsyncInstallations && envInfo.rsyncInstallations.length > 1 && (
              <div className="mt-3 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
                <div className="text-slate-500 dark:text-slate-400">All rsync binaries found</div>
                <div className="mt-1.5 flex flex-col gap-1 font-mono text-[11px]">
                  {envInfo.rsyncInstallations.map((inst) => (
                    <div key={inst.path} className="flex flex-wrap items-baseline justify-between gap-2 text-slate-700 dark:text-slate-300">
                      <span>{inst.path}</span>
                      <span className={inst.supportsProgress2 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}>
                        {inst.shortVersion}
                        {inst.supportsProgress2 ? ' · progress2 supported' : ' · legacy macOS'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Upgrade Guide */}
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Upgrade macOS rsync with Homebrew
              </h3>
              <div
                className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-900"
                role="tablist"
                aria-label="Mac CPU architecture"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={selectedArch === 'arm64'}
                  onClick={() => setSelectedArch('arm64')}
                  className={`whitespace-nowrap rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    selectedArch === 'arm64'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  Apple Silicon (64-bit)
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={selectedArch === 'x64'}
                  onClick={() => setSelectedArch('x64')}
                  className={`whitespace-nowrap rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    selectedArch === 'x64'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  Intel (64-bit)
                </button>
              </div>
            </div>

            {/* Step 1 */}
            <div className="flex flex-col gap-2">
              <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                01. Check your current rsync version in Terminal
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Apple&apos;s pre-installed binary usually reports <span className="font-mono">rsync version 2.6.9</span> or <span className="font-mono">openrsync</span>.
              </p>
              <CommandBlock command="which rsync && rsync --version" />
            </div>

            {/* Step 2 */}
            <div className="flex flex-col gap-2">
              <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                02. Install Homebrew (64-bit)
                {envInfo?.brewAvailable && (
                  <span className="ml-2 font-normal text-emerald-700 dark:text-emerald-400">
                    Already installed
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Runs the official 64-bit Homebrew installer for {selectedArch === 'arm64' ? 'Apple Silicon (M1/M2/M3/M4)' : 'Intel x86_64'} Macs.
              </p>
              <CommandBlock
                label="Install Homebrew (64-bit)"
                command='/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"'
              />
              <CommandBlock
                label={`Add Homebrew (${brewPrefix}/bin) to your zsh PATH`}
                command={shellEnvCommand}
              />
            </div>

            {/* Step 3 */}
            <div className="flex flex-col gap-2">
              <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                03. Install updated rsync using Homebrew
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Installs GNU <span className="font-mono">rsync 3.x</span> into <span className="font-mono">{brewPrefix}/bin/rsync</span> without modifying macOS system files.
              </p>
              <CommandBlock command="brew install rsync" />
            </div>

            {/* Step 4 */}
            <div className="flex flex-col gap-2">
              <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                04. Verify the updated version
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Refresh your shell command cache and confirm <span className="font-mono">rsync</span> points to <span className="font-mono">{brewPrefix}/bin/rsync</span> (version 3.x), then click Recheck Now above.
              </p>
              <CommandBlock command="hash -r && which rsync && rsync --version" />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-6 py-3 dark:border-slate-800 dark:bg-slate-900/60">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            SyncDeck automatically prioritizes <span className="font-mono">/opt/homebrew/bin/rsync</span> and <span className="font-mono">/usr/local/bin/rsync</span>.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="whitespace-nowrap rounded-md bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-700"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
