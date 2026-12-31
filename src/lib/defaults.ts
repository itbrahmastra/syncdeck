import type { ResolvedJob, RsyncOptions, SyncConfig } from '../types/sync';

export const DEFAULT_CONFIG: SyncConfig = {
  destinations: [],
  sources: [],
  excludes: [
    { id: 'exc-dsstore', pattern: '.DS_Store', enabled: true },
    { id: 'exc-git', pattern: '.git', enabled: true },
    { id: 'exc-venv', pattern: '.venv', enabled: true },
    { id: 'exc-pycache', pattern: '__pycache__', enabled: true },
  ],
  options: {
    archive: true,
    compress: false,
    verbose: true,
    updateOnly: true,
    ignoreErrors: true,
    progress2: true,
    deleteExtraneous: false,
    dryRun: false,
    checksum: false,
    preserveSymlinks: false,
    humanReadable: false,
    wholeFile: true,
    inplace: false,
    modifyWindow1: false,
  },
};

export const COMMON_DEV_EXCLUDES = [
  'node_modules',
  'dist',
  'build',
  '.next',
  '.cache',
  '*.pyc',
  'target',
  'Thumbs.db',
] as const;

export const RSYNC_FLAG_ALLOWLIST = [
  '-a',
  '-z',
  '-v',
  '-W',
  '-azv',
  '--update',
  '--ignore-errors',
  '--info=progress2',
  '--progress',
  '--delete',
  '--dry-run',
  '--checksum',
  '--links',
  '--human-readable',
  '--whole-file',
  '--inplace',
  '--modify-window=1',
] as const;

export function buildRsyncFlagArgs(options: RsyncOptions, forceProgress2 = true): string[] {
  const args: string[] = [];
  if (options.archive) args.push('-a');
  if (options.compress) args.push('-z');
  if (options.verbose) args.push('-v');
  if (options.wholeFile) args.push('--whole-file');
  if (options.inplace) args.push('--inplace');
  if (options.modifyWindow1) args.push('--modify-window=1');
  if (options.updateOnly) args.push('--update');
  if (options.ignoreErrors) args.push('--ignore-errors');
  if (options.deleteExtraneous) args.push('--delete');
  if (options.dryRun) args.push('--dry-run');
  if (options.checksum) args.push('--checksum');
  if (options.preserveSymlinks) args.push('--links');
  if (options.humanReadable) args.push('--human-readable');
  if (options.progress2 && forceProgress2) {
    args.push('--info=progress2');
  } else {
    args.push('--progress');
  }
  return args;
}

export function resolveActiveJobs(config: SyncConfig): ResolvedJob[] {
  const jobs: ResolvedJob[] = [];
  const activeDestinations = config.destinations.filter((d) => d.enabled && d.path.trim());
  const activeSources = config.sources.filter((s) => s.enabled && s.path.trim());

  for (const dest of activeDestinations) {
    for (const src of activeSources) {
      const override = src.destinationOverrides?.[dest.id]?.trim();
      const destinationPath = override || dest.path.trim();
      jobs.push({
        id: `${dest.id}__${src.id}`,
        sourceId: src.id,
        sourceLabel: src.label.trim() || src.path.split('/').filter(Boolean).pop() || 'Source',
        sourcePath: src.path.trim(),
        destinationId: dest.id,
        destinationLabel: dest.label.trim() || dest.path.split('/').filter(Boolean).pop() || 'Destination',
        destinationPath,
        isOverride: Boolean(override),
        zipBeforeSync: Boolean(src.zipBeforeSync),
      });
    }
  }

  return jobs;
}

export function makeSafeVarName(label: string): string {
  const cleaned = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return 'dest';
  return /^[0-9]/.test(cleaned) ? `dest_${cleaned}` : cleaned;
}

export function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
