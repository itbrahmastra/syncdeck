import type { SpeedSample } from '../types/sync';
import { formatSpeed } from '../lib/format';

interface SpeedSparklineProps {
  samples: SpeedSample[];
  isRunning: boolean;
}

export function SpeedSparkline({ samples, isRunning }: SpeedSparklineProps) {
  const width = 480;
  const height = 108;
  const padX = 4;
  const padTop = 10;
  const padBottom = 8;

  const recent = samples.slice(-48);
  const maxVal = Math.max(1024 * 1024, ...recent.map((s) => s.bytesPerSec));
  const peak = recent.reduce((acc, s) => Math.max(acc, s.bytesPerSec), 0);

  let linePath = '';
  let areaPath = '';

  if (recent.length > 1) {
    const innerW = width - padX * 2;
    const innerH = height - padTop - padBottom;
    const pts = recent.map((s, i) => {
      const x = padX + (i / (recent.length - 1)) * innerW;
      const y = padTop + innerH - Math.min(1, s.bytesPerSec / maxVal) * innerH;
      return [x, y] as const;
    });

    linePath = pts
      .map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`)
      .join(' ');
    const lastX = pts[pts.length - 1][0];
    const firstX = pts[0][0];
    const baseY = height - padBottom;
    areaPath = `${linePath} L ${lastX.toFixed(1)} ${baseY} L ${firstX.toFixed(1)} ${baseY} Z`;
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between text-xs text-slate-500 dark:text-slate-400">
        <span>Throughput</span>
        <span className="font-mono tabular-nums">Peak {formatSpeed(peak)}</span>
      </div>
      <div className="relative h-[108px] w-full overflow-hidden rounded-md border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/60">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-full w-full"
          preserveAspectRatio="none"
          role="img"
          aria-label="Real-time transfer speed chart"
        >
          <line
            x1="0"
            y1={height * 0.25}
            x2={width}
            y2={height * 0.25}
            className="stroke-slate-200 dark:stroke-slate-800"
            strokeWidth="1"
            strokeDasharray="3 4"
          />
          <line
            x1="0"
            y1={height * 0.55}
            x2={width}
            y2={height * 0.55}
            className="stroke-slate-200 dark:stroke-slate-800"
            strokeWidth="1"
            strokeDasharray="3 4"
          />
          <line
            x1="0"
            y1={height * 0.85}
            x2={width}
            y2={height * 0.85}
            className="stroke-slate-200 dark:stroke-slate-800"
            strokeWidth="1"
          />
          {recent.length > 1 ? (
            <>
              <path d={areaPath} className="fill-blue-600/12 dark:fill-blue-500/15" />
              <path
                d={linePath}
                fill="none"
                className="stroke-blue-600 dark:stroke-blue-400"
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </>
          ) : (
            <line
              x1={padX}
              y1={height - padBottom}
              x2={width - padX}
              y2={height - padBottom}
              className="stroke-slate-300 dark:stroke-slate-700"
              strokeWidth="1.5"
            />
          )}
        </svg>
        {recent.length <= 1 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400 dark:text-slate-500">
            {isRunning ? 'Measuring transfer speed...' : 'No throughput samples yet'}
          </div>
        )}
      </div>
    </div>
  );
}
