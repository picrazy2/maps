import { useEffect, useMemo, useRef, useState } from "react";
import type { Entity, Mode } from "@/lib/data";
import { compact, flag } from "@/lib/format";
import { countryColor } from "@/lib/palette";
import { Eyebrow, Icon, Segmented } from "@/components/ui";

interface Props {
  /** Names series appropriately: a code for airports, a name for cities. */
  mode: Mode;
  years: number[];
  /** Axis labels, when the columns are not years — the seats layer is monthly. */
  labels?: string[];
  rankedByYear: Entity[][];
  year: number;
  selected: string | null;
  onSelect: (id: string) => void;
  /** Desktop: open the chart full-screen with more series. */
  onExpand?: () => void;
  /** Series to follow. The panel shows 20; the modal shows more. */
  topRank?: number;
  /** Taller in the modal, where there is room. */
  height?: number;
}

const WINDOWS = [
  { id: "10", label: "10y" },
  { id: "20", label: "20y" },
  { id: "all", label: "All" },
] as const;

type Win = (typeof WINDOWS)[number]["id"];

// Rank view follows more series than the value view: twenty lines of rank are
// readable because they sit on a shared integer axis, where twenty lines of
// absolute passengers would be ten hairlines squashed under Atlanta.
const TOP_N = 10;
const TOP_N_RANK = 20;

const VIEWS = [
  { id: "rank", label: "Rank" },
  { id: "value", label: "Value" },
] as const;
type View = (typeof VIEWS)[number]["id"];
// No right margin: the series are named in a legend under the chart, not by
// labels trailing off their last point. Those labels needed 112px of the width
// — most of a phone — and still collided in the value view, where the top ten
// finish within a few million of each other.
const PAD = { t: 12, r: 18, b: 22, l: 30 };
// Value labels ("106M") are wider than rank labels ("10").
const PAD_L_VALUE = 48;

/**
 * Rank-over-time ("bump") chart: each line is one airport or city, and its
 * vertical position is its rank that year. Crossing lines are the point — they
 * show who overtook whom, which a value-over-time chart hides behind the fact
 * that everything rises together.
 */
export default function BumpChart({
  mode,
  years,
  labels,
  rankedByYear,
  year,
  selected,
  onSelect,
  onExpand,
  topRank,
  height: heightProp,
}: Props) {
  const axis = (i: number) => labels?.[i] ?? String(years[i]);
  const [win, setWin] = useState<Win>("20");
  const [view, setView] = useState<View>("rank");
  const [hover, setHover] = useState<string | null>(null);
  // Which column the pointer is over, for the tooltip.
  const [hoverCol, setHoverCol] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(360);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { cols, rows, lines, peak, topN } = useMemo(() => {
    const curIdx = years.indexOf(year);
    const span = win === "all" ? years.length : Number(win);
    // Window ends at the selected year so the chart explains "how we got here".
    const end = curIdx < 0 ? years.length - 1 : curIdx;
    const start = Math.max(0, end - span + 1);

    const idxs: number[] = [];
    for (let i = start; i <= end; i++) {
      if (rankedByYear[i]?.length) idxs.push(i);
    }
    if (idxs.length < 2)
      return { cols: [], rows: [] as string[], lines: [], peak: 1, topN: TOP_N };

    const lastIdx = idxs[idxs.length - 1];
    const topN = view === "rank" ? (topRank ?? TOP_N_RANK) : (topRank ? Math.min(topRank, 14) : TOP_N);
    const focus = rankedByYear[lastIdx].slice(0, topN);
    const ids = focus.map((e) => e.id);
    const meta = new Map(focus.map((e) => [e.id, e]));

    // Rank lookup per year, restricted to the ids we draw.
    const rankAt = idxs.map((i) => {
      const m = new Map<string, { rank: number; value: number }>();
      rankedByYear[i].forEach((e, r) => {
        if (meta.has(e.id)) m.set(e.id, { rank: r + 1, value: e.value });
      });
      return m;
    });

    const built = ids.map((id) => ({
      id,
      // By country, not by rank: a rank-derived colour changes whenever things
      // overtake, so it encodes nothing durable. By country, the American or
      // Chinese group reads as a group and the colour survives the slider.
      color: countryColor(meta.get(id)!.cc),
      entity: meta.get(id)!,
      // A line exists only while the airport is inside the top N. Plotting its
      // true rank when it is 400th would send the line far off the axis, which
      // is what turns a bump chart into spaghetti.
      points: idxs.map((yIdx, k) => {
        const hit = rankAt[k].get(id);
        if (!hit || (view === "rank" && hit.rank > topN)) return null;
        return { yearIdx: yIdx, rank: hit.rank, value: hit.value };
      }),
    }));

    const peak = Math.max(
      1,
      ...built.flatMap((b) => b.points.map((p) => (p ? p.value : 0))),
    );
    return { cols: idxs, rows: ids, lines: built, peak, topN };
  }, [years, rankedByYear, year, win, view, topRank]);

  const height = heightProp ?? 176;
  const padL = view === "rank" ? PAD.l : PAD_L_VALUE;
  const innerW = Math.max(80, w - padL - PAD.r);
  const innerH = height - PAD.t - PAD.b;
  const maxRank = topN;

  const x = (k: number) => padL + (cols.length < 2 ? 0 : (k / (cols.length - 1)) * innerW);
  // Rank counts downward from 1 at the top; value counts upward from zero.
  const y = (rank: number) => PAD.t + ((rank - 1) / Math.max(1, maxRank - 1)) * innerH;
  const yv = (v: number) => PAD.t + innerH - (v / peak) * innerH;
  const yFor = (p: { rank: number; value: number }) =>
    view === "rank" ? y(p.rank) : yv(p.value);

  const active = hover ?? selected;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-y-1 px-1 pb-2">
        {/* The dialog and the phone tab, which can't expand it, already say this. */}
        {onExpand ? <Eyebrow>Movement</Eyebrow> : <span />}
        <div className="flex min-w-0 items-center gap-1.5">
          <Segmented label="Chart view" options={VIEWS} value={view} onChange={setView} size="sm" />
          <Segmented label="Years shown" options={WINDOWS} value={win} onChange={setWin} size="sm" />
          {onExpand && (
            <button
              onClick={onExpand}
              aria-label="Expand"
              title="Open full size"
              className="shrink-0 rounded-md p-0.5 text-ink-secondary"
            >
              <Icon name="expand" size={17} />
            </button>
          )}
        </div>
      </div>

      <div ref={wrap} className="relative w-full rounded-lg bg-card pb-2 pt-1">
        {rows.length === 0 ? (
          <div className="py-6 text-center text-caption text-ink-secondary">
            Not enough years in range to chart movement.
          </div>
        ) : (
          <svg
            width="100%"
            height={height}
            style={{ display: "block" }}
            onMouseMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const frac = (e.clientX - r.left - padL) / Math.max(1, innerW);
              const k = Math.round(frac * Math.max(1, cols.length - 1));
              setHoverCol(k >= 0 && k < cols.length ? k : null);
            }}
            onMouseLeave={() => setHoverCol(null)}
          >
            {/* rank gridlines */}
            {(view === "rank"
              ? Array.from({ length: maxRank }, (_, i) => i + 1).filter(
                  (r) => r === 1 || r % 5 === 0 || r === maxRank,
                )
              : [0, 0.25, 0.5, 0.75, 1]
            ).map((t) => {
              const gy = view === "rank" ? y(t as number) : yv((t as number) * peak);
              const label = view === "rank" ? String(t) : compact((t as number) * peak);
              return (
                <g key={String(t)}>
                  <line
                    x1={padL}
                    x2={padL + innerW}
                    y1={gy}
                    y2={gy}
                    stroke="var(--separator)"
                    strokeWidth={1}
                  />
                  <text x={padL - 7} y={gy + 3} textAnchor="end" fontSize={10.5} fill="var(--ink-secondary)">
                    {label}
                  </text>
                </g>
              );
            })}

            {lines.map((ln) => {
              // Break the path wherever the airport left the top N, rather than
              // drawing a straight line across the years it was absent.
              const pts: { cx: number; cy: number; rank: number; value: number }[] = [];
              let path = "";
              let pen = false;
              ln.points.forEach((p, k) => {
                if (!p) {
                  pen = false;
                  return;
                }
                const cx = x(k);
                const cy = yFor(p);
                path += `${pen ? "L" : "M"}${cx},${cy} `;
                pen = true;
                pts.push({ cx, cy, rank: p.rank, value: p.value });
              });
              if (!pts.length) return null;
              const dim = active != null && active !== ln.id;
              return (
                <g
                  key={ln.id}
                  onMouseEnter={() => setHover(ln.id)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => onSelect(ln.id)}
                  style={{ cursor: "pointer" }}
                  opacity={dim ? 0.22 : 1}
                >
                  <path
                    d={path}
                    fill="none"
                    stroke={ln.color}
                    strokeWidth={active === ln.id ? 2.6 : 1.7}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  {/* fat invisible hit area */}
                  <path d={path} fill="none" stroke="transparent" strokeWidth={11} />
                  {pts.map((p, i) => (
                    <circle
                      key={i}
                      cx={p.cx}
                      cy={p.cy}
                      r={active === ln.id ? 2.6 : 1.8}
                      fill={ln.color}
                    />
                  ))}

                </g>
              );
            })}

            {/* year axis */}
            {cols.map((ci, k) =>
              k === 0 || k === cols.length - 1 || k === Math.floor((cols.length - 1) / 2) ? (
                <text
                  key={ci}
                  x={x(k)}
                  y={height - 4}
                  textAnchor={k === 0 ? "start" : k === cols.length - 1 ? "end" : "middle"}
                  fontSize={10.5}
                  fill="var(--ink-secondary)"
                >
                  {axis(ci)}
                </text>
              ) : null,
            )}
            {/* Column under the pointer, and a dot on each series there. */}
            {hoverCol != null && cols[hoverCol] != null && (
              <g pointerEvents="none">
                <line
                  x1={x(hoverCol)}
                  x2={x(hoverCol)}
                  y1={PAD.t}
                  y2={PAD.t + innerH}
                  stroke="var(--ink-secondary)"
                  strokeWidth={1}
                  strokeDasharray="2 2"
                />
              </g>
            )}
          </svg>
        )}

        {/* Readout for the hovered column, overlaid rather than inserted.
            Rendering it below the chart pushed the chart up as it appeared,
            which moved the graph out from under the pointer, which cleared the
            hover, which removed the readout — a visible flicker at every
            mouse move. Absolute positioning takes it out of the flow entirely. */}
        {hoverCol != null && (() => {
          const at = lines
            .map((ln) => ({ ln, p: ln.points[hoverCol] }))
            .filter((r) => r.p) as { ln: (typeof lines)[number]; p: { rank: number; value: number } }[];
          if (!at.length) return null;
          const shown = active ? at.filter((r) => r.ln.id === active) : at.slice(0, 5);
          // Flip to the other side when the pointer is past the middle, so the
          // card never sits under the cursor.
          const right = hoverCol > (cols.length - 1) / 2;
          return (
            <div
              className="popover pointer-events-none !px-2.5"
              style={{
                top: 26,
                [right ? "left" : "right"]: 8,
                minWidth: 150,
              }}
            >
              <div className="mb-0.5 text-tiny text-ink-secondary">{axis(cols[hoverCol])}</div>
              {shown
                .sort((a, b) => a.p.rank - b.p.rank)
                .map(({ ln, p }) => (
                  <div key={ln.id} className="flex items-center gap-1.5 text-caption">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ background: ln.color }}
                    />
                    <span className="min-w-0 flex-1 truncate text-ink">
                      {flag(ln.entity.cc)} {shortLabel(ln.entity, mode)}
                    </span>
                    <span className="tnum shrink-0 text-ink-secondary">#{p.rank}</span>
                    <span className="tnum shrink-0 text-ink">{compact(p.value)}</span>
                  </div>
                ))}
            </div>
          );
        })()}

        {/* Clickable legend. Replaces labels trailing off the end of each line:
            it fits far more series, never collides, and gives a target big
            enough to tap. */}
        {lines.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-x-1.5 gap-y-0.5 px-2">
            {lines.map((ln) => {
              const on = active === ln.id;
              return (
                <button
                  key={ln.id}
                  onClick={() => onSelect(ln.id)}
                  onMouseEnter={() => setHover(ln.id)}
                  onMouseLeave={() => setHover(null)}
                  title={ln.entity.name}
                  className={`flex items-center gap-1 rounded px-1 py-[1px] text-tiny transition-opacity ${
                    active && !on ? "opacity-40" : "opacity-100"
                  }`}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: ln.color }}
                  />
                  <span className={on ? "text-ink" : "text-ink-secondary"}>
                    {flag(ln.entity.cc)} {shortLabel(ln.entity, mode)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/** What to call a series in the legend: a code for airports, a name otherwise. */
function shortLabel(e: Entity, mode: Mode): string {
  if (mode === "airport") return e.id;
  const n = e.name;
  return n.length > 16 ? `${n.slice(0, 15)}…` : n;
}

