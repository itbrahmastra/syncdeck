import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ALLOWED_RSYNC_FLAGS = new Set([
  '-a',
  '-z',
  '-v',
  '-W',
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
]);

const BLOCKED_DELETE_TARGETS = new Set([
  '/',
  '/bin',
  '/boot',
  '/dev',
  '/etc',
  '/lib',
  '/proc',
  '/root',
  '/sbin',
  '/sys',
  '/usr',
  '/var',
  '/System',
  '/Library',
  '/Applications',
  '/Users',
  '/Volumes',
]);

const BLOCKED_BROWSE_PREFIXES = ['/proc', '/sys', '/dev'];

interface SyncJobPayload {
  id: string;
  sourceLabel: string;
  sourcePath: string;
  destinationLabel: string;
  destinationPath: string;
  /** Internal flag: true when user supplied a trailing slash or basename matches destination. */
  copyContents?: boolean;
  /** When true, zip source folder locally and copy only the single .zip archive. */
  zipBeforeSync?: boolean;
}

interface SyncRequestBody {
  jobs: SyncJobPayload[];
  flags: string[];
  excludes: string[];
}

interface ActiveRunState {
  id: string;
  cancelled: boolean;
  child: ChildProcessWithoutNullStreams | null;
}

let activeRun: ActiveRunState | null = null;

function isSafePathString(raw: unknown): raw is string {
  return (
    typeof raw === 'string' &&
    raw.trim().length > 0 &&
    raw.length <= 4096 &&
    !raw.includes('\0')
  );
}

/**
 * In rsync, omitting the trailing slash on the source copies the directory itself inside
 * the destination (creating /dest/Folder/Folder when names match). Preserve any explicit
 * trailing slash, and also copy contents when source and destination share the same folder name.
 */
function shouldCopySourceContents(rawSourcePath: string, resolvedSrc: string, resolvedDst: string): boolean {
  const trimmedSrc = rawSourcePath.trim();
  if (trimmedSrc.length > 1 && trimmedSrc.endsWith('/')) {
    return true;
  }
  const srcBase = path.basename(resolvedSrc);
  const dstBase = path.basename(resolvedDst);
  return Boolean(srcBase && dstBase && srcBase === dstBase);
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
  return patterns.length > 0 ? ['-x', ...patterns] : [];
}

function resolveZipDestArg(resolvedSrc: string, resolvedDst: string): string {
  if (resolvedDst.toLowerCase().endsWith('.zip')) {
    return resolvedDst;
  }
  const folderName = path.basename(resolvedSrc) || 'archive';
  const dstBase = path.basename(resolvedDst);
  const targetDir = dstBase === folderName ? resolvedDst : path.join(resolvedDst, folderName);
  return targetDir === '/' ? '/' : `${targetDir}/`;
}

function formatArchiveBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let val = bytes / 1024;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i += 1;
  }
  return `${val.toFixed(val >= 100 ? 0 : 1)} ${units[i]}`;
}

function isSafeExclude(raw: unknown): raw is string {
  return (
    typeof raw === 'string' &&
    raw.trim().length > 0 &&
    raw.length <= 256 &&
    !raw.includes('\0') &&
    !raw.includes('\n') &&
    !raw.includes('\r')
  );
}

function getLocalConfigPath(): string {
  if (process.env.SYNCDECK_CONFIG_PATH && process.env.SYNCDECK_CONFIG_PATH.trim()) {
    return path.resolve(process.env.SYNCDECK_CONFIG_PATH.trim());
  }
  return path.join(os.homedir(), '.syncdeck', 'config.json');
}

function sanitizeConfigPayload(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.sources) || !Array.isArray(obj.destinations)) return null;
  if (obj.sources.length > 100 || obj.destinations.length > 50) return null;

  const sources = obj.sources.filter(
    (s): s is Record<string, unknown> =>
      Boolean(s && typeof s === 'object' && typeof (s as Record<string, unknown>).id === 'string' && typeof (s as Record<string, unknown>).path === 'string'),
  );
  const destinations = obj.destinations.filter(
    (d): d is Record<string, unknown> =>
      Boolean(d && typeof d === 'object' && typeof (d as Record<string, unknown>).id === 'string' && typeof (d as Record<string, unknown>).path === 'string'),
  );
  const excludes = Array.isArray(obj.excludes)
    ? obj.excludes.filter(
        (e): e is Record<string, unknown> =>
          Boolean(e && typeof e === 'object' && typeof (e as Record<string, unknown>).pattern === 'string'),
      )
    : [];
  const options = obj.options && typeof obj.options === 'object' ? obj.options : {};

  return { sources, destinations, excludes, options };
}

interface RsyncInstallation {
  path: string;
  version: string;
  shortVersion: string;
  supportsProgress2: boolean;
  isSystemDefault: boolean;
}

function inspectRsyncBinary(binaryPath: string): RsyncInstallation | null {
  try {
    const res = spawnSync(binaryPath, ['--version'], {
      shell: false,
      encoding: 'utf8',
      timeout: 3000,
    });
    if (res.error || res.status !== 0) return null;
    const firstLine = (res.stdout || res.stderr || '').split(/\r?\n/)[0]?.trim() || 'rsync';
    const isOpenRsync = /openrsync/i.test(firstLine);
    const versionMatch = firstLine.match(/version\s+(\d+)\.(\d+)\.(\d+)/i);
    let supportsProgress2 = false;
    let shortVersion = isOpenRsync ? 'openrsync' : 'unknown';
    if (versionMatch && !isOpenRsync) {
      const major = parseInt(versionMatch[1], 10);
      const minor = parseInt(versionMatch[2], 10);
      shortVersion = `${versionMatch[1]}.${versionMatch[2]}.${versionMatch[3]}`;
      supportsProgress2 = major > 3 || (major === 3 && minor >= 1);
    }
    return {
      path: binaryPath,
      version: firstLine.slice(0, 140),
      shortVersion,
      supportsProgress2,
      isSystemDefault: binaryPath === '/usr/bin/rsync',
    };
  } catch {
    return null;
  }
}

function detectAllRsyncInstallations(): RsyncInstallation[] {
  const candidates = ['/opt/homebrew/bin/rsync', '/usr/local/bin/rsync', '/usr/bin/rsync'];
  const found: RsyncInstallation[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      const info = inspectRsyncBinary(candidate);
      if (info && !seen.has(info.path)) {
        seen.add(info.path);
        found.push(info);
      }
    } catch {
      // Skip missing binary
    }
  }
  if (found.length === 0) {
    const fallback = inspectRsyncBinary('rsync');
    if (fallback) found.push(fallback);
  }
  return found;
}

function resolveRsyncBinary(): string {
  const candidates = ['/opt/homebrew/bin/rsync', '/usr/local/bin/rsync', '/usr/bin/rsync'];
  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // Try next candidate
    }
  }
  return 'rsync';
}

function detectRsync(): {
  available: boolean;
  version: string | null;
  shortVersion: string | null;
  supportsProgress2: boolean;
  isOutdated: boolean;
  binaryPath: string;
  installations: RsyncInstallation[];
} {
  const installations = detectAllRsyncInstallations();
  const primary = installations[0];
  if (!primary) {
    return {
      available: false,
      version: null,
      shortVersion: null,
      supportsProgress2: false,
      isOutdated: true,
      binaryPath: resolveRsyncBinary(),
      installations: [],
    };
  }
  return {
    available: true,
    version: primary.version,
    shortVersion: primary.shortVersion,
    supportsProgress2: primary.supportsProgress2,
    isOutdated: !primary.supportsProgress2,
    binaryPath: primary.path,
    installations,
  };
}

function detectHomebrew(): { available: boolean; version: string | null; path: string | null } {
  const candidates = ['/opt/homebrew/bin/brew', '/usr/local/bin/brew', 'brew'];
  for (const candidate of candidates) {
    try {
      if (candidate !== 'brew') {
        fs.accessSync(candidate, fs.constants.X_OK);
      }
      const res = spawnSync(candidate, ['--version'], {
        shell: false,
        encoding: 'utf8',
        timeout: 3000,
      });
      if (!res.error && res.status === 0) {
        const firstLine = (res.stdout || '').split(/\r?\n/)[0]?.trim() || 'Homebrew';
        return {
          available: true,
          version: firstLine.slice(0, 80),
          path: candidate === 'brew' ? null : candidate,
        };
      }
    } catch {
      // Try next candidate
    }
  }
  return { available: false, version: null, path: null };
}

function checkPathStatus(rawPath: string) {
  const clean = rawPath.trim();
  if (!isSafePathString(clean)) {
    return { exists: false, isDirectory: false, readable: false, writable: false };
  }
  const resolved = path.resolve(clean);
  try {
    const stat = fs.statSync(resolved);
    let readable = false;
    let writable = false;
    try {
      fs.accessSync(resolved, fs.constants.R_OK);
      readable = true;
    } catch {
      readable = false;
    }
    try {
      fs.accessSync(resolved, fs.constants.W_OK);
      writable = true;
    } catch {
      writable = false;
    }
    return {
      exists: true,
      isDirectory: stat.isDirectory(),
      readable,
      writable,
    };
  } catch {
    // Also check parent existence for destination paths that rsync would create
    return { exists: false, isDirectory: false, readable: false, writable: false };
  }
}

function parseSpeedToBytes(numStr: string, unitStr: string): number {
  const num = parseFloat(numStr.replace(/,/g, ''));
  if (!Number.isFinite(num) || num < 0) return 0;
  const u = unitStr.toUpperCase();
  const mult: Record<string, number> = {
    B: 1,
    KB: 1024,
    KIB: 1024,
    K: 1024,
    MB: 1024 ** 2,
    MIB: 1024 ** 2,
    M: 1024 ** 2,
    GB: 1024 ** 3,
    GIB: 1024 ** 3,
    G: 1024 ** 3,
    TB: 1024 ** 4,
    TIB: 1024 ** 4,
    T: 1024 ** 4,
  };
  return num * (mult[u] || 1);
}

function parseEtaToSeconds(etaStr: string | undefined): number | null {
  if (!etaStr || etaStr.includes('?')) return null;
  const parts = etaStr.split(':').map((p) => parseInt(p, 10));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2 && parts.every((n) => Number.isFinite(n))) {
    return parts[0] * 60 + parts[1];
  }
  return null;
}

interface ParsedProgress {
  bytesTransferred: number;
  percent: number;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  xfr: number | null;
  remaining: number | null;
  total: number | null;
  isIncremental: boolean;
}

function parseProgress2Line(line: string): ParsedProgress | null {
  // Matches rsync --info=progress2 and --progress lines, including unknown ETA (??:??:??),
  // binary units (KiB/MiB/GiB), and trailing (xfr#0, ir-chk=1032/4338) / (xfer#1, to-check=5/10).
  const match = line.match(
    /^\s*([\d,.]+\s*[KMGT]?i?B?)\s+(\d{1,3})%\s+([\d,.]+)\s*([KMGT]?i?B?)\/s(?:\s+(\d+:\d{2}(?::\d{2})?|\?{1,2}:\?{2}(?::\?{2})?))?(.*)$/i,
  );
  if (!match) return null;

  const bytesRaw = match[1].replace(/\s+/g, '');
  const bytesUnitMatch = bytesRaw.match(/^([\d,.]+)([KMGT]?i?B?)?$/i);
  const bytesTransferred = bytesUnitMatch
    ? parseSpeedToBytes(bytesUnitMatch[1], bytesUnitMatch[2] || 'B')
    : 0;
  const percent = Math.min(100, Math.max(0, parseInt(match[2], 10)));
  const speedBytesPerSec = parseSpeedToBytes(match[3], match[4] || 'B');
  const etaSeconds = parseEtaToSeconds(match[5]);

  const tail = match[6] || '';
  const chkMatch = tail.match(/xfe?r#(\d+),\s*(ir-chk|to-chk|to-check)=(\d+)\/(\d+)/i);
  const xfr = chkMatch ? parseInt(chkMatch[1], 10) : null;
  const isIncremental = chkMatch ? chkMatch[2].toLowerCase() === 'ir-chk' : false;
  const remaining = chkMatch ? parseInt(chkMatch[3], 10) : null;
  const total = chkMatch ? parseInt(chkMatch[4], 10) : null;

  return {
    bytesTransferred,
    percent,
    speedBytesPerSec,
    etaSeconds,
    xfr,
    remaining,
    total,
    isIncremental,
  };
}

function looksLikeRsyncProgressLine(line: string): boolean {
  if (/^\s*[\d,.]+\s*[KMGT]?i?B?\s+\d{1,3}%\s+[\d,.]+\s*[KMGT]?i?B?\/s\b/i.test(line)) {
    return true;
  }
  if (/\(xfe?r#\d+,\s*(?:ir-chk|to-chk|to-check)=\d+\/\d+\)/i.test(line)) {
    return true;
  }
  return false;
}

function isIgnoredRsyncVerboseLine(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  if (looksLikeRsyncProgressLine(t)) return true;
  if (t.startsWith('sending incremental file list')) return true;
  if (t.startsWith('sending file list')) return true;
  if (t.startsWith('building file list')) return true;
  if (t.startsWith('sent ') && t.includes('bytes/sec')) return true;
  if (t.startsWith('total size is ')) return true;
  if (t.startsWith('created directory ')) return true;
  return false;
}

function sendSse(res: Response, event: string, data: unknown) {
  if (res.writableEnded || res.destroyed) return;
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function registerApiRoutes(app: express.Express) {
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/env', (req: Request, res: Response) => {
    const rsync = detectRsync();
    const brew = detectHomebrew();
    const rawPaths = req.query.paths;
    const pathsList: string[] = [];
    if (typeof rawPaths === 'string' && rawPaths.trim()) {
      for (const p of rawPaths.split('\n')) {
        const trimmed = p.trim();
        if (trimmed && pathsList.length < 40 && isSafePathString(trimmed)) {
          pathsList.push(trimmed);
        }
      }
    }

    const pathChecks: Record<string, ReturnType<typeof checkPathStatus>> = {};
    for (const p of pathsList) {
      pathChecks[p] = checkPathStatus(p);
    }

    res.json({
      platform: os.platform(),
      arch: os.arch(),
      hostname: os.hostname(),
      homeDir: os.homedir(),
      rsyncAvailable: rsync.available,
      rsyncVersion: rsync.version,
      rsyncShortVersion: rsync.shortVersion,
      rsyncBinaryPath: rsync.binaryPath,
      rsyncIsOutdated: rsync.isOutdated,
      supportsProgress2: rsync.supportsProgress2,
      rsyncInstallations: rsync.installations,
      brewAvailable: brew.available,
      brewVersion: brew.version,
      brewPath: brew.path,
      configPath: getLocalConfigPath(),
      pathChecks,
    });
  });

  app.get('/api/config', (_req: Request, res: Response) => {
    const configPath = getLocalConfigPath();
    try {
      if (!fs.existsSync(configPath)) {
        res.json({ exists: false, configPath, config: null });
        return;
      }
      const raw = fs.readFileSync(configPath, 'utf8');
      const parsed = sanitizeConfigPayload(JSON.parse(raw));
      if (!parsed) {
        res.status(422).json({ exists: false, configPath, config: null, error: 'Local config file format is invalid.' });
        return;
      }
      res.json({ exists: true, configPath, config: parsed });
    } catch {
      res.status(500).json({ exists: false, configPath, config: null, error: 'Could not read local config file.' });
    }
  });

  app.put('/api/config', (req: Request, res: Response) => {
    const configPath = getLocalConfigPath();
    const sanitized = sanitizeConfigPayload(req.body);
    if (!sanitized) {
      res.status(400).json({ error: 'Invalid configuration payload.' });
      return;
    }
    try {
      const dir = path.dirname(configPath);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      try {
        fs.chmodSync(dir, 0o700);
      } catch {
        // Ignore on filesystems that don't support POSIX modes
      }
      const tmpPath = `${configPath}.${process.pid}.tmp`;
      fs.writeFileSync(tmpPath, `${JSON.stringify(sanitized, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmpPath, configPath);
      try {
        fs.chmodSync(configPath, 0o600);
      } catch {
        // Ignore
      }
      res.json({ saved: true, configPath });
    } catch {
      res.status(500).json({ error: 'Could not save local config file.' });
    }
  });

  app.get('/api/fs/browse', (req: Request, res: Response) => {
    const requested = typeof req.query.path === 'string' && req.query.path.trim()
      ? req.query.path.trim()
      : os.homedir();

    if (!isSafePathString(requested)) {
      res.status(400).json({ error: 'Invalid directory path.' });
      return;
    }

    const currentPath = path.resolve(requested);
    if (BLOCKED_BROWSE_PREFIXES.some((prefix) => currentPath === prefix || currentPath.startsWith(`${prefix}/`))) {
      res.status(403).json({ error: 'This system directory cannot be browsed.' });
      return;
    }

    try {
      const stat = fs.statSync(currentPath);
      if (!stat.isDirectory()) {
        res.status(400).json({ error: 'Selected path is not a directory.' });
        return;
      }

      const dirents = fs.readdirSync(currentPath, { withFileTypes: true });
      const entries = dirents
        .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
        .map((d) => ({
          name: d.name,
          path: path.join(currentPath, d.name),
        }))
        .sort((a, b) => a.name.localeCompare(b.name))
        .slice(0, 200);

      const parentPath = path.dirname(currentPath) !== currentPath ? path.dirname(currentPath) : null;
      res.json({ currentPath, parentPath, entries });
    } catch {
      res.status(404).json({
        currentPath,
        parentPath: path.dirname(currentPath) !== currentPath ? path.dirname(currentPath) : null,
        entries: [],
        error: 'Directory does not exist or cannot be read on this machine.',
      });
    }
  });

  app.post('/api/sync/stop', (_req: Request, res: Response) => {
    if (!activeRun) {
      res.json({ stopped: false, message: 'No sync currently running.' });
      return;
    }
    activeRun.cancelled = true;
    const child = activeRun.child;
    if (child && !child.killed) {
      child.kill('SIGTERM');
      setTimeout(() => {
        if (!child.killed) {
          child.kill('SIGKILL');
        }
      }, 2500);
    }
    res.json({ stopped: true });
  });

  app.post('/api/sync/start', async (req: Request, res: Response) => {
    if (activeRun) {
      res.status(409).json({ error: 'A sync operation is already running.' });
      return;
    }

    const body = req.body as Partial<SyncRequestBody>;
    if (!Array.isArray(body?.jobs) || body.jobs.length === 0) {
      res.status(400).json({ error: 'Provide at least one source and destination pair.' });
      return;
    }

    if (body.jobs.length > 50) {
      res.status(400).json({ error: 'Maximum of 50 sync pairs per run.' });
      return;
    }

    const rsync = detectRsync();
    if (!rsync.available) {
      res.status(503).json({ error: 'rsync is not installed or not available in PATH on this machine.' });
      return;
    }

    const rawFlags = Array.isArray(body.flags) ? body.flags : [];
    const safeFlags: string[] = [];
    for (const flag of rawFlags) {
      if (typeof flag !== 'string' || !ALLOWED_RSYNC_FLAGS.has(flag)) {
        res.status(400).json({ error: `Disallowed rsync option: ${String(flag).slice(0, 32)}` });
        return;
      }
      if (flag === '--info=progress2' && !rsync.supportsProgress2) {
        if (!safeFlags.includes('--progress')) {
          safeFlags.push('--progress');
        }
      } else if (!safeFlags.includes(flag)) {
        safeFlags.push(flag);
      }
    }

    const rawExcludes = Array.isArray(body.excludes) ? body.excludes : [];
    const safeExcludes: string[] = [];
    for (const exc of rawExcludes) {
      if (!isSafeExclude(exc)) {
        res.status(400).json({ error: 'Invalid exclude pattern.' });
        return;
      }
      safeExcludes.push(exc.trim());
    }

    const jobs: SyncJobPayload[] = [];
    const hasDelete = safeFlags.includes('--delete');
    for (const j of body.jobs) {
      if (!j || !isSafePathString(j.sourcePath) || !isSafePathString(j.destinationPath)) {
        res.status(400).json({ error: 'Every sync pair must include valid source and destination paths.' });
        return;
      }
      const resolvedSrc = path.resolve(j.sourcePath.trim());
      const resolvedDst = path.resolve(j.destinationPath.trim());
      const copyContents = shouldCopySourceContents(j.sourcePath, resolvedSrc, resolvedDst);
      if (hasDelete && BLOCKED_DELETE_TARGETS.has(resolvedDst)) {
        res.status(400).json({ error: `Refusing to run --delete targeting system directory ${resolvedDst}.` });
        return;
      }
      jobs.push({
        id: typeof j.id === 'string' ? j.id.slice(0, 120) : `${resolvedDst}__${resolvedSrc}`,
        sourceLabel: typeof j.sourceLabel === 'string' ? j.sourceLabel.slice(0, 80) : path.basename(resolvedSrc),
        sourcePath: resolvedSrc,
        destinationLabel:
          typeof j.destinationLabel === 'string' ? j.destinationLabel.slice(0, 80) : path.basename(resolvedDst),
        destinationPath: resolvedDst,
        copyContents,
        zipBeforeSync: Boolean(j.zipBeforeSync),
      });
    }

    const runState: ActiveRunState = {
      id: `run-${Date.now()}`,
      cancelled: false,
      child: null,
    };
    activeRun = runState;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const onClose = () => {
      if (!runState.cancelled) {
        runState.cancelled = true;
        if (runState.child && !runState.child.killed) {
          runState.child.kill('SIGTERM');
        }
      }
    };
    res.on('close', onClose);

    sendSse(res, 'run_start', {
      runId: runState.id,
      totalJobs: jobs.length,
      rsyncVersion: rsync.version,
    });

    let completed = 0;
    let failed = 0;
    const isDryRun = safeFlags.includes('--dry-run');
    const zipCache = new Map<string, string>();
    let zipTempRoot: string | null = null;

    try {
      for (const job of jobs) {
        if (runState.cancelled) {
          sendSse(res, 'job_end', { jobId: job.id, status: 'cancelled' });
          continue;
        }

        const srcStatus = checkPathStatus(job.sourcePath);
        if (!srcStatus.exists) {
          failed += 1;
          sendSse(res, 'log', {
            level: 'error',
            jobLabel: `${job.sourceLabel} -> ${job.destinationLabel}`,
            message: `Source not found: ${job.sourcePath}`,
          });
          sendSse(res, 'job_end', {
            jobId: job.id,
            status: 'error',
            errorMessage: `Source folder not found: ${job.sourcePath}`,
          });
          continue;
        }

        let rsyncSourceArg =
          job.copyContents && job.sourcePath !== '/' && !job.sourcePath.endsWith('/')
            ? `${job.sourcePath}/`
            : job.sourcePath;
        let jobFlags = safeFlags;
        let jobExcludes = safeExcludes;

        if (job.zipBeforeSync) {
          const folderName = path.basename(job.sourcePath) || 'archive';
          const safeZipName = `${folderName.replace(/[\0/]/g, '_')}.zip`;
          const jobLabel = `${job.sourceLabel} -> ${job.destinationLabel}`;
          const zipDestArg = resolveZipDestArg(job.sourcePath, job.destinationPath);

          if (isDryRun) {
            sendSse(res, 'job_start', { jobId: job.id, sourcePath: job.sourcePath, destinationPath: zipDestArg });
            sendSse(res, 'log', {
              level: 'info',
              jobLabel,
              message: `[dry-run] Would zip ${job.sourcePath} as ${safeZipName} and copy to ${zipDestArg}`,
            });
            completed += 1;
            sendSse(res, 'job_end', { jobId: job.id, status: 'completed', percent: 100 });
            continue;
          }

          sendSse(res, 'job_start', { jobId: job.id, sourcePath: job.sourcePath, destinationPath: zipDestArg });

          let cachedZip = zipCache.get(job.sourcePath);
          if (!cachedZip) {
            if (!zipTempRoot) {
              zipTempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'syncdeck-zip-'));
              try {
                fs.chmodSync(zipTempRoot, 0o700);
              } catch {
                // Ignore on non-POSIX filesystems
              }
            }
            const jobTempDir = path.join(zipTempRoot, `src-${zipCache.size + 1}`);
            fs.mkdirSync(jobTempDir, { recursive: true, mode: 0o700 });
            const archivePath = path.join(jobTempDir, safeZipName);
            const parentDir = path.dirname(job.sourcePath);
            const zipArgs = [
              '-r',
              '-y',
              '-q',
              archivePath,
              folderName,
              ...buildZipExcludeArgs(folderName, safeExcludes),
            ];

            sendSse(res, 'progress', {
              jobId: job.id,
              bytesTransferred: 0,
              percent: 0,
              speedBytesPerSec: 0,
              etaSeconds: null,
              currentFile: '',
              statusText: `Zipping ${folderName} -> ${safeZipName}...`,
              filesCopied: 0,
            });
            sendSse(res, 'log', {
              level: 'info',
              jobLabel,
              message: `Creating archive ${safeZipName}${safeExcludes.length > 0 ? ` (excluding: ${safeExcludes.join(', ')})` : ''}...`,
            });

            const zipStartAt = Date.now();
            const zipExitCode = await new Promise<number | null>((resolve) => {
              const zipChild = spawn('zip', zipArgs, { cwd: parentDir, shell: false });
              runState.child = zipChild;
              let zipErrBuf = '';

              zipChild.stderr.on('data', (chunk: Buffer) => {
                zipErrBuf += chunk.toString('utf8');
                const parts = zipErrBuf.split(/[\r\n]+/);
                zipErrBuf = parts.pop() || '';
                for (const part of parts) {
                  const t = part.trim();
                  if (t) {
                    sendSse(res, 'log', { level: 'warn', jobLabel, message: t });
                  }
                }
              });

              zipChild.on('error', (err) => {
                sendSse(res, 'log', {
                  level: 'error',
                  jobLabel,
                  message: `Could not run zip: ${err.message}`,
                });
                resolve(1);
              });

              zipChild.on('close', (code) => {
                if (zipErrBuf.trim()) {
                  sendSse(res, 'log', { level: 'warn', jobLabel, message: zipErrBuf.trim() });
                }
                runState.child = null;
                resolve(code);
              });
            });

            if (runState.cancelled) {
              sendSse(res, 'job_end', { jobId: job.id, status: 'cancelled' });
              continue;
            }
            if (zipExitCode !== 0 || !fs.existsSync(archivePath)) {
              failed += 1;
              sendSse(res, 'job_end', {
                jobId: job.id,
                status: 'error',
                errorMessage: `zip exited with code ${zipExitCode ?? 'unknown'}`,
              });
              continue;
            }

            const zipSize = fs.statSync(archivePath).size;
            const zipSec = ((Date.now() - zipStartAt) / 1000).toFixed(1);
            sendSse(res, 'log', {
              level: 'info',
              jobLabel,
              message: `Archive ready: ${safeZipName} (${formatArchiveBytes(zipSize)} in ${zipSec}s). Copying to ${zipDestArg}...`,
            });
            cachedZip = archivePath;
            zipCache.set(job.sourcePath, cachedZip);
          }

          if (!zipDestArg.toLowerCase().endsWith('.zip')) {
            try {
              fs.mkdirSync(zipDestArg, { recursive: true });
            } catch {
              // Let rsync report any permission or mount error
            }
          }

          rsyncSourceArg = cachedZip;
          jobFlags = safeFlags.filter((f) => f !== '--delete');
          jobExcludes = [];
        } else {
          sendSse(res, 'job_start', { jobId: job.id, sourcePath: rsyncSourceArg, destinationPath: job.destinationPath });
        }

        const rsyncDestArg = job.zipBeforeSync
          ? resolveZipDestArg(job.sourcePath, job.destinationPath)
          : job.destinationPath;

        const args = [
          ...jobFlags,
          ...jobExcludes.map((pattern) => `--exclude=${pattern}`),
          rsyncSourceArg,
          rsyncDestArg,
        ];

        const exitCode = await new Promise<number | null>((resolve) => {
          const child = spawn(rsync.binaryPath, args, { shell: false });
          runState.child = child;
          let stdoutBuf = '';
          let stderrBuf = '';
          let filesCopied = 0;
          let lastFile = '';
          let lastBytes = 0;
          let lastPercent = 0;
          let lastSpeed = 0;
          let lastEta: number | null = null;
          let lastStatusText = '';
          let lastProgressEmitAt = 0;
          let lastFileEmitAt = 0;
          let dirtyProgress = false;
          let dirtyFile = false;
          const SSE_THROTTLE_MS = 90;

          const emitProgress = (force = false) => {
            const now = Date.now();
            if (!force && now - lastProgressEmitAt < SSE_THROTTLE_MS) {
              dirtyProgress = true;
              return;
            }
            lastProgressEmitAt = now;
            dirtyProgress = false;
            sendSse(res, 'progress', {
              jobId: job.id,
              bytesTransferred: lastBytes,
              percent: lastPercent,
              speedBytesPerSec: lastSpeed,
              etaSeconds: lastEta,
              currentFile: lastFile,
              statusText: lastStatusText,
              filesCopied,
            });
          };

          const emitFile = (force = false) => {
            if (!lastFile) return;
            const now = Date.now();
            if (!force && now - lastFileEmitAt < SSE_THROTTLE_MS) {
              dirtyFile = true;
              return;
            }
            lastFileEmitAt = now;
            dirtyFile = false;
            sendSse(res, 'file', {
              jobId: job.id,
              file: lastFile,
              filesCopied,
            });
          };

          const handleStdoutLine = (rawLine: string) => {
            const line = rawLine.trim();
            if (!line) return;

            const prog = parseProgress2Line(line);
            if (prog) {
              lastBytes = prog.bytesTransferred;
              lastPercent = prog.percent;
              lastSpeed = prog.speedBytesPerSec;
              lastEta = prog.etaSeconds;
              if (prog.xfr !== null && prog.xfr > filesCopied) {
                filesCopied = prog.xfr;
              }
              if (prog.remaining !== null && prog.total !== null) {
                const checked = Math.max(0, prog.total - prog.remaining);
                lastStatusText =
                  prog.xfr === 0 || (prog.isIncremental && prog.bytesTransferred === 0)
                    ? `Checking files (${checked.toLocaleString()} / ${prog.total.toLocaleString()})...`
                    : '';
              }
              emitProgress(false);
              return;
            }

            if (isIgnoredRsyncVerboseLine(line)) return;

            // Treat non-progress verbose lines as file paths being copied
            if (!line.startsWith('rsync:') && !line.startsWith('receiving ')) {
              lastFile = line;
              lastStatusText = '';
              if (!line.endsWith('/')) {
                filesCopied += 1;
              }
              emitFile(false);
            }
          };

          child.stdout.on('data', (chunk: Buffer) => {
            stdoutBuf += chunk.toString('utf8');
            const parts = stdoutBuf.split(/[\r\n]+/);
            stdoutBuf = parts.pop() || '';
            for (const part of parts) {
              handleStdoutLine(part);
            }
          });

          child.stderr.on('data', (chunk: Buffer) => {
            stderrBuf += chunk.toString('utf8');
            const parts = stderrBuf.split(/[\r\n]+/);
            stderrBuf = parts.pop() || '';
            for (const part of parts) {
              const t = part.trim();
              if (t) {
                sendSse(res, 'log', {
                  level: 'warn',
                  jobLabel: `${job.sourceLabel} -> ${job.destinationLabel}`,
                  message: t,
                });
              }
            }
          });

          child.on('error', (err) => {
            sendSse(res, 'log', {
              level: 'error',
              jobLabel: `${job.sourceLabel} -> ${job.destinationLabel}`,
              message: err.message,
            });
            resolve(1);
          });

          child.on('close', (code) => {
            if (stdoutBuf.trim()) handleStdoutLine(stdoutBuf);
            if (dirtyFile) emitFile(true);
            if (dirtyProgress || lastBytes > 0) emitProgress(true);
            runState.child = null;
            resolve(code);
          });
        });

        if (runState.cancelled) {
          sendSse(res, 'job_end', { jobId: job.id, status: 'cancelled' });
        } else if (exitCode === 0) {
          completed += 1;
          sendSse(res, 'job_end', { jobId: job.id, status: 'completed', percent: 100 });
        } else {
          failed += 1;
          sendSse(res, 'job_end', {
            jobId: job.id,
            status: 'error',
            errorMessage: `rsync exited with code ${exitCode ?? 'unknown'}`,
          });
        }
      }

      sendSse(res, 'complete', {
        status: runState.cancelled ? 'cancelled' : failed > 0 && completed === 0 ? 'error' : 'completed',
        completed,
        failed,
      });
    } finally {
      res.off('close', onClose);
      if (zipTempRoot) {
        try {
          fs.rmSync(zipTempRoot, { recursive: true, force: true });
        } catch {
          // Ignore cleanup errors
        }
      }
      if (activeRun === runState) {
        activeRun = null;
      }
      if (!res.writableEnded) {
        res.end();
      }
    }
  });
}

export function stopActiveSync(): boolean {
  if (!activeRun) return false;
  activeRun.cancelled = true;
  const child = activeRun.child;
  if (child && !child.killed) {
    child.kill('SIGTERM');
    setTimeout(() => {
      if (!child.killed) {
        child.kill('SIGKILL');
      }
    }, 2500);
  }
  return true;
}

export interface StartServerOptions {
  port?: number;
  host?: string;
  production?: boolean;
  distDir?: string;
}

export async function startServer(options: StartServerOptions = {}) {
  const port = options.port ?? PORT;
  const host = options.host ?? '0.0.0.0';
  const production = options.production ?? isProduction;
  const distDir = options.distDir ?? path.resolve(__dirname, 'dist');

  const app = express();
  const httpServer = http.createServer(app);
  const disableHmr = process.env.DISABLE_HMR === 'true';
  registerApiRoutes(app);

  if (!production) {
    if (disableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript');
        res.send(`
export class ErrorOverlay extends HTMLElement {}
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const idx = url.indexOf('?');
  const hashIdx = url.indexOf('#');
  const end = hashIdx === -1 ? url.length : hashIdx;
  const pathname = url.slice(0, idx === -1 ? end : Math.min(idx, end));
  const search = idx === -1 ? '' : url.slice(idx + 1, end);
  const hash = hashIdx === -1 ? '' : url.slice(hashIdx);
  return pathname + '?' + queryToInject + (search ? '&' + search : '') + hash;
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
`);
      });
    }

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : true,
        ws: disableHmr ? false : { server: httpServer },
        watch: disableHmr ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, host, () => {
      httpServer.off('error', reject);
      resolve();
    });
  });

  const address = httpServer.address();
  const boundPort = typeof address === 'object' && address ? address.port : port;
  console.log(`SyncDeck listening on http://${host}:${boundPort}`);

  const close = () =>
    new Promise<void>((resolve) => {
      stopActiveSync();
      httpServer.close(() => resolve());
    });

  return { httpServer, port: boundPort, close };
}

const isDirectRun =
  typeof process.argv[1] === 'string' && path.resolve(process.argv[1]) === __filename;

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start SyncDeck server:', err);
    process.exit(1);
  });
}
