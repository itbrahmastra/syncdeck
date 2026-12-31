import { useRef, useState } from 'react';
import { Download, FolderOpen, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import type { DestinationFolder, SourceFolder, SyncConfig, SystemEnvInfo } from '../types/sync';
import { makeId, makeSafeVarName } from '../lib/defaults';
import { FolderBrowserModal } from './FolderBrowserModal';

interface FoldersViewProps {
  config: SyncConfig;
  envInfo: SystemEnvInfo | null;
  isRunning: boolean;
  localConfigPath: string | null;
  onUpdateSources: (sources: SourceFolder[]) => void;
  onUpdateDestinations: (destinations: DestinationFolder[]) => void;
  onResetDefaults: () => void;
  onExportConfig: () => void;
  onImportConfig: (file: File) => void;
}

interface BrowseTarget {
  title: string;
  initialPath: string;
  onSelect: (path: string) => void;
}

export function FoldersView({
  config,
  envInfo,
  isRunning,
  localConfigPath,
  onUpdateSources,
  onUpdateDestinations,
  onResetDefaults,
  onExportConfig,
  onImportConfig,
}: FoldersViewProps) {
  const [newSourceLabel, setNewSourceLabel] = useState('');
  const [newSourcePath, setNewSourcePath] = useState('');
  const [newDestLabel, setNewDestLabel] = useState('');
  const [newDestPath, setNewDestPath] = useState('');
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null);
  const [browseTarget, setBrowseTarget] = useState<BrowseTarget | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const openFolderPicker = async (target: BrowseTarget) => {
    if (window.syncdeckDesktop?.isDesktop) {
      const selected = await window.syncdeckDesktop.pickDirectory({
        title: target.title,
        defaultPath: target.initialPath,
      });
      if (selected) {
        target.onSelect(selected);
      }
      return;
    }
    setBrowseTarget(target);
  };

  const handleAddSource = (e: React.FormEvent) => {
    e.preventDefault();
    const path = newSourcePath.trim();
    if (!path) return;
    const derivedLabel =
      newSourceLabel.trim() || path.split('/').filter(Boolean).pop() || 'Source Folder';
    const next: SourceFolder = {
      id: makeId('src'),
      label: derivedLabel,
      path,
      enabled: true,
    };
    onUpdateSources([...config.sources, next]);
    setNewSourceLabel('');
    setNewSourcePath('');
  };

  const handleAddDest = (e: React.FormEvent) => {
    e.preventDefault();
    const path = newDestPath.trim();
    if (!path) return;
    const derivedLabel =
      newDestLabel.trim() || path.split('/').filter(Boolean).pop() || 'Destination';
    const next: DestinationFolder = {
      id: makeId('dest'),
      label: derivedLabel,
      varName: makeSafeVarName(derivedLabel),
      path,
      enabled: true,
    };
    onUpdateDestinations([...config.destinations, next]);
    setNewDestLabel('');
    setNewDestPath('');
  };

  const updateSource = (id: string, patch: Partial<SourceFolder>) => {
    onUpdateSources(config.sources.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const updateSourceOverride = (sourceId: string, destId: string, value: string) => {
    onUpdateSources(
      config.sources.map((s) => {
        if (s.id !== sourceId) return s;
        const nextOverrides = { ...(s.destinationOverrides || {}) };
        if (!value.trim()) {
          delete nextOverrides[destId];
        } else {
          nextOverrides[destId] = value;
        }
        return {
          ...s,
          destinationOverrides: Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined,
        };
      }),
    );
  };

  const updateDest = (id: string, patch: Partial<DestinationFolder>) => {
    onUpdateDestinations(config.destinations.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const renderHostStatus = (path: string) => {
    if (!envInfo) return null;
    const check = envInfo.pathChecks[path.trim()];
    if (!check) return null;
    return (
      <span className={check.exists ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}>
        {check.exists ? 'Mounted' : 'Not found on this host'}
      </span>
    );
  };

  const selectedSourceCount = config.sources.filter((s) => s.enabled).length;
  const selectedDestCount = config.destinations.filter((d) => d.enabled).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Source &amp; Destination Folders
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {selectedSourceCount} of {config.sources.length} sources selected
            {' · '}
            {selectedDestCount} of {config.destinations.length} destinations selected
            {' · '}
            {selectedSourceCount * selectedDestCount} total sync pairs
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400 dark:text-slate-500">
            Stored locally outside Git: {localConfigPath || '~/.syncdeck/config.json'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onImportConfig(file);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={isRunning}
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5" />
            Import JSON
          </button>
          <button
            type="button"
            onClick={onExportConfig}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            disabled={isRunning}
            onClick={onResetDefaults}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Clear Folders
          </button>
        </div>
      </div>

      {/* Destination Volumes */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Destination Folders
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Check the target volumes or backup directories you want to sync into.
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
          {config.destinations.length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
              No destination folders added yet. Add one below.
            </p>
          ) : (
            config.destinations.map((dest) => (
              <div
                key={dest.id}
                className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center"
              >
                <input
                  type="checkbox"
                  checked={dest.enabled}
                  disabled={isRunning}
                  onChange={(e) => updateDest(dest.id, { enabled: e.target.checked })}
                  className="h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  aria-label={`Select destination ${dest.label}`}
                />
                <input
                  type="text"
                  value={dest.label}
                  disabled={isRunning}
                  onChange={(e) =>
                    updateDest(dest.id, {
                      label: e.target.value,
                      varName: makeSafeVarName(e.target.value),
                    })
                  }
                  placeholder="Backup Drive"
                  className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none sm:w-36 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
                  aria-label="Destination label"
                />
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <input
                    type="text"
                    value={dest.path}
                    disabled={isRunning}
                    onChange={(e) => updateDest(dest.id, { path: e.target.value })}
                    placeholder="/Volumes/BackupDrive/Backups"
                    className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                    aria-label="Destination path"
                  />
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() =>
                      void openFolderPicker({
                        title: `Browse Destination: ${dest.label}`,
                        initialPath: dest.path || envInfo?.homeDir || '/',
                        onSelect: (p) => updateDest(dest.id, { path: p }),
                      })
                    }
                    className="inline-flex shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                    title="Browse host folder"
                    aria-label={`Browse path for ${dest.label}`}
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex shrink-0 items-center justify-between gap-4 text-xs sm:justify-end">
                  <span className="min-w-[110px] text-right">{renderHostStatus(dest.path)}</span>
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() =>
                      onUpdateDestinations(config.destinations.filter((d) => d.id !== dest.id))
                    }
                    className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                    aria-label={`Remove destination ${dest.label}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Add Destination Form */}
        <form
          onSubmit={handleAddDest}
          className="flex flex-col gap-2.5 border-t border-slate-200 bg-slate-50/70 px-5 py-3.5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900/50"
        >
          <input
            type="text"
            value={newDestLabel}
            onChange={(e) => setNewDestLabel(e.target.value)}
            placeholder="Label (e.g. NAS)"
            disabled={isRunning}
            className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none sm:w-36 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <input
              type="text"
              value={newDestPath}
              onChange={(e) => setNewDestPath(e.target.value)}
              placeholder="/Volumes/NAS/Backups"
              disabled={isRunning}
              className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="button"
              disabled={isRunning}
              onClick={() =>
                void openFolderPicker({
                  title: 'Choose New Destination Folder',
                  initialPath: newDestPath || envInfo?.homeDir || '/',
                  onSelect: (p) => {
                    setNewDestPath(p);
                    if (!newDestLabel.trim()) {
                      setNewDestLabel(p.split('/').filter(Boolean).pop() || '');
                    }
                  },
                })
              }
              className="inline-flex shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400"
              title="Browse host folder"
              aria-label="Browse new destination folder"
            >
              <FolderOpen className="h-3.5 w-3.5" />
            </button>
          </div>
          <button
            type="submit"
            disabled={isRunning || !newDestPath.trim()}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Destination
          </button>
        </form>
      </section>

      {/* Source Folders */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Source Folders</h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Select folders to back up. Expand Target Paths to set a custom destination subfolder per drive.
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
          {config.sources.length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
              No source folders added yet. Add one below.
            </p>
          ) : (
            config.sources.map((src) => {
              const overrideCount = src.destinationOverrides
                ? Object.values(src.destinationOverrides).filter((v) => v.trim()).length
                : 0;
              const isExpanded = expandedSourceId === src.id;
              return (
                <div key={src.id} className="px-5 py-3.5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <input
                      type="checkbox"
                      checked={src.enabled}
                      disabled={isRunning}
                      onChange={(e) => updateSource(src.id, { enabled: e.target.checked })}
                      className="h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      aria-label={`Select source ${src.label}`}
                    />
                    <input
                      type="text"
                      value={src.label}
                      disabled={isRunning}
                      onChange={(e) => updateSource(src.id, { label: e.target.value })}
                      placeholder="Folder name"
                      className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none sm:w-36 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
                      aria-label="Source label"
                    />
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <input
                        type="text"
                        value={src.path}
                        disabled={isRunning}
                        onChange={(e) => updateSource(src.id, { path: e.target.value })}
                        placeholder="/Users/username/Documents/Projects"
                        className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                        aria-label="Source path"
                      />
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() =>
                          void openFolderPicker({
                            title: `Browse Source: ${src.label}`,
                            initialPath: src.path || envInfo?.homeDir || '/',
                            onSelect: (p) => updateSource(src.id, { path: p }),
                          })
                        }
                        className="inline-flex shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                        title="Browse host folder"
                        aria-label={`Browse path for ${src.label}`}
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex shrink-0 items-center justify-between gap-3 text-xs sm:justify-end">
                      <label
                        className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-xs text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-900"
                        title="Create a .zip archive locally and copy only the zip file"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(src.zipBeforeSync)}
                          disabled={isRunning}
                          onChange={(e) => updateSource(src.id, { zipBeforeSync: e.target.checked })}
                          className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span>Zip only</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setExpandedSourceId(isExpanded ? null : src.id)}
                        className="whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium text-blue-600 transition-colors hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
                      >
                        {isExpanded
                          ? 'Hide targets'
                          : overrideCount > 0
                            ? `${overrideCount} custom target${overrideCount === 1 ? '' : 's'}`
                            : 'Target paths'}
                      </button>
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => onUpdateSources(config.sources.filter((s) => s.id !== src.id))}
                        className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                        aria-label={`Remove source ${src.label}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 pl-7 text-[11px]">
                    {renderHostStatus(src.path)}
                    {src.zipBeforeSync && src.path.trim() && (() => {
                      const name = src.path.trim().replace(/\/+$/, '').split('/').filter(Boolean).pop() || 'archive';
                      return (
                        <span className="font-mono text-slate-500 dark:text-slate-400">
                          Copies to {name}/{name}.zip (uses exclude patterns)
                        </span>
                      );
                    })()}
                  </div>

                  {isExpanded && config.destinations.length > 0 && (
                    <div className="mt-3 ml-7 flex flex-col gap-2 border-t border-slate-100 pt-3 dark:border-slate-800/80">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Leave blank to use each destination&apos;s default folder path.
                      </p>
                      {config.destinations.map((dest) => {
                        const overrideVal = src.destinationOverrides?.[dest.id] || '';
                        return (
                          <div key={dest.id} className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                            <span className="w-28 shrink-0 text-xs font-medium text-slate-600 dark:text-slate-300">
                              {dest.label}
                            </span>
                            <input
                              type="text"
                              disabled={isRunning}
                              value={overrideVal}
                              onChange={(e) => updateSourceOverride(src.id, dest.id, e.target.value)}
                              placeholder={`Default: ${dest.path}`}
                              className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Add Source Form */}
        <form
          onSubmit={handleAddSource}
          className="flex flex-col gap-2.5 border-t border-slate-200 bg-slate-50/70 px-5 py-3.5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900/50"
        >
          <input
            type="text"
            value={newSourceLabel}
            onChange={(e) => setNewSourceLabel(e.target.value)}
            placeholder="Label (e.g. Photos)"
            disabled={isRunning}
            className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none sm:w-36 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <input
              type="text"
              value={newSourcePath}
              onChange={(e) => setNewSourcePath(e.target.value)}
              placeholder="/Users/username/Documents"
              disabled={isRunning}
              className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="button"
              disabled={isRunning}
              onClick={() =>
                void openFolderPicker({
                  title: 'Choose New Source Folder',
                  initialPath: newSourcePath || envInfo?.homeDir || '/',
                  onSelect: (p) => {
                    setNewSourcePath(p);
                    if (!newSourceLabel.trim()) {
                      setNewSourceLabel(p.split('/').filter(Boolean).pop() || '');
                    }
                  },
                })
              }
              className="inline-flex shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400"
              title="Browse host folder"
              aria-label="Browse new source folder"
            >
              <FolderOpen className="h-3.5 w-3.5" />
            </button>
          </div>
          <button
            type="submit"
            disabled={isRunning || !newSourcePath.trim()}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Source
          </button>
        </form>
      </section>

      {browseTarget && (
        <FolderBrowserModal
          title={browseTarget.title}
          initialPath={browseTarget.initialPath}
          onSelect={browseTarget.onSelect}
          onClose={() => setBrowseTarget(null)}
        />
      )}
    </div>
  );
}
