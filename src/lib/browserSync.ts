export interface PickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
  }) => Promise<FileSystemDirectoryHandle>;
}

export function supportsDirectoryPicker(): boolean {
  return typeof window !== 'undefined' && typeof (window as PickerWindow).showDirectoryPicker === 'function';
}

export async function pickDirectory(mode: 'read' | 'readwrite'): Promise<FileSystemDirectoryHandle | null> {
  const picker = (window as PickerWindow).showDirectoryPicker;
  if (!picker) return null;
  try {
    return await picker({ mode });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return null;
    }
    throw err;
  }
}

export function matchesExcludePattern(name: string, relativePath: string, patterns: string[]): boolean {
  for (const raw of patterns) {
    const p = raw.trim();
    if (!p) continue;
    if (p.includes('*')) {
      const escaped = p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
      const regex = new RegExp(`^${escaped}$`);
      if (regex.test(name) || regex.test(relativePath)) return true;
    } else {
      if (name === p || relativePath === p || relativePath.split('/').includes(p)) {
        return true;
      }
    }
  }
  return false;
}

export interface BrowserSyncCallbacks {
  onScanComplete: (fileCount: number, totalBytes: number) => void;
  onProgress: (update: {
    percent: number;
    bytesTransferred: number;
    totalBytes: number;
    speedBytesPerSec: number;
    etaSeconds: number | null;
    currentFile: string;
    filesCopied: number;
    filesSkipped: number;
  }) => void;
  onLog: (level: 'info' | 'file' | 'warn' | 'error' | 'done', message: string) => void;
}

interface QueuedFile {
  relativePath: string;
  segments: string[];
  handle: FileSystemFileHandle;
  size: number;
  lastModified: number;
}

async function collectFiles(
  dir: FileSystemDirectoryHandle,
  prefix: string[],
  excludes: string[],
  out: QueuedFile[],
  signal: AbortSignal,
): Promise<void> {
  for await (const [name, entry] of dir.entries()) {
    if (signal.aborted) return;
    const segments = [...prefix, name];
    const rel = segments.join('/');
    if (matchesExcludePattern(name, rel, excludes)) continue;

    if (entry.kind === 'directory') {
      await collectFiles(entry as FileSystemDirectoryHandle, segments, excludes, out, signal);
    } else if (entry.kind === 'file') {
      const fileHandle = entry as FileSystemFileHandle;
      const file = await fileHandle.getFile();
      out.push({
        relativePath: rel,
        segments,
        handle: fileHandle,
        size: file.size,
        lastModified: file.lastModified,
      });
    }
  }
}

async function getOrCreateNestedDir(
  root: FileSystemDirectoryHandle,
  dirSegments: string[],
  create: boolean,
): Promise<FileSystemDirectoryHandle | null> {
  let curr = root;
  for (const seg of dirSegments) {
    try {
      curr = await curr.getDirectoryHandle(seg, { create });
    } catch {
      return null;
    }
  }
  return curr;
}

export async function runBrowserFolderSync(params: {
  sourceHandle: FileSystemDirectoryHandle;
  destHandle: FileSystemDirectoryHandle;
  excludes: string[];
  updateOnly: boolean;
  dryRun: boolean;
  signal: AbortSignal;
  callbacks: BrowserSyncCallbacks;
}): Promise<{
  status: 'completed' | 'cancelled';
  filesCopied: number;
  filesSkipped: number;
  bytesTransferred: number;
  totalBytes: number;
  avgSpeedBytesPerSec: number;
}> {
  const { sourceHandle, destHandle, excludes, updateOnly, dryRun, signal, callbacks } = params;

  callbacks.onLog('info', `Scanning ${sourceHandle.name}...`);
  const files: QueuedFile[] = [];
  await collectFiles(sourceHandle, [], excludes, files, signal);

  if (signal.aborted) {
    return {
      status: 'cancelled',
      filesCopied: 0,
      filesSkipped: 0,
      bytesTransferred: 0,
      totalBytes: 0,
      avgSpeedBytesPerSec: 0,
    };
  }

  const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
  callbacks.onScanComplete(files.length, totalBytes);
  callbacks.onLog('info', `Found ${files.length} files (${(totalBytes / (1024 * 1024)).toFixed(2)} MB) after excludes.`);

  let bytesProcessed = 0;
  let bytesActuallyCopied = 0;
  let filesCopied = 0;
  let filesSkipped = 0;
  const startedAt = performance.now();
  let lastEmitAt = 0;
  let windowStart = startedAt;
  let windowBytes = 0;
  let smoothedSpeed = 0;

  const emitProgress = (currentFile: string, force = false) => {
    const now = performance.now();
    if (!force && now - lastEmitAt < 80) return;
    lastEmitAt = now;

    const dtSec = Math.max(0.05, (now - windowStart) / 1000);
    const instantSpeed = windowBytes / dtSec;
    if (dtSec >= 0.4) {
      smoothedSpeed = smoothedSpeed === 0 ? instantSpeed : smoothedSpeed * 0.65 + instantSpeed * 0.35;
      windowStart = now;
      windowBytes = 0;
    }

    const totalElapsedSec = Math.max(0.05, (now - startedAt) / 1000);
    const displaySpeed = smoothedSpeed > 0 ? smoothedSpeed : bytesActuallyCopied / totalElapsedSec;
    const remaining = Math.max(0, totalBytes - bytesProcessed);
    const etaSeconds = displaySpeed > 1 ? remaining / displaySpeed : null;
    const percent = totalBytes > 0 ? Math.min(100, (bytesProcessed / totalBytes) * 100) : 100;

    callbacks.onProgress({
      percent,
      bytesTransferred: bytesActuallyCopied,
      totalBytes,
      speedBytesPerSec: displaySpeed,
      etaSeconds,
      currentFile,
      filesCopied,
      filesSkipped,
    });
  };

  for (const item of files) {
    if (signal.aborted) {
      return {
        status: 'cancelled',
        filesCopied,
        filesSkipped,
        bytesTransferred: bytesActuallyCopied,
        totalBytes,
        avgSpeedBytesPerSec: bytesActuallyCopied / Math.max(0.1, (performance.now() - startedAt) / 1000),
      };
    }

    const dirSegments = item.segments.slice(0, -1);
    const fileName = item.segments[item.segments.length - 1];

    if (updateOnly) {
      const existingDir = await getOrCreateNestedDir(destHandle, dirSegments, false);
      if (existingDir) {
        try {
          const existingHandle = await existingDir.getFileHandle(fileName, { create: false });
          const existingFile = await existingHandle.getFile();
          if (existingFile.lastModified >= item.lastModified && existingFile.size === item.size) {
            filesSkipped += 1;
            bytesProcessed += item.size;
            emitProgress(item.relativePath);
            continue;
          }
        } catch {
          // File does not exist yet in destination
        }
      }
    }

    emitProgress(item.relativePath, true);

    if (dryRun) {
      filesCopied += 1;
      bytesProcessed += item.size;
      bytesActuallyCopied += item.size;
      windowBytes += item.size;
      callbacks.onLog('file', `[dry-run] ${item.relativePath}`);
      emitProgress(item.relativePath);
      continue;
    }

    const targetDir = await getOrCreateNestedDir(destHandle, dirSegments, true);
    if (!targetDir) {
      callbacks.onLog('error', `Could not create directory for ${item.relativePath}`);
      continue;
    }

    const destFileHandle = await targetDir.getFileHandle(fileName, { create: true });
    const writable = await destFileHandle.createWritable();
    const srcFile = await item.handle.getFile();

    const CHUNK_SIZE = 1024 * 1024; // 1 MB chunks for live speed/progress updates
    let offset = 0;
    while (offset < srcFile.size) {
      if (signal.aborted) {
        await writable.abort();
        return {
          status: 'cancelled',
          filesCopied,
          filesSkipped,
          bytesTransferred: bytesActuallyCopied,
          totalBytes,
          avgSpeedBytesPerSec: bytesActuallyCopied / Math.max(0.1, (performance.now() - startedAt) / 1000),
        };
      }
      const slice = srcFile.slice(offset, Math.min(offset + CHUNK_SIZE, srcFile.size));
      const buffer = await slice.arrayBuffer();
      await writable.write(buffer);
      offset += buffer.byteLength;
      bytesProcessed += buffer.byteLength;
      bytesActuallyCopied += buffer.byteLength;
      windowBytes += buffer.byteLength;
      emitProgress(item.relativePath);
    }

    await writable.close();
    filesCopied += 1;
    callbacks.onLog('file', item.relativePath);
    emitProgress(item.relativePath);
  }

  const totalSec = Math.max(0.05, (performance.now() - startedAt) / 1000);
  callbacks.onProgress({
    percent: 100,
    bytesTransferred: bytesActuallyCopied,
    totalBytes,
    speedBytesPerSec: 0,
    etaSeconds: 0,
    currentFile: '',
    filesCopied,
    filesSkipped,
  });

  return {
    status: 'completed',
    filesCopied,
    filesSkipped,
    bytesTransferred: bytesActuallyCopied,
    totalBytes,
    avgSpeedBytesPerSec: bytesActuallyCopied / totalSec,
  };
}
