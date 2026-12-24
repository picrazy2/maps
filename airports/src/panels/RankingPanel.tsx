import { useEffect, useMemo, useRef, useState } from "react";
import type { Data, Entity, Filter, Metric, Mode } from "@/lib/data";
import { compact, flag } from "@/lib/format";
import { Delta, Eyebrow, Icon, RankDelta } from "@/components/ui";
import { OTHER_COLOR, seriesColor } from "@/lib/palette";

interface Props {
  data: Data;
  entities: Entity[];
  prev: Entity[];
  metric: Metric;
  mode: Mode;
  year: number;
  selected: string | null;
  onSelect: (id: string) => void;
  filter: Filter;
  onFilter: (f: Filter) => void;
  /** What period the rows describe — a year, or OAG's published month. */
  periodLabel?: string;
  /** Desktop only: open the full list in a modal instead of growing the panel. */
  onExpand?: () => void;
  /**
   * Whether a previous period exists to compare against. The seats layer
   * publishes one month, so every row would otherwise be badged "new", which
   * says something false about 56 long-established airports.
   */
  showDeltas?: boolean;
  /**
   * Whether this panel owns its own scrolling.
   *
   * On a phone it must not. The sheet body is already a scroll container, and a
   * nested `flex-1 overflow-y-auto` inside one collapses to nothing — the list
   * rendered but "See more" sat below the fold with nothing able to scroll to
   * it.
   */
  scroll?: boolean;
}

// Fixed steps while the list is short, then doubling. The list used to stop at
// 100 because the steps ran out and the button vanished, stranding the other
// 2,800 airports behind no affordance at all.
const STEPS = [100, 250, 500];

function nextLimit(limit: number, total: number): number | null {
  if (limit >= total) return null;
  const step = STEPS.find((s) => s > limit);
  return Math.min(step ?? limit * 2, total);
}

export default function RankingPanel({
  data,
  entities,
  prev,
  metric,
  mode,
  year,
  selected,
  onSelect,
  filter,
  onFilter,
  scroll = true,
  periodLabel,
  onExpand,
  showDeltas = true,
}: Props) {
  // 100 by default. Ten was a teaser; the list is the point of the panel, and
  // the rows are cheap.
  const [limit, setLimit] = useState(100);

  // Changing what is being ranked should not leave the list expanded to a depth
  // chosen for a different set.
  useEffect(() => setLimit(100), [mode, metric, filter]);

  // Previous-year rank and value, for the movement and % change columns.
  const prevIndex = useMemo(() => {
    const m = new Map<string, { rank: number; value: number }>();
    prev.forEach((e, i) => m.set(e.id, { rank: i + 1, value: e.value }));
    return m;
  }, [prev]);

  const shown = entities.slice(0, limit);
  const max = entities.length ? entities[0].value : 1;
  const nextStep = nextLimit(limit, entities.length);

  const noun = mode === "country" ? "countries" : mode === "city" ? "cities" : "airports";

  // The header renders even when nothing matches: it carries the scope control,
  // and hiding it would leave a filtered-to-empty list with no way back.
  const header = (
    <div className="flex items-center justify-between px-1 pb-1.5">
      {/* On a phone the sheet head already says this. */}
      {scroll ? (
        <Eyebrow>
          Top {noun} · {periodLabel ?? year}
        </Eyebrow>
      ) : (
        <span />
      )}
      <div className="flex items-center gap-1.5">
        {mode !== "country" && (
          <ScopePicker data={data} mode={mode} filter={filter} onFilter={onFilter} />
        )}
        <span className="tnum text-tiny text-ink-secondary">{entities.length} ranked</span>
        {onExpand && (
          <button
            onClick={onExpand}
            aria-label="Expand"
            title={`Open all ${entities.length.toLocaleString()} full size`}
            className="shrink-0 rounded-md p-0.5 text-ink-secondary"
          >
            <Icon name="expand" size={17} />
          </button>
        )}
      </div>
    </div>
  );

  if (!entities.length) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {header}
        <div className="rounded-lg bg-card p-3 text-caption text-ink-secondary">
          No {noun} reported {metricLabel(metric)} in {year}.
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {header}

      <div className={`rounded-lg bg-card ${scroll ? "min-h-0 flex-1 overflow-y-auto" : ""}`}>
        {shown.map((e, i) => {
          const p = prevIndex.get(e.id);
          const rankChange = p ? p.rank - (i + 1) : null;
          const pctChange = p && p.value > 0 ? e.value / p.value - 1 : null;
          const isSel = e.id === selected;
          return (
            <button
              key={e.id}
              onClick={() => onSelect(e.id)}
              aria-pressed={isSel}
              className="rank-row"
            >
              <span className="tnum min-w-[20px] shrink-0 text-right text-caption text-ink-secondary">{i + 1}</span>
              <span className="w-7 shrink-0 text-center">
                {showDeltas ? <RankDelta change={rankChange} /> : null}
              </span>
              <span className="shrink-0 text-[13px] leading-none">{flag(e.cc)}</span>

              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-label text-ink">{e.name}</span>
                  <span className="tnum shrink-0 text-[13px] font-semibold text-ink">
                    {compact(e.value)}
                  </span>
                </span>

                {/* Value bar. In city and country mode it is stacked by member
                    airport, but only the ten largest get their own colour: the
                    United States has 1,700 members, and colouring every one
                    turned the bar into a rainbow of sub-pixel slivers that
                    carried no information and no readable tooltip. The tail is
                    one grey "Other" segment, which is what it actually is. */}
                <span className="bar">
                  {mode !== "airport" && e.members && e.members.length > 1 ? (
                    stackSegments(e.members).map((m, mi) => (
                      <span
                        key={m.id}
                        title={`${m.name} · ${compact(m.value)}`}
                        style={{
                          width: `${(m.value / max) * 100}%`,
                          background: m.other ? OTHER_COLOR : seriesColor(mi),
                        }}
                      />
                    ))
                  ) : (
                    <span
                      style={{
                        width: `${(e.value / max) * 100}%`,
                        background: isSel ? "var(--mark)" : "var(--accent)",
                      }}
                    />
                  )}
                </span>
              </span>

              <span className="w-[56px] shrink-0 text-right">
                {showDeltas ? <Delta v={pctChange} /> : null}
              </span>
            </button>
          );
        })}

        {nextStep && (
          <div className="flex gap-1 p-1.5">
            <button
              onClick={() => setLimit(nextStep)}
              className="flex-1 rounded-md py-1.5 text-caption text-ink-secondary transition-colors hover:bg-hover "
            >
              See more · top {nextStep}
            </button>
            <button
              onClick={() => (onExpand ? onExpand() : setLimit(entities.length))}
              className="rounded-md px-2 py-1.5 text-caption text-ink-secondary transition-colors hover:bg-hover "
              title={`Show all ${entities.length.toLocaleString()}`}
            >
              All {entities.length.toLocaleString()}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const STACK_TOP = 10;

/** The ten largest members, plus everything else rolled into one segment. */
function stackSegments(
  members: { id: string; name: string; value: number }[],
): { id: string; name: string; value: number; other?: boolean }[] {
  if (members.length <= STACK_TOP + 1) return members;
  const head = members.slice(0, STACK_TOP);
  const rest = members.slice(STACK_TOP);
  const sum = rest.reduce((s, m) => s + m.value, 0);
  return [
    ...head,
    { id: "__other", name: `Other · ${rest.length} airports`, value: sum, other: true },
  ];
}

function metricLabel(m: Metric): string {
  return m === "cargo" ? "cargo" : m === "movements" ? "movements" : "passengers";
}


/**
 * Scope the ranking to one country, or (ranking airports) to one city.
 *
 * The map chrome already has a country picker, but it is a global control and
 * not where you are looking when you want to read "the top airports in Japan"
 * off the list in front of you. This writes into the same Filter, so the map
 * and the list never disagree about what is in scope.
 */
function ScopePicker({
  data,
  mode,
  filter,
  onFilter,
}: {
  data: Data;
  mode: Mode;
  filter: Filter;
  onFilter: (f: Filter) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const countries = useMemo(() => {
    const m = new Map<string, { id: string; label: string; kind: "country"; n: number }>();
    for (const a of data.d.airports) {
      const e = m.get(a.cc) ?? { id: a.cc, label: a.country, kind: "country" as const, n: 0 };
      e.n++;
      m.set(a.cc, e);
    }
    return [...m.values()].sort((x, y) => y.n - x.n);
  }, [data]);

  // Cities are only a meaningful scope when the rows are airports; scoping a
  // city ranking to one city would leave a list of one.
  const cities = useMemo(() => {
    if (mode !== "airport") return [];
    return data.d.cities
      .map((c) => ({ id: c.id, label: c.name, kind: "city" as const, n: c.members.length }))
      .sort((x, y) => y.n - x.n);
  }, [data, mode]);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    const pool = [...countries, ...cities];
    const hits = s ? pool.filter((o) => o.label.toLowerCase().includes(s)) : pool;
    return hits.slice(0, 60);
  }, [q, countries, cities]);

  const activeCountry = filter.countries[0];
  const activeCity = filter.cities?.[0];
  const label = activeCity
    ? (data.cityById.get(activeCity)?.name ?? "City")
    : activeCountry
      ? (countries.find((c) => c.id === activeCountry)?.label ?? activeCountry)
      : null;

  const choose = (o: { id: string; kind: "country" | "city" }) => {
    onFilter(
      o.kind === "country"
        ? { ...filter, countries: [o.id], cities: [] }
        : { ...filter, cities: [o.id], countries: [] },
    );
    setOpen(false);
    setQ("");
  };

  return (
    <div ref={box} className="relative">
      <div className="flex items-center gap-1">
        <button
          onClick={() => setOpen((v) => !v)}
          className="capsule small"
          aria-expanded={open}
          title="Limit the ranking to one country or city"
        >
          <span className="inline-flex items-center gap-0.5">
            {label ?? "All"}
            <Icon name="chevronDown" size={13} />
          </span>
        </button>
        {label && (
          <button
            onClick={() => onFilter({ ...filter, countries: [], cities: [] })}
            className="rounded-md px-1 text-tiny text-ink-secondary "
            title="Clear"
            aria-label="Clear scope"
          >
            <Icon name="close" size={14} />
          </button>
        )}
      </div>
      {open && (
        <div className="popover right-0 mt-1 w-60">
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={mode === "airport" ? "Country or city…" : "Country…"}
            className="mb-1 w-full rounded-md bg-field px-3 py-2 text-[16px] text-ink outline-none placeholder:text-ink-secondary"
          />
          <div className="max-h-64 overflow-y-auto" data-own-touch>
            {results.map((o) => (
              <button
                key={`${o.kind}:${o.id}`}
                onClick={() => choose(o)}
                className="option justify-between"
              >
                <span className="truncate">
                  {o.kind === "country" ? flag(o.id) : "◎"} {o.label}
                </span>
                <span className="tnum shrink-0 text-tiny text-ink-secondary">{o.n}</span>
              </button>
            ))}
            {!results.length && (
              <div className="px-1.5 py-2 text-caption text-ink-secondary">No match.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
