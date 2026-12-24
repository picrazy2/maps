import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";
import {
  coverageClass,
  type CoverageClass,
  Data,
  EMPTY_FILTER,
  METRICS,
  loadData,
  matchesFilter,
  type Entity,
  type Filter,
  type Metric,
  type Mode,
} from "@/lib/data";
import MapView, { zoomBy } from "@/map/MapView";
import Timeline from "@/components/Timeline";
import Filters from "@/components/Filters";
import RankingPanel from "@/panels/RankingPanel";
import BumpChart from "@/panels/BumpChart";
import DetailPanel from "@/panels/DetailPanel";
import { CloseButton, Dialog, Dropdown, Icon, Segmented } from "@/components/ui";
import SheetView from "@/components/SheetView";
import { useIsMobile } from "@/lib/useIsMobile";
import { MAP_COLORS, useTheme } from "@/lib/theme";
import type { Sheet } from "@/lib/sheet";
import { flag } from "@/lib/format";
import { loadSeats, monthLabel, seatsValue, type SeatsData } from "@/lib/data";
import CoverageLegend, { type LegendProps } from "@/components/CoverageLegend";
import RankingModal from "@/components/RankingModal";

type Tab = "ranking" | "movement" | "detail";

const MODES = [
  { id: "airport", label: "Airports" },
  { id: "city", label: "Cities" },
  { id: "country", label: "Countries" },
] as const;

export default function App() {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // Set from the data once loaded: the newest year is the least reported.
  const [year, setYear] = useState(2024);
  const [metric, setMetric] = useState<Metric>("pax");
  const [mode, setMode] = useState<Mode>("airport");
  const [filter, setFilter] = useState<Filter>(EMPTY_FILTER);
  const [selected, setSelected] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [about, setAbout] = useState(false);
  const [shownClasses, setShownClasses] = useState<Record<CoverageClass, boolean>>({
    full: true,
    traffic: true,
  });
  const isMobile = useIsMobile();
  const theme = useTheme();
  const [tab, setTab] = useState<Tab>("ranking");
  // The key starts open where there is a spare corner for it.
  const [keyOpen, setKeyOpen] = useState(!isMobile);
  const sheet = useRef<Sheet | null>(null);
  const map = useRef<MapLibreMap | null>(null);
  const [bigList, setBigList] = useState(false);
  const [bigChart, setBigChart] = useState(false);

  // OAG's monthly seat capacity, a shallow but very current layer beside the
  // deep annual passenger series. Loaded separately and never merged: seats are
  // capacity, not passengers, and they are counted one way (departing) where
  // the passenger figures count both directions.
  const [seatsData, setSeatsData] = useState<SeatsData | null>(null);
  const [seatsMode, setSeatsMode] = useState(false);
  useEffect(() => {
    loadSeats().then(setSeatsData);
  }, []);
  useEffect(() => {
    loadData()
      .then((d) => {
        setData(d);
        setYear(d.defaultYear());
      })
      .catch((e) => setErr(String(e)));
  }, []);

  // Ranking every year once, shared by the map, the list and the bump chart.
  const rankedByYear = useMemo(() => {
    if (!data) return [];
    return data.d.years.map((y) => data.ranked(metric, y, mode, filter));
  }, [data, metric, mode, filter]);

  const yearIdx = data ? data.d.years.indexOf(year) : -1;
  const annualEntities = yearIdx >= 0 ? (rankedByYear[yearIdx] ?? []) : [];

  // In seats mode the rows come from OAG instead, built against the same master
  // index so an airport keeps its name, country and position.
  const seatsEntities = useMemo(() => {
    if (!data || !seatsData) return [];
    const out: Entity[] = [];
    for (const [code, e] of Object.entries(seatsData.airports)) {
      const hit = seatsValue(e, metric);
      if (!hit) continue;
      const v = hit.value;
      const a = data.byId.get(code);
      if (!a) continue;
      if (filter && !matchesFilter(a, filter)) continue;
      out.push({
        id: a.id,
        name: a.name,
        sub: a.city ? `${a.city}, ${a.country}` : a.country,
        cc: a.cc,
        country: a.country,
        lat: a.lat,
        lon: a.lon,
        value: v,
        scope: hit.scope,
        yoy: e.yoy,
      });
    }
    out.sort((x, y) => y.value - x.value);
    return out;
  }, [data, seatsData, metric, filter]);

  // A two-column ranking for the movement chart in seats mode. OAG publishes
  // one month, but it also publishes the year-on-year change, so last year's
  // same month can be reconstructed — a genuine before/after rather than the
  // flat single point the chart would otherwise get. Ranks are derived from the
  // reconstructed values so both columns are ordered the same way.
  const seatsRankedByYear = useMemo(() => {
    if (!seatsMode || !seatsData || !data) return [];
    const prev: Entity[] = [];
    for (const e of seatsEntities) {
      const s = seatsData.airports[e.id];
      if (s?.seatsPrevYear == null) continue;
      prev.push({ ...e, value: s.seatsPrevYear });
    }
    prev.sort((a, b) => b.value - a.value);
    return [prev, seatsEntities];
  }, [seatsMode, seatsData, data, seatsEntities]);

  const seatsYears = useMemo(() => {
    if (!seatsMode || !seatsData) return [];
    const y = Number(seatsData.latest.slice(0, 4));
    return [y - 1, y];
  }, [seatsMode, seatsData]);

  /**
   * The real monthly series, recovered from archived copies of OAG's pages.
   *
   * Preferred over the two-point year-on-year reconstruction wherever there is
   * enough of it: Dubai, Istanbul, Guangzhou, Atlanta and Singapore each have
   * fifteen to twenty-one months. Months with fewer than three airports are
   * dropped — a chart column with one line on it is noise.
   */
  const seatsHistory = useMemo(() => {
    if (!seatsMode || !seatsData?.history || !data) return null;
    const hist = seatsData.history;
    const counts = new Map<string, number>();
    for (const months of Object.values(hist)) {
      for (const m of Object.keys(months)) counts.set(m, (counts.get(m) ?? 0) + 1);
    }
    const months = [...counts.entries()]
      .filter(([, n]) => n >= 3)
      .map(([m]) => m)
      .sort();
    if (months.length < 3) return null;

    const ranked: Entity[][] = months.map((m) => {
      const rows: Entity[] = [];
      for (const [code, series] of Object.entries(hist)) {
        const v = series[m];
        if (v == null) continue;
        const a = data.byId.get(code);
        if (!a) continue;
        rows.push({
          id: a.id,
          name: a.name,
          sub: a.city ? `${a.city}, ${a.country}` : a.country,
          cc: a.cc,
          country: a.country,
          lat: a.lat,
          lon: a.lon,
          value: v,
        });
      }
      rows.sort((x, y2) => y2.value - x.value);
      return rows;
    });
    return { months, ranked };
  }, [seatsMode, seatsData, data]);

  const entities = seatsMode ? seatsEntities : annualEntities;
  // Seats are a single month with no prior month published, so there is no
  // movement to show. Passing last year's ranking would invent one.
  const prevEntities = seatsMode ? [] : yearIdx > 0 ? (rankedByYear[yearIdx - 1] ?? []) : [];

  const coverage = useMemo(() => rankedByYear.map((r) => r.length), [rankedByYear]);

  // One circle scale for the whole map. Deliberately not derived from
  // `entities`: that would rescale on every mode switch and every year, which
  // is what made a country and an airport draw the same size.
  const scaleMax = useMemo(() => {
    if (seatsMode) return seatsEntities.length ? seatsEntities[0].value : 1;
    return data ? data.scaleMax(metric) : 1;
  }, [data, metric, seatsMode, seatsEntities]);

  // Countries whose data for this year is complete enough to stand behind; the
  // map tints them so it is obvious where the dataset is authoritative.
  const coverageCountries = useMemo(() => {
    const out: Record<CoverageClass, string[]> = { full: [], traffic: [] };
    // In seats mode the passenger-coverage tint describes a different dataset
    // entirely and says nothing about where OAG publishes. Tint the market
    // pages instead: "total" markets in one colour, "domestic-only" in the
    // other, which is the distinction that actually matters for reading them.
    if (seatsMode && seatsData) {
      for (const m of seatsData.markets ?? []) {
        (m.scope === "total" ? out.full : out.traffic).push(...m.codes);
      }
      return out;
    }
    if (!data || yearIdx < 0) return out;
    for (const c of data.d.countries ?? []) {
      const cls = coverageClass(c, yearIdx);
      if (cls) out[cls].push(c.cc);
    }
    return out;
  }, [data, yearIdx, seatsMode, seatsData]);

  const coverageCounts = useMemo(
    () => ({ full: coverageCountries.full.length, traffic: coverageCountries.traffic.length }),
    [coverageCountries],
  );

  // The legend's wording follows what the tint currently means.
  const legendLabels = seatsMode
    ? { full: "Market page", traffic: "Domestic only" }
    : { full: "Complete", traffic: "Totals only" };

  const toggleClass = useCallback(
    (cls: CoverageClass) => setShownClasses((p) => ({ ...p, [cls]: !p[cls] })),
    [],
  );

  const selectedEntity = useMemo(() => {
    const hit = entities.find((e) => e.id === selected);
    if (hit) return hit;
    // A country that does not qualify is absent from the ranking by design, but
    // selecting it should still open a panel saying how incomplete it is.
    if (data && selected?.startsWith("cc:")) {
      return data.countryEntity(selected.slice(3), metric, year);
    }
    return null;
  }, [entities, selected, data, metric, year]);
  // Bounding box of a selected country's airports, so the map frames the
  // country rather than diving onto its centroid.
  const selectedBounds = useMemo(() => {
    if (mode !== "country" || !data || !selectedEntity?.members?.length) return null;
    let w = 180, s2 = 90, e = -180, n = -90;
    let seen = 0;
    for (const m of selectedEntity.members) {
      const a = data.byId.get(m.id);
      if (!a) continue;
      seen++;
      w = Math.min(w, a.lon); e = Math.max(e, a.lon);
      s2 = Math.min(s2, a.lat); n = Math.max(n, a.lat);
    }
    return seen > 1 ? ([w, s2, e, n] as [number, number, number, number]) : null;
  }, [mode, data, selectedEntity]);

  const selectedRank = useMemo(() => {
    if (!selected) return null;
    const i = entities.findIndex((e) => e.id === selected);
    return i < 0 ? null : i + 1;
  }, [entities, selected]);

  // Switching airport/city invalidates the selected id (they're different key spaces).
  // What the detail panel shows when the seats layer is on.
  const seatsDetail = useMemo(() => {
    if (!seatsMode || !seatsData || !selectedEntity) return null;
    const e = seatsData.airports[selectedEntity.id];
    if (!e) return null;
    const hit = seatsValue(e, metric);
    if (!hit) return null;
    const market = (seatsData.markets ?? []).find((m) => m.codes.includes(selectedEntity.cc));
    return {
      month: monthLabel(hit.month || seatsData.latest),
      scope: hit.scope,
      value: hit.value,
      prevYear: e.seatsPrevYear,
      yoy: e.yoy,
      rank: e.rank,
      priorRank: e.priorRank,
      url: market?.url ?? "https://www.oag.com/busiest-airports-world",
      note: seatsData.note,
    };
  }, [seatsMode, seatsData, selectedEntity, metric]);

  const changeMode = useCallback(
    (m: Mode) => {
      setMode(m);
      setSelected((cur) => {
        if (!cur || !data) return null;
        if (m === "country") return null;
        if (cur.startsWith("cc:")) return null;
        if (m === "city") return data.byId.get(cur)?.cluster ?? null;
        const c = data.cityById.get(cur);
        return c?.members[0] ?? null;
      });
    },
    [data],
  );

  if (err) {
    return (
      <div className="grid h-full place-items-center p-6 text-center text-ink-secondary">
        <div>
          <div className="pb-1 text-title">Couldn't load the data</div>
          <div className="text-caption">{err}</div>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="grid h-full place-items-center">
        <div className="text-center">
          <div className="text-title">Airports</div>
          <div className="pt-1 text-caption text-ink-secondary">Loading a century of traffic…</div>
        </div>
      </div>
    );
  }

  const totalThisYear = entities.reduce((s, e) => s + e.value, 0);

  // Flag a year that is materially less reported than the best recent year, so
  // a thin map reads as "not published yet" rather than "traffic collapsed".
  const bestRecent = Math.max(...coverage.slice(-6), 1);
  const partialYear = entities.length > 0 && entities.length < bestRecent * 0.85;

  const count = `${entities.length.toLocaleString()} ${
    mode === "country" ? "countries" : mode === "city" ? "cities" : "airports"
  }`;
  const total =
    seatsMode && seatsData
      ? `${(totalThisYear / 1e6).toFixed(1)}M seats · ${monthLabel(seatsData.latest)}`
      : metric === "cargo" || metric === "movements"
        ? `${(totalThisYear / 1e6).toFixed(1)}M ${metric === "cargo" ? "tonnes" : "movements"}`
        : `${(totalThisYear / 1e9).toFixed(2)}B passengers`;
  const seatsPeriod = seatsMode && seatsData ? monthLabel(seatsData.latest) : undefined;
  const maxRadius = seatsMode ? 46 : 200;

  const select = (id: string | null) => {
    setSelected(id);
    if (!id) return setTab((t) => (t === "detail" ? "ranking" : t));
    setTab("detail");
    if (isMobile) sheet.current?.set("half");
  };
  const zoom = (by: number) => map.current && zoomBy(map.current, by, mapPadding(sheet.current));
  const closeDetail = () => select(null);

  const legend: LegendProps = {
    colors: MAP_COLORS[theme],
    counts: coverageCounts,
    shown: shownClasses,
    onToggle: toggleClass,
    scaleMax,
    maxRadius,
    topValue: entities.length ? entities[0].value : undefined,
    scopes: seatsMode,
    choropleth: mode === "country",
    unit: seatsMode ? "seats" : metricUnitLabel(metric),
    labels: legendLabels,
    hints: seatsMode
      ? {
          full: "OAG publishes a market page covering this region, reporting total seats.",
          traffic:
            "OAG's page for this market ranks domestic capacity only, so its airports are not shown in the seats layer.",
        }
      : undefined,
    heading: seatsMode ? "OAG markets" : "Coverage",
  };

  // The seats layer is monthly; where there is too little history to chart, it
  // falls back to this year against last.
  const movement = {
    mode,
    years: !seatsMode ? data.d.years : seatsHistory ? seatsHistory.months.map((_, i) => i) : seatsYears,
    labels: seatsMode && seatsHistory ? seatsHistory.months : undefined,
    rankedByYear: !seatsMode ? rankedByYear : seatsHistory ? seatsHistory.ranked : seatsRankedByYear,
    year: !seatsMode ? year : seatsHistory ? seatsHistory.months.length - 1 : seatsYears[1],
    selected,
    // On a phone this chart and the details share one sheet, so picking a line
    // highlights it here and leaves the Details tab to open them.
    onSelect: isMobile ? setSelected : select,
  };

  const ranking = (
    <RankingPanel
      data={data}
      entities={entities}
      prev={prevEntities}
      metric={metric}
      mode={mode}
      year={year}
      selected={selected}
      onSelect={select}
      filter={filter}
      onFilter={setFilter}
      periodLabel={seatsPeriod}
      showDeltas={!seatsMode}
      scroll={!isMobile}
      onExpand={isMobile ? undefined : () => setBigList(true)}
    />
  );

  const detail = selectedEntity && (
    <DetailPanel
      data={data}
      entity={selectedEntity}
      rank={selectedRank}
      metric={metric}
      mode={mode}
      year={year}
      onClose={closeDetail}
      seats={seatsDetail}
      scroll={!isMobile}
    />
  );

  // Seats are a single published month, so the year slider is replaced rather
  // than left sitting there implying it applies.
  const timeline =
    seatsMode && seatsData ? (
      <div className="flex flex-wrap items-baseline gap-x-2 whitespace-nowrap py-1">
        <span className="text-[20px] font-bold tracking-tight">{monthLabel(seatsData.latest)}</span>
        <span className="text-caption text-ink-secondary">scheduled departing seats · OAG</span>
      </div>
    ) : (
      <Timeline
        years={data.d.years}
        year={year}
        onYear={setYear}
        playing={playing}
        onPlaying={setPlaying}
        coverage={coverage}
        partial={partialYear}
      />
    );

  const seatsToggle = seatsData && (
    <SeatsToggle
      on={seatsMode}
      onToggle={(on) => {
        // OAG's figures are per airport; there is no city or country view of them.
        if (on) changeMode("airport");
        setPlaying(false);
        setSeatsMode(on);
      }}
      data={seatsData}
    />
  );
  const pickMode = (m: Mode) => {
    if (m !== "airport") setSeatsMode(false);
    changeMode(m);
    setTab("ranking");
  };

  const showDetail = tab === "detail" && selectedEntity;
  const tabs: { id: Tab; label: string }[] = [
    { id: "ranking", label: "Rankings" },
    { id: "movement", label: "Movement" },
    ...(selectedEntity ? [{ id: "detail" as const, label: "Details" }] : []),
  ];
  const activeTab: Tab = tab === "detail" && !selectedEntity ? "ranking" : tab;

  const title =
    isMobile && showDetail ? (
      <div className="card-head">
        <div className="titles">
          <div className="truncate text-title">
            {flag(selectedEntity.cc)} {selectedEntity.name}
          </div>
          <div className="truncate text-caption text-ink-secondary">{selectedEntity.sub}</div>
        </div>
        <CloseButton onClick={closeDetail} />
      </div>
    ) : (
      <div>
        <h1 className="m-0 text-[22px] font-bold leading-tight tracking-tight">Airports</h1>
        <div className="tnum truncate text-caption text-ink-secondary">
          {count} · {total}
        </div>
      </div>
    );

  const filters = (
    <Filters
      data={data}
      filter={filter}
      onFilter={setFilter}
      onPick={select}
      mode={mode}
      onOpen={isMobile ? () => sheet.current?.set("full") : undefined}
    />
  );

  return (
    <>
      <MapView
        mapRef={map}
        theme={theme}
        padding={() => mapPadding(sheet.current)}
        entities={entities}
        coverageCountries={coverageCountries}
        shownClasses={shownClasses}
        scaleMax={scaleMax}
        maxRadius={maxRadius}
        outlineCountries={!seatsMode}
        selectedBounds={selectedBounds}
        periodLabel={seatsPeriod}
        unitLabel={seatsMode ? "seats" : undefined}
        onSelectCountry={(cc) => select(`cc:${cc}`)}
        metric={metric}
        mode={mode}
        selected={selected}
        onSelect={select}
        year={year}
      />

      <div className="controls">
        <div className="pill glass">
          <button onClick={() => setKeyOpen((v) => !v)} aria-label="Map key" title="Map key" aria-pressed={keyOpen}>
            <Icon name="layers" size={22} />
          </button>
          <button onClick={() => setAbout(true)} aria-label="About the data" title="About the data">
            <Icon name="info" size={22} />
          </button>
        </div>
        <div className="pill glass zoom-pill">
          <button onClick={() => zoom(1)} aria-label="Zoom in">
            <Icon name="plus" size={22} />
          </button>
          <button onClick={() => zoom(-1)} aria-label="Zoom out">
            <Icon name="minus" size={22} />
          </button>
        </div>
      </div>

      <SheetView
        sheetRef={sheet}
        scrollKey={isMobile ? `${activeTab}:${activeTab === "detail" ? selected : ""}` : ""}
        head={
          <div className="flex flex-col gap-2.5">
            {title}
            {isMobile ? (
              <>
                {/* The year is a menu as well as a slider: it is the control
                    people reach for most, and one step on the slider is a few
                    pixels wide here. */}
                <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                  <Dropdown label="View" value={mode} onChange={pickMode} options={[...MODES]} />
                  <Dropdown
                    label="Metric"
                    value={metric}
                    onChange={setMetric}
                    options={METRICS.map((m) => ({ id: m.id, label: m.short }))}
                  />
                  {!seatsMode && (
                    <Dropdown
                      label="Year"
                      value={String(year)}
                      onChange={(y) => setYear(Number(y))}
                      options={[...data.d.years].reverse().map((y) => ({ id: String(y), label: String(y) }))}
                    />
                  )}
                  {seatsToggle}
                </div>
                {timeline}
              </>
            ) : (
              <>
                <Segmented label="View" className="w-full" options={MODES} value={mode} onChange={pickMode} />
                <div className="flex items-center gap-2">
                  <Segmented
                    label="Metric"
                    className="flex-1"
                    options={METRICS.map((m) => ({ id: m.id, label: m.short, title: m.label }))}
                    value={metric}
                    onChange={setMetric}
                  />
                  {seatsToggle}
                </div>
                {filters}
              </>
            )}
          </div>
        }
      >
        {isMobile ? (
          <div className="flex flex-col gap-3">
            <Segmented label="Panel" className="w-full" options={tabs} value={activeTab} onChange={setTab} />
            {activeTab === "ranking" && (
              <>
                {filters}
                {ranking}
              </>
            )}
            {activeTab === "movement" && <BumpChart {...movement} height={260} />}
            {activeTab === "detail" && detail}
          </div>
        ) : (
          <>
            <div className="flex min-h-[220px] flex-1 flex-col">{ranking}</div>
            <div className="shrink-0">
              <BumpChart {...movement} onExpand={() => setBigChart(true)} />
            </div>
          </>
        )}
      </SheetView>

      {!isMobile && detail && (
        <section className="glass-thick detail-card view-in" aria-label={selectedEntity?.name}>
          {detail}
        </section>
      )}
      {!isMobile && (
        <section className="glass-thick timeline-card" aria-label="Year">
          {timeline}
        </section>
      )}

      <section
        className={`mapcard key-card glass-thick ${keyOpen ? "" : "is-hidden"}`}
        aria-label="Map key"
      >
        {isMobile && (
          <div className="card-head mb-3">
            <h2 className="card-title titles">Map key</h2>
            <CloseButton onClick={() => setKeyOpen(false)} />
          </div>
        )}
        <CoverageLegend {...legend} />
      </section>

      {bigChart && (
        <Dialog label="Movement" onClose={() => setBigChart(false)} maxWidth={1500}>
          <div className="flex items-center justify-between px-5 pb-1 pt-4">
            <span className="text-title">Rank movement</span>
            <CloseButton onClick={() => setBigChart(false)} />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
            <BumpChart {...movement} topRank={40} height={Math.round(window.innerHeight * 0.62)} />
          </div>
        </Dialog>
      )}

      {bigList && (
        <RankingModal
          entities={entities}
          prev={prevEntities}
          mode={mode}
          periodLabel={seatsPeriod ?? String(year)}
          showDeltas={!seatsMode}
          selected={selected}
          onSelect={select}
          onClose={() => setBigList(false)}
        />
      )}

      {about && <About data={data} onClose={() => setAbout(false)} />}
    </>
  );
}

/** What the sheet, sidebar and cards cover, so selections land in clear map. */
function mapPadding(sheet: Sheet | null) {
  if (window.innerWidth < 760) {
    return { top: 40, bottom: (sheet?.heightFor("half") ?? 0) + 20, left: 30, right: 60 };
  }
  // From 1120px the place card has its own column beside the sidebar.
  const card = window.innerWidth >= 1120 && document.querySelector(".detail-card") ? 356 : 0;
  return { top: 40, bottom: 110, left: 384 + 40 + card, right: 80 };
}

function About({ data, onClose }: { data: Data; onClose: () => void }) {
  return (
    <Dialog label="About the data" onClose={onClose} maxWidth={520}>
      <div className="flex items-start justify-between px-5 pt-4">
        <h2 className="m-0 text-title">About the data</h2>
        <CloseButton onClick={onClose} />
      </div>
      <div className="min-h-0 overflow-y-auto px-5 pb-5">
        <p className="pt-2 text-body">
          {data.d.airports.length.toLocaleString()} airports across{" "}
          {data.d.years[0]}–{data.d.years[data.d.years.length - 1]}, merged from official
          statistical agencies where they publish airport-level figures and Wikipedia's curated
          traffic tables everywhere else.
        </p>
        <p className="pt-2 text-caption text-ink-secondary">
          Where sources disagree, the official agency wins. US figures are reported as
          enplanements (boardings) and converted to total passengers using a ratio of{" "}
          <span className="tnum">{data.d.meta.enplanementRatio}</span>, measured from airports that
          report both. Cities group airports within{" "}
          <span className="tnum">{data.d.meta.cityRadiusKm} km</span> of the metro's busiest field.
        </p>
        <div className="eyebrow pb-1.5 pt-4">Sources</div>
        <div className="rounded-lg bg-card px-3 py-2">
          {data.d.meta.sources.slice(0, 14).map(([name, n]) => (
            <div key={name} className="flex items-baseline justify-between gap-3 py-[3px] text-caption">
              <span className="truncate">{name}</span>
              <span className="tnum shrink-0 text-ink-secondary">{n.toLocaleString()}</span>
            </div>
          ))}
        </div>
      </div>
    </Dialog>
  );
}

/** Short unit word for the legend's size scale. */
function metricUnitLabel(m: Metric): string {
  return m === "cargo" ? "tonnes" : m === "movements" ? "movements" : "passengers";
}

/**
 * Switch between the annual passenger series and OAG's monthly seat capacity.
 *
 * Deliberately a separate control rather than another entry in the metric list.
 * The metric list changes *what is measured* within one year; this changes the
 * time basis as well — one month instead of one year — and the unit, from
 * passengers who flew to seats that were scheduled. Folding it in would let the
 * year slider appear to apply to it.
 */
function SeatsToggle({
  on,
  onToggle,
  data,
}: {
  on: boolean;
  onToggle: (v: boolean) => void;
  data: SeatsData;
}) {
  return (
    <button
      onClick={() => onToggle(!on)}
      aria-pressed={on}
      title={`Scheduled departing seats, ${monthLabel(data.latest)} — ${
        Object.keys(data.airports).length
      } airports. Capacity, not passengers.`}
      className="capsule"
    >
      Seats
    </button>
  );
}
