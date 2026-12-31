import type { ResolvedJob, SyncConfig } from '../types/sync';
import { resolveActiveJobs } from './defaults';

/** POSIX single-quote escaping so exported scripts safely handle spaces and special characters. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function getBasename(p: string): string {
  const parts = p.trim().split('/').filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : '';
}

/**
 * Append a trailing slash when the source and destination share the same folder name
 * so rsync syncs contents into the target instead of creating /dest/Name/Name.
 */
function formatRsyncSourcePath(sourcePath: string, destinationPath: string): string {
  const src = sourcePath.trim();
  if (!src || src === '/' || src.endsWith('/')) return src;
  const srcBase = getBasename(src);
  const dstBase = getBasename(destinationPath);
  if (srcBase && dstBase && srcBase === dstBase) {
    return `${src}/`;
  }
  return src;
}

function compactShortFlags(config: SyncConfig): string[] {
  const short: string[] = [];
  if (config.options.archive) short.push('a');
  if (config.options.compress) short.push('z');
  if (config.options.verbose) short.push('v');

  const flags: string[] = [];
  if (short.length > 0) flags.push(`-${short.join('')}`);
  if (config.options.wholeFile) flags.push('--whole-file');
  if (config.options.inplace) flags.push('--inplace');
  if (config.options.modifyWindow1) flags.push('--modify-window=1');
  if (config.options.updateOnly) flags.push('--update');
  if (config.options.ignoreErrors) flags.push('--ignore-errors');
  if (config.options.deleteExtraneous) flags.push('--delete');
  if (config.options.dryRun) flags.push('--dry-run');
  if (config.options.checksum) flags.push('--checksum');
  if (config.options.preserveSymlinks) flags.push('--links');
  if (config.options.humanReadable) flags.push('--human-readable');
  flags.push(config.options.progress2 ? '--info=progress2' : '--progress');
  return flags;
}

function normalizeZipExcludePattern(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:\*\*\/|\/)+/, '')
    .replace(/(?:\/\*\*|\/)+$/, '');
}

function buildZipExcludeArgs(folderName: string, excludes: string[]): string[] {
  const patterns: string[] = [];
  const seen = new Set<string>();
  const add = (p: string) => {
    if (!seen.has(p)) {
      seen.add(p);
      patterns.push(p);
    }
  };
  for (const raw of excludes) {
    const pattern = normalizeZipExcludePattern(raw);
    if (!pattern) continue;
    add(`${folderName}/${pattern}`);
    add(`${folderName}/${pattern}/`);
    add(`${folderName}/${pattern}/*`);
    add(`*/${pattern}`);
    add(`*/${pattern}/`);
    add(`*/${pattern}/*`);
  }
  return patterns.length > 0 ? ['-x', ...patterns.map((p) => shellQuote(p))] : [];
}

function resolveZipDest(folderName: string, destinationPath: string): string {
  const dst = destinationPath.trim().replace(/\/+$/, '') || '/';
  if (dst.toLowerCase().endsWith('.zip')) return dst;
  const dstBase = getBasename(dst);
  const targetDir = dstBase === folderName ? dst : `${dst === '/' ? '' : dst}/${folderName}`;
  return `${targetDir}/`;
}

export function generateSingleJobCommand(job: ResolvedJob, config: SyncConfig): string {
  const flags = compactShortFlags(config).join(' ');
  const activeExcludes = config.excludes
    .filter((e) => e.enabled && e.pattern.trim())
    .map((e) => e.pattern.trim());

  if (job.zipBeforeSync) {
    const srcTrimmed = job.sourcePath.trim().replace(/\/+$/, '') || '/';
    const folderName = getBasename(srcTrimmed) || 'archive';
    const parentDir = srcTrimmed.slice(0, Math.max(1, srcTrimmed.length - folderName.length)).replace(/\/+$/, '') || '/';
    const zipName = `${folderName}.zip`;
    const zipExcludes = buildZipExcludeArgs(folderName, activeExcludes);
    const rsyncFlags = compactShortFlags(config).filter((f) => f !== '--delete').join(' ');
    const zipDest = resolveZipDest(folderName, job.destinationPath);
    return [
      `tmp_dir="$(mktemp -d)"`,
      `(cd ${shellQuote(parentDir)} && zip -r -y -q "$tmp_dir"/${shellQuote(zipName)} ${shellQuote(folderName)}${zipExcludes.length > 0 ? ` ${zipExcludes.join(' ')}` : ''})`,
      ...(zipDest.toLowerCase().endsWith('.zip') ? [] : [`mkdir -p ${shellQuote(zipDest)}`]),
      `rsync ${rsyncFlags} "$tmp_dir"/${shellQuote(zipName)} ${shellQuote(zipDest)}`,
      `rm -rf "$tmp_dir"`,
    ].join('\n');
  }

  const sourceArg = formatRsyncSourcePath(job.sourcePath, job.destinationPath);
  const excFlags = activeExcludes.map((p) => `--exclude=${shellQuote(p)}`);

  const lines = [
    `rsync ${flags}${excFlags.length > 0 ? ' \\' : ` ${shellQuote(sourceArg)} ${shellQuote(job.destinationPath)}`}`,
  ];

  if (excFlags.length > 0) {
    for (const exc of excFlags) {
      lines.push(`  ${exc} \\`);
    }
    lines.push(`  ${shellQuote(sourceArg)} ${shellQuote(job.destinationPath)}`);
  }

  return lines.join('\n');
}

export function generateBashScript(config: SyncConfig): string {
  const activeDestinations = config.destinations.filter((d) => d.enabled && d.path.trim());
  const jobs = resolveActiveJobs(config);
  const flags = compactShortFlags(config).join(' ');
  const activeExcludes = config.excludes.filter((e) => e.enabled && e.pattern.trim());
  const rsyncFlagsNoDelete = compactShortFlags(config).filter((f) => f !== '--delete').join(' ');
  const hasZipJobs = jobs.some((j) => j.zipBeforeSync);

  const lines: string[] = [
    '#!/bin/bash',
    'set -uo pipefail',
    '',
    '# Generated by SyncDeck',
    '# Storage Destinations',
  ];

  for (const dest of activeDestinations) {
    lines.push(`${dest.varName}=${shellQuote(dest.path.trim())}`);
  }

  if (activeDestinations.length === 0) {
    lines.push('# (No destinations enabled)');
  }

  if (hasZipJobs) {
    lines.push('');
    lines.push('syncdeck_tmp="$(mktemp -d)"');
    lines.push('trap \'rm -rf "$syncdeck_tmp"\' EXIT');
  }

  lines.push('');
  lines.push('# Run rsync with progress information and copy only modified files');

  for (const dest of activeDestinations) {
    const destJobs = jobs.filter((j) => j.destinationId === dest.id);
    if (destJobs.length === 0) continue;

    lines.push('');
    lines.push('echo "#####################"');
    lines.push(`echo ${shellQuote(`Started Sync to ${dest.label}`)}`);
    lines.push('echo "#####################"');

    for (const job of destJobs) {
      const targetExpr = job.isOverride ? shellQuote(job.destinationPath) : `"$${dest.varName}"`;
      if (job.zipBeforeSync) {
        const srcTrimmed = job.sourcePath.trim().replace(/\/+$/, '') || '/';
        const folderName = getBasename(srcTrimmed) || 'archive';
        const parentDir = srcTrimmed.slice(0, Math.max(1, srcTrimmed.length - folderName.length)).replace(/\/+$/, '') || '/';
        const zipName = `${folderName}.zip`;
        const zipExcludes = buildZipExcludeArgs(folderName, activeExcludes.map((e) => e.pattern));
        lines.push('');
        lines.push(`# Zip and copy only ${zipName}`);
        lines.push(`zip_file="$syncdeck_tmp"/${shellQuote(zipName)}`);
        lines.push(`if [ ! -f "$zip_file" ]; then`);
        lines.push(`  (cd ${shellQuote(parentDir)} && zip -r -y -q "$zip_file" ${shellQuote(folderName)}${zipExcludes.length > 0 ? ` \\\n    ${zipExcludes[0]} \\\n    ${zipExcludes.slice(1).join(' \\\n    ')}` : ''})`);
        lines.push('fi');
        const resolvedOverrideZipDest = resolveZipDest(folderName, job.destinationPath);
        const destBase = getBasename(dest.path);
        const isZipFileTarget = job.isOverride && resolvedOverrideZipDest.toLowerCase().endsWith('.zip');
        const zipTargetExpr = job.isOverride
          ? shellQuote(resolvedOverrideZipDest)
          : destBase === folderName
            ? `"$${dest.varName}/"`
            : `"$${dest.varName}/${folderName}/"`;
        if (!isZipFileTarget) {
          lines.push(`mkdir -p ${zipTargetExpr}`);
        }
        lines.push(`rsync ${rsyncFlagsNoDelete} "$zip_file" ${zipTargetExpr}`);
        continue;
      }
      const sourceArg = formatRsyncSourcePath(job.sourcePath, job.destinationPath);
      lines.push('');
      lines.push(`source_dir=${shellQuote(sourceArg)}`);
      if (activeExcludes.length > 0) {
        lines.push(`rsync ${flags} \\`);
        for (const exc of activeExcludes) {
          lines.push(`  --exclude=${shellQuote(exc.pattern.trim())} \\`);
        }
        lines.push(`  "$source_dir" ${targetExpr}`);
      } else {
        lines.push(`rsync ${flags} "$source_dir" ${targetExpr}`);
      }
    }

    lines.push('');
    lines.push('echo "#####################"');
    lines.push(`echo ${shellQuote(`Ended Sync to ${dest.label}`)}`);
    lines.push('echo "#####################"');
  }

  if (jobs.length === 0) {
    lines.push('');
    lines.push('echo "No active source/destination pairs configured."');
  }

  lines.push('');
  return lines.join('\n');
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/x-shellscript') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
