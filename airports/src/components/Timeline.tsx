import { useEffect, useRef } from "react";
import { Icon } from "./ui";

interface Props {
  years: number[];
  year: number;
  onYear: (y: number) => void;
  playing: boolean;
  onPlaying: (p: boolean) => void;
  /** Per-year count of reporting entities, drawn as a coverage sparkline. */
  coverage: number[];
  /** True when this year is materially under-reported (agencies still catching up). */
  partial?: boolean;
}

const STEP_MS = 700;

export default function Timeline({ years, year, onYear, playing, onPlaying, coverage, partial }: Props) {
  const min = years[0];
  const max = years[years.length - 1];
  const yearRef = useRef(year);
  yearRef.current = year;

  useEffect(() => {
    if (!playing) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const id = window.setInterval(
      () => {
        const next = yearRef.current + 1;
        onYear(next > max ? min : next);
      },
      reduce ? STEP_MS * 1.5 : STEP_MS,
    );
    return () => window.clearInterval(id);
  }, [playing, min, max, onYear]);

  const maxCov = Math.max(1, ...coverage);

  return (
    <div className="flex items-center gap-3">
      <button
        onClick={() => onPlaying(!playing)}
        title={playing ? "Pause" : "Play through the years"}
        aria-label={playing ? "Pause" : "Play through the years"}
        aria-pressed={playing}
        className="capsule !w-[38px] !h-[38px] !p-0"
      >
        <Icon name={playing ? "pause" : "play"} size={20} />
      </button>

      <div className="flex min-w-[58px] flex-col leading-none">
        <span className="tnum text-[24px] font-bold tracking-tight text-ink">{year}</span>
        {partial && (
          <span
            className="pt-[3px] text-tiny font-semibold text-warning"
            title="Some authorities have not published this year yet, so fewer airports report."
          >
            partial
          </span>
        )}
      </div>

      <div className="relative min-w-0 flex-1">
        {/* coverage sparkline stands on the scrub track */}
        <div className="flex h-[18px] items-end gap-[1px] px-[8px]">
          {coverage.map((c, i) => (
            <div
              key={i}
              className="flex-1 rounded-t-[2px]"
              style={{
                height: `${Math.max(6, (c / maxCov) * 100)}%`,
                background:
                  years[i] === year
                    ? "var(--accent)"
                    : years[i] < year
                      ? "color-mix(in srgb, var(--accent) 45%, transparent)"
                      : "color-mix(in srgb, var(--ink) 16%, transparent)",
              }}
              title={`${years[i]}: ${c} reporting`}
            />
          ))}
        </div>
        <input
          className="scrub -mt-[9px] w-full"
          type="range"
          min={min}
          max={max}
          step={1}
          value={year}
          aria-label="Year"
          onChange={(e) => {
            onPlaying(false);
            onYear(Number(e.target.value));
          }}
        />
        <div className="-mt-[3px] flex justify-between text-tiny text-ink-secondary">
          <span className="tnum">{min}</span>
          <span className="tnum">{max}</span>
        </div>
      </div>
    </div>
  );
}
