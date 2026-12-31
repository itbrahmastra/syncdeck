import { Clock, Trash2 } from 'lucide-react';
import type { SyncRunRecord } from '../types/sync';
import { formatBytes, formatDateTime, formatDuration, formatSpeed } from '../lib/format';

interface HistoryViewProps {
  records: SyncRunRecord[];
  onClearHistory: () => void;
}

export function HistoryView({ records, onClearHistory }: HistoryViewProps) {
  const totals = records.reduce(
    (acc, r) => {
      acc.files += r.filesCopied;
      acc.bytes += r.bytesTransferred;
      return acc;
    },
    { files: 0, bytes: 0 },
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Run History</h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {records.length} recorded run{records.length === 1 ? '' : 's'}
            {' · '}
            {totals.files} files
            {' · '}
            {formatBytes(totals.bytes)} transferred
          </p>
        </div>
        <button
          type="button"
          disabled={records.length === 0}
          onClick={onClearHistory}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Clear History
        </button>
      </div>

      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        {records.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center">
            <Clock className="h-6 w-6 text-slate-400" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No sync runs recorded yet</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Completed local rsync and browser folder sync runs are saved automatically in this browser.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                  <th className="px-5 py-2.5 font-medium">Started</th>
                  <th className="px-3 py-2.5 font-medium">Mode</th>
                  <th className="px-3 py-2.5 font-medium">Pairs</th>
                  <th className="px-3 py-2.5 text-right font-medium">Files</th>
                  <th className="px-3 py-2.5 text-right font-medium">Data</th>
                  <th className="px-3 py-2.5 text-right font-medium">Avg speed</th>
                  <th className="px-3 py-2.5 text-right font-medium">Duration</th>
                  <th className="px-5 py-2.5 text-right font-medium">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {records.map((rec) => (
                  <tr
                    key={rec.id}
                    className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-900/40"
                  >
                    <td className="px-5 py-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatDateTime(rec.startedAt)}
                    </td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-400">
                      {rec.mode === 'browser-direct' ? 'Browser Sync' : 'Local rsync'}
                      {rec.dryRun && ' · dry run'}
                    </td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-400">
                      {rec.jobsCompleted}/{rec.jobsTotal}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {rec.filesCopied}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatBytes(rec.bytesTransferred)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {rec.avgSpeedBytesPerSec > 0 ? formatSpeed(rec.avgSpeedBytesPerSec) : '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {formatDuration(rec.durationSeconds)}
                    </td>
                    <td
                      className={`px-5 py-3 text-right font-medium ${
                        rec.status === 'completed'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : rec.status === 'error'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {rec.status === 'completed'
                        ? 'Completed'
                        : rec.status === 'error'
                          ? 'Failed'
                          : 'Stopped'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
