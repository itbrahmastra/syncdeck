import { useEffect, useState } from 'react';
import { ChevronRight, CornerLeftUp, Folder, Loader2, X } from 'lucide-react';
import type { BrowseResponse } from '../types/sync';

interface FolderBrowserModalProps {
  initialPath: string;
  title: string;
  onSelect: (selectedPath: string) => void;
  onClose: () => void;
}

export function FolderBrowserModal({
  initialPath,
  title,
  onSelect,
  onClose,
}: FolderBrowserModalProps) {
  const [currentPath, setCurrentPath] = useState(initialPath || '/');
  const [inputPath, setInputPath] = useState(initialPath || '/');
  const [data, setData] = useState<BrowseResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const loadDirectory = async (targetPath: string) => {
    setLoading(true);
    try {
      const url = `/api/fs/browse?path=${encodeURIComponent(targetPath)}`;
      const res = await fetch(url);
      const json = (await res.json()) as BrowseResponse;
      setData(json);
      if (json.currentPath) {
        setCurrentPath(json.currentPath);
        setInputPath(json.currentPath);
      }
    } catch {
      setData({
        currentPath: targetPath,
        parentPath: null,
        entries: [],
        error: 'Unable to reach host filesystem endpoint.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDirectory(initialPath || '/');
  }, [initialPath]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="folder-browser-title"
    >
      <div className="flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 id="folder-browser-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            aria-label="Close folder browser"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          className="flex items-center gap-2 border-b border-slate-200 px-5 py-3 dark:border-slate-800"
          onSubmit={(e) => {
            e.preventDefault();
            void loadDirectory(inputPath.trim() || '/');
          }}
        >
          <input
            type="text"
            value={inputPath}
            onChange={(e) => setInputPath(e.target.value)}
            placeholder="/Volumes/BackupDrive"
            className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            className="shrink-0 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Go
          </button>
        </form>

        <div className="sync-scroll min-h-[240px] flex-1 overflow-y-auto px-3 py-2">
          {loading ? (
            <div className="flex h-48 items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              Reading directory...
            </div>
          ) : data?.error ? (
            <div className="flex h-48 flex-col items-center justify-center gap-3 px-6 text-center">
              <p className="text-xs text-slate-600 dark:text-slate-400">{data.error}</p>
              <button
                type="button"
                onClick={() => void loadDirectory('/')}
                className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Open Root (/)
              </button>
            </div>
          ) : (
            <div className="flex flex-col">
              {data?.parentPath && (
                <button
                  type="button"
                  onClick={() => void loadDirectory(data.parentPath!)}
                  className="flex items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-900"
                >
                  <CornerLeftUp className="h-3.5 w-3.5 shrink-0" />
                  <span>Parent Directory</span>
                </button>
              )}
              {data?.entries.length === 0 ? (
                <div className="px-3 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                  No subdirectories found in this folder.
                </div>
              ) : (
                data?.entries.map((entry) => (
                  <button
                    key={entry.path}
                    type="button"
                    onClick={() => void loadDirectory(entry.path)}
                    className="group flex items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-xs text-slate-800 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-900"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Folder className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-blue-600 dark:text-slate-500 dark:group-hover:text-blue-400" />
                      <span className="truncate font-mono">{entry.name}</span>
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300 group-hover:text-slate-500 dark:text-slate-600" />
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/60">
          <span className="min-w-0 truncate font-mono text-xs text-slate-500 dark:text-slate-400" title={currentPath}>
            {currentPath}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onSelect(currentPath);
                onClose();
              }}
              className="whitespace-nowrap rounded-md bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-700"
            >
              Select Folder
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
