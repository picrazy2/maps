import { useMemo, useState } from "react";
import type { Data, Entity, Metric } from "@/lib/data";
import { METRICS, type Mode } from "@/lib/data";
import { compact, flag, full, metricUnit } from "@/lib/format";
import { Icon } from "@/components/ui";
import { OTHER_COLOR, seriesColor } from "@/lib/palette";
import { CloseButton, Delta, Eyebrow } from "@/components/ui";

interface Props {
  data: Data;
  entity: Entity;
  rank: number | null;
  metric: Metric;
  mode: Mode;
  year: number;
  onClose: () => void;
  /** False inside the phone sheet, which is already the scroll container. */
  scroll?: boolean;
  /**
   * Seats layer. When present the panel describes an OAG month rather than a
   * year of passenger traffic, and almost nothing carries over: not the unit,
   * not the period, not the history chart, not the sources.
   */
  seats?: {
    month: string;
    scope: string;
    value: number;
    prevYear?: number;
    yoy?: number;
    rank?: number;
    priorRank?: number;
    url: string;
    note: string;
  } | null;
}

export default function DetailPanel({
  data,
  entity,
  rank,
  metric,
  mode,
  year,
  onClose,
  scroll = true,
  seats = null,
}: Props) {
  const years = data.d.years;
  const airport = mode === "airport" ? data.byId.get(entity.id) : null;

  const seriesFor = (m: Metric) =>
    mode === "country"
      ? data.countrySeries(m, entity.cc)
      : mode === "city"
        ? data.citySeries(m, entity.id)
        : data.series(m, entity.id);

  const series = useMemo(() => seriesFor(metric), [data, metric, mode, entity.id]);

  const i = years.indexOf(year);
  const cur = series[i] ?? null;
  const prev = i > 0 ? series[i - 1] : null;
  const change = cur != null && prev != null && prev > 0 ? cur / prev - 1 : null;

  // Other metrics for the same entity/year, so the panel shows cargo and
  // movements without making the user switch the whole map over.
  const others = METRICS.filter((m) => m.id !== metric).map((m) => {
    return { ...m, value: seriesFor(m.id)[i] ?? null };
  });

  // Which source actually won this number. In aggregate modes the members can
  // disagree, so it is only shown when they all came from the same place.
  const source = useMemo(() => {
    if (mode === "airport") return data.sourceFor(metric, entity.id, year);
    const seen = new Map<string, string | null>();
    for (const m of entity.members ?? []) {
      const s2 = data.sourceFor(metric, m.id, year);
      if (s2) seen.set(s2.name, s2.url);
    }
    if (seen.size === 1) {
      const [name, url] = [...seen.entries()][0];
      return { name, url };
    }
    if (seen.size > 1) return { name: `${seen.size} sources`, url: null };
    return null;
  }, [data, metric, mode, entity, year]);

  // Country panels lead with how complete the data is: a national total is only
  // as good as the share of that country's airports behind it.
  const countryCoverage = useMemo(
    () => (mode === "country" ? data.countryCoverage(entity.cc, year) : null),
    [data, mode, entity.cc, year],
  );

  const pointFlags = useMemo(
    () => (mode === "airport" ? data.flagsFor(metric, entity.id, year) : { carried: false, fiscal: false }),
    [data, metric, mode, entity.id, year],
  );

  const peak = useMemo(() => {
    let best: { year: number; value: number } | null = null;
    series.forEach((v, k) => {
      if (v != null && (!best || v > best.value)) best = { year: years[k], value: v };
    });
    return best as { year: number; value: number } | null;
  }, [series, years]);

  return (
    <div className={scroll ? "flex min-h-0 flex-col" : "flex flex-col"}>
      {/* The phone sheet puts the name and close button in its own head, so this
          would be a second copy of them there. */}
      {scroll && (
      <div className="flex items-start gap-2 px-4">
        <span className="mt-[4px] text-[17px] leading-none">{flag(entity.cc)}</span>
        <div className="min-w-0 flex-1">
          <div className="text-title [overflow-wrap:anywhere]">{entity.name}</div>
          <div className="truncate text-caption text-ink-secondary">
            {entity.sub}
            {airport?.iata ? (
              <span className="ml-1.5 tnum text-tiny text-ink-secondary">
                {airport.iata}
                {airport.icao ? ` · ${airport.icao}` : ""}
              </span>
            ) : null}
          </div>
        </div>
        <CloseButton onClick={onClose} />
      </div>
      )}

      <div className={`flex items-end gap-2 pt-2 ${scroll ? "px-4" : ""}`}>
        <span className="tnum text-[30px] font-bold leading-none text-ink">
          {compact(seats ? seats.value : cur)}
        </span>
        <span className="pb-[3px] text-caption text-ink-secondary">
          {seats ? "seats" : metricUnit(metric)}
        </span>
        <span className="pb-[4px]">
          <Delta v={seats ? (seats.yoy ?? null) : change} />
        </span>
        {(seats?.rank ?? rank) != null && (
          <span className="tnum ml-auto whitespace-nowrap pb-[4px] text-caption text-ink-secondary">
            #{seats?.rank ?? rank} · {seats ? seats.month : year}
          </span>
        )}
      </div>

      {seats ? (
        <SeatsBody seats={seats} scroll={scroll} />
      ) : (
      <div className={scroll ? "shrink-0 px-4" : ""}>
      {mode !== "airport" && entity.members && entity.members.length > 1 ? (
        <StackedHistory
          data={data}
          metric={metric}
          members={entity.members}
          total={series}
          memberCount={entity.memberCount ?? entity.members.length}
          years={years}
          year={year}
        />
      ) : (
        <History series={series} years={years} year={year} />
      )}
      </div>
      )}

      <div className={scroll ? "min-h-0 flex-1 overflow-y-auto px-4 pb-4" : ""}>
        {seats ? null : (
        <>
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-2.5 rounded-lg bg-card p-3">
          {others.map((o) => (
            <Stat key={o.id} label={o.label} value={o.value == null ? "—" : compact(o.value)} />
          ))}
          {peak && <Stat label="Peak" value={`${compact(peak.value)} · ${peak.year}`} />}
          {airport && <Stat label="Runways" value={airport.runways ? String(airport.runways) : "—"} />}
          {airport?.longestFt ? (
            <Stat label="Longest runway" value={`${full(airport.longestFt)} ft`} />
          ) : null}
          {cur != null && <Stat label="Exact" value={full(cur)} />}
          {countryCoverage != null && (
            <>
              {/* Deliberately not "traffic captured". No agency publishes a
                  national total to divide by, so the denominator is an estimate:
                  what reported, plus each silent airport's last known value
                  carried forward at the country's measured growth. An airport
                  that has *never* reported cannot be estimated and so is
                  invisible here — that is what the count beside it is for. */}
              <Stat
                label="Known traffic"
                value={`${Math.round(countryCoverage.traffic * 100)}%`}
                title="Share of this country's estimated current traffic that actually reported this year. The estimate carries each silent airport's last known value forward at the country's measured growth. Airports that have never reported cannot be counted here."
              />
              {/* Both halves of the breadth ratio: the percentage says how
                  complete the map is, the counts say how large the country is
                  to begin with. "29%" alone reads the same for a country with
                  10 airports and one with 252. */}
              <Stat
                label="Reporting"
                value={
                  countryCoverage.expected
                    ? `${countryCoverage.reporting} of ${countryCoverage.expected}`
                    : `${Math.round(countryCoverage.breadth * 100)}%`
                }
              />
            </>
          )}
        </div>

        {countryCoverage != null && (() => {
          // The two measures fail for different reasons and the distinction is
          // the useful part: a country can capture all of its traffic across a
          // fraction of its airports (a statistical agency withholding small
          // ones), which is a very different caveat from missing traffic.
          const ok = countryCoverage.traffic >= 0.8 && countryCoverage.breadth >= 0.6;
          const thinTail = countryCoverage.traffic >= 0.8 && countryCoverage.breadth < 0.6;
          // Use the audited per-year count, not the member list: `members` is
          // every airport the country ever reported, so it read "84 airports
          // reporting in 2025" beside a stat saying 71 did.
          const n = countryCoverage.reporting || entity.memberCount || entity.members?.length || 0;
          const of = countryCoverage.expected ? ` of ${countryCoverage.expected}` : "";
          return (
            <div
              className={`notice mt-2 ${ok ? "good" : "warn"}`}
            >
              {ok
                ? `Complete enough to total: ${n}${of} airports reporting in ${year}.`
                : thinTail
                  ? `${n}${of} airports reporting in ${year} carry ~${Math.round(
                      countryCoverage.traffic * 100,
                    )}% of the traffic ever recorded here, so the total is sound to compare year on year — but most of this country's smaller airports are never published.`
                  : `Partial for ${year} — ${n}${of} airports reporting, covering only ~${Math.round(
                      countryCoverage.traffic * 100,
                    )}% of the traffic recorded here in a normal year, so this total understates.`}
            </div>
          );
        })()}

        {(pointFlags.carried || pointFlags.fiscal) && (
          <div className="flex flex-wrap gap-1.5 pt-2">
            {pointFlags.carried && (
              <span
                className="notice warn !rounded-full !py-[2px] !text-[12px] font-medium"
                title="This year has not been published yet; the last reported value is shown."
              >
                carried forward
              </span>
            )}
            {pointFlags.fiscal && (
              <span
                className="rounded-full bg-field px-2.5 py-[2px] text-[12px] font-medium text-ink-secondary"
                title="Reported on a fiscal year, plotted at its starting calendar year."
              >
                fiscal year
              </span>
            )}
          </div>
        )}

        {source && (
          <div className="flex items-baseline gap-1.5 pt-2 text-caption">
            <span className="shrink-0 text-ink-secondary">Source</span>
            {source.url ? (
              <a
                href={source.url}
                target="_blank"
                rel="noreferrer"
                className="min-w-0 flex-1 truncate text-accent-ink hover:underline"
                title={source.name}
              >
                {source.name}
                <Icon name="external" size={13} className="ml-1 align-[-2px]" />
              </a>
            ) : (
              <span className="min-w-0 flex-1 truncate text-ink-secondary" title={source.name}>
                {source.name}
              </span>
            )}
          </div>
        )}

        {mode !== "airport" && entity.members && entity.members.length > 0 && (
          <div className="pt-2.5">
            <Eyebrow>
              {/* Two different counts were sitting a few rows apart and
                  disagreeing: this list is every airport contributing to the
                  total, while "Reporting" above counts only those that actually
                  published. For Canada that is 84 against 71 — the difference is
                  thirteen carried-forward estimates. Say which this is. */}
              {entity.memberCount && entity.memberCount > entity.members.length
                ? `${entity.members.length} of ${entity.memberCount} airports in this total`
                : `${entity.members.length} airports in this total`}
            </Eyebrow>
            <div className="pt-1">
              {entity.members.map((m) => {
                const a = data.byId.get(m.id);
                const carried = data.flagsFor(metric, m.id, year).carried;
                return (
                  <div key={m.id} className="flex items-baseline justify-between py-[3px]">
                    <span className="truncate text-caption text-ink-secondary">
                      <span className="tnum text-tiny text-ink">{a?.iata ?? m.id}</span>{" "}
                      {a?.name ?? ""}
                    </span>
                    <span className="tnum shrink-0 pl-2 text-caption text-ink">
                      {compact(m.value)}
                      {carried && (
                        <span
                          className="ml-1 text-tiny"
                          style={{ color: "var(--warning)" }}
                          title="Not published for this year; the last reported value is shown."
                        >
                          est
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {airport?.wiki && (
          <a
            href={`https://en.wikipedia.org/wiki/${encodeURIComponent(airport.wiki.replace(/ /g, "_"))}`}
            target="_blank"
            rel="noreferrer"
            className="mt-2 inline-block text-caption text-accent-ink hover:underline"
          >
            Wikipedia
            <Icon name="external" size={13} className="ml-1 align-[-2px]" />
          </a>
        )}
        </>
        )}
      </div>
    </div>
  );
}

/** Everything the seats layer has to say about one airport. */
function SeatsBody({
  seats,
  scroll,
}: {
  scroll: boolean;
  seats: NonNullable<Props["seats"]>;
}) {
  const moved =
    seats.rank != null && seats.priorRank != null ? seats.priorRank - seats.rank : null;
  return (
    <div className={scroll ? "min-h-0 overflow-y-auto px-4 pb-4" : ""}>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-2.5 rounded-lg bg-card p-3">
        <Stat label="Month" value={seats.month} />
        <Stat label="Covers" value={seats.scope} />
        {seats.prevYear != null && (
          <Stat label="Year earlier" value={compact(seats.prevYear)} />
        )}
        {moved != null && (
          <Stat
            label="Rank change"
            value={moved === 0 ? "—" : `${moved > 0 ? "+" : "−"}${Math.abs(moved)}`}
          />
        )}
      </div>

      {seats.scope !== "total" && (
        <div
          className="notice warn mt-2"
        >
          This figure covers {seats.scope} traffic only — OAG's page for this market
          ranks {seats.scope} capacity, so it is not comparable with the totals
          shown elsewhere.
        </div>
      )}

      <div className="mt-2 text-caption text-ink-secondary">{seats.note}</div>

      <a
        href={seats.url}
        target="_blank"
        rel="noreferrer"
        className="mt-2 inline-block text-caption text-accent-ink hover:underline"
      >
        OAG source
        <Icon name="external" size={13} className="ml-1 align-[-2px]" />
      </a>
    </div>
  );
}

function Stat({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <div className="flex-[1_1_84px]" title={title}>
      <div className="text-[12px] text-ink-secondary">{label}</div>
      <div className="tnum whitespace-nowrap text-label font-semibold">{value}</div>
    </div>
  );
}

/** Area chart of the full history; click to jump the whole app to that year. */
function History({
  series,
  years,
  year,
}: {
  series: (number | null)[];
  years: number[];
  year: number;
}) {
  // Pointing at a year reads that year's value here, in this card. It used to
  // call onYear, which moved the whole application — map, ranking, timeline —
  // to whatever the finger happened to land on while scrolling a phone.
  const [hover, setHover] = useState<number | null>(null);

  const W = 100;
  const H = 30;
  const pts = series
    .map((v, i) => (v == null ? null : { i, v }))
    .filter(Boolean) as { i: number; v: number }[];
  if (pts.length < 2) {
    return <div className="mt-2 rounded-lg bg-card p-3 text-caption text-ink-secondary">Not enough history to chart.</div>;
  }
  const max = Math.max(...pts.map((p) => p.v));
  const x = (i: number) => (i / (years.length - 1)) * W;
  const y = (v: number) => H - (v / max) * (H - 2);
  const line = pts.map((p, k) => `${k ? "L" : "M"}${x(p.i)},${y(p.v)}`).join(" ");
  const area = `${line} L${x(pts[pts.length - 1].i)},${H} L${x(pts[0].i)},${H} Z`;
  const ci = years.indexOf(year);
  const hi = hover != null ? hover : null;
  const hv = hi != null ? series[hi] : null;

  const pick = (clientX: number, el: SVGSVGElement) => {
    const r = el.getBoundingClientRect();
    const frac = (clientX - r.left) / r.width;
    const i = Math.round(frac * (years.length - 1));
    setHover(Math.max(0, Math.min(years.length - 1, i)));
  };

  return (
    <div className="mt-2 rounded-lg bg-card p-3">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-[64px] w-full cursor-crosshair touch-none"
        onPointerDown={(e) => pick(e.clientX, e.currentTarget)}
        onPointerMove={(e) => e.buttons && pick(e.clientX, e.currentTarget)}
        onMouseMove={(e) => pick(e.clientX, e.currentTarget)}
        onMouseLeave={() => setHover(null)}
        onPointerUp={() => setHover(null)}
        onPointerCancel={() => setHover(null)}
      >
        <defs>
          <linearGradient id="hg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.42" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#hg)" />
        <path d={line} fill="none" stroke="var(--accent)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
        {ci >= 0 && (
          <line
            x1={x(ci)}
            x2={x(ci)}
            y1={0}
            y2={H}
            stroke="var(--mark)"
            strokeWidth="1.2"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {hi != null && (
          <line
            x1={x(hi)}
            x2={x(hi)}
            y1={0}
            y2={H}
            stroke="var(--ink-secondary)"
            strokeWidth="1.2"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      <div className="flex justify-between text-tiny text-ink-secondary">
        <span className="tnum">{years[pts[0].i]}</span>
        {hi != null && hv != null ? (
          <span className="tnum text-ink">
            {years[hi]} · {compact(hv)}
          </span>
        ) : null}
        <span className="tnum">{years[pts[pts.length - 1].i]}</span>
      </div>
    </div>
  );
}

const STACK_TOP = 8;

/**
 * A city or country's history, stacked by the airports that make it up.
 *
 * A single line for a metro says how big it got; it does not say that Newark
 * grew while LaGuardia did not, or that a country's second airport opened in
 * 2018 and took a third of the traffic. The stack shows composition changing
 * over time, which is the thing an aggregate is otherwise hiding.
 *
 * Eight members get their own band and the rest become one grey "Other" — the
 * same cut the ranking bars use, and for the same reason: the United States has
 * 1,700 members and colouring each produced sub-pixel stripes.
 */
function StackedHistory({
  data,
  metric,
  members,
  total,
  memberCount,
  years,
  year,
}: {
  data: Data;
  metric: Metric;
  members: { id: string; name: string; value: number }[];
  /** The aggregate's own series, which the bands must add up to. */
  total: (number | null)[];
  memberCount: number;
  years: number[];
  year: number;
}) {
  const [hover, setHover] = useState<number | null>(null);

  const bands = useMemo(() => {
    const head = members.slice(0, STACK_TOP);
    const tail = members.slice(STACK_TOP);
    const out = head.map((m, i) => ({
      id: m.id,
      label: m.name,
      color: seriesColor(i),
      series: data.series(metric, m.id),
    }));
    // The tail is the *residual against the aggregate's own total*, not the sum
    // of the members listed. The panel only carries the forty largest, so for
    // China summing them left 225 airports out and the chart understated the
    // country by a third. A residual is exact by construction: the bands always
    // add up to the total the panel prints above them.
    void tail;
    const named = years.map((_y, k) => out.reduce((sum, b) => sum + (b.series[k] ?? 0), 0));
    const rest = years.map((_y, k) => Math.max(0, (total[k] ?? 0) - named[k]));
    if (rest.some((v) => v > 0)) {
      out.push({
        id: "__other",
        // A grey of its own rather than a surface token, which vanished into
        // the card: for a country like China the tail *is* most of the chart.
        label: `Other · ${Math.max(0, memberCount - head.length)}`,
        color: OTHER_COLOR,
        series: rest.map((v) => (v > 0 ? v : null)),
      });
    }
    return out;
  }, [data, metric, members, total, memberCount, years]);

  const totals = years.map((_y, k) =>
    bands.reduce((s, b) => s + (b.series[k] ?? 0), 0),
  );
  const max = Math.max(1, ...totals);
  const firstIdx = totals.findIndex((v) => v > 0);
  if (firstIdx < 0) {
    return <div className="mt-2 rounded-lg bg-card p-3 text-caption text-ink-secondary">No history to chart.</div>;
  }

  const W = 100;
  const H = 34;
  const x = (k: number) => ((k - firstIdx) / Math.max(1, years.length - 1 - firstIdx)) * W;
  const y = (v: number) => H - (v / max) * (H - 1);

  // Cumulative upper edges, so each band is drawn on top of the one below.
  let below = years.map(() => 0);
  const areas = bands.map((b) => {
    const top = years.map((_y, k) => below[k] + (b.series[k] ?? 0));
    const path =
      top
        .map((v, k) => (k < firstIdx ? null : `${k === firstIdx ? "M" : "L"}${x(k)},${y(v)}`))
        .filter(Boolean)
        .join(" ") +
      " " +
      below
        .map((v, k) => (k < firstIdx ? null : { k, v }))
        .filter(Boolean)
        .reverse()
        .map((p) => `L${x((p as { k: number }).k)},${y((p as { v: number }).v)}`)
        .join(" ") +
      " Z";
    below = top;
    return { ...b, path };
  });

  const hk = hover;
  return (
    <div className="mt-2 rounded-lg bg-card p-3">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-[72px] w-full cursor-crosshair touch-none"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const frac = (e.clientX - r.left) / r.width;
          setHover(
            Math.max(
              firstIdx,
              Math.min(years.length - 1, firstIdx + Math.round(frac * (years.length - 1 - firstIdx))),
            ),
          );
        }}
        onMouseLeave={() => setHover(null)}
      >
        {areas.map((a) => (
          <path key={a.id} d={a.path} fill={a.color} />
        ))}
        {hk != null && (
          <line
            x1={x(hk)}
            x2={x(hk)}
            y1={0}
            y2={H}
            stroke="var(--ink)"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      <div className="flex justify-between text-tiny text-ink-secondary">
        <span className="tnum">{years[firstIdx]}</span>
        {hk != null ? (
          <span className="tnum text-ink">
            {years[hk]} · {compact(totals[hk])}
          </span>
        ) : (
          <span className="tnum">{year}</span>
        )}
        <span className="tnum">{years[years.length - 1]}</span>
      </div>

      <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
        {areas.map((a) => (
          <span key={a.id} className="flex items-center gap-1 text-tiny text-ink">
            <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: a.color }} />
            {a.label.length > 14 ? `${a.label.slice(0, 13)}…` : a.label}
            {hk != null && a.series[hk] ? (
              <span className="tnum text-ink-secondary">{compact(a.series[hk]!)}</span>
            ) : null}
          </span>
        ))}
      </div>
    </div>
  );
}
