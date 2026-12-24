export type Metric = "pax" | "pax_intl" | "cargo" | "movements";

export interface Airport {
  id: string;
  iata: string | null;
  icao: string | null;
  name: string;
  city: string | null;
  cc: string;
  country: string;
  continent: string;
  lat: number;
  lon: number;
  runways: number;
  longestFt: number | null;
  wiki: string | null;
  cluster: string | null;
}

export interface City {
  id: string;
  name: string;
  cc: string;
  country: string;
  lat: number;
  lon: number;
  members: string[];
}

export interface Country {
  cc: string;
  name: string;
  continent: string;
  members: string[];
  /** Share of the country's traffic that reported, per year — is the total trustworthy? */
  coverage: number[];
  /** Share of the country's known airports that reported — does the map look like it? */
  breadth: number[];
  /** Scheduled IATA airports the master index holds for this country. */
  expected?: number;
  /** How many of them reported, per year. */
  reporting?: number[];
}

export interface Dataset {
  years: number[];
  airports: Airport[];
  series: Record<Metric, Record<string, (number | null)[]>>;
  /** Index into meta.sourceNames of the source that won each point. */
  sources: Record<Metric, Record<string, (number | null)[]>>;
  /** Bit flags per point: 1 = carried forward, 2 = reported on a fiscal year. */
  flags: Record<Metric, Record<string, number[]>>;
  cities: City[];
  countries: Country[];
  meta: {
    sourceNames: string[];
    sourceUrls: (string | null)[];
    cityRadiusKm: number;
    enplanementRatio: number;
    sources: [string, number][];
    counts: Record<string, number>;
  };
}

export const METRICS: { id: Metric; label: string; short: string; unit: string }[] = [
  { id: "pax", label: "Passengers", short: "Pax", unit: "passengers" },
  { id: "pax_intl", label: "International", short: "Intl", unit: "international passengers" },
  { id: "cargo", label: "Cargo", short: "Cargo", unit: "tonnes" },
  { id: "movements", label: "Movements", short: "Moves", unit: "aircraft movements" },
];

/** An airport or a city, resolved for one year — what the map and rankings draw. */
export interface Entity {
  /** Seats layer only: what the figure covers, and its year-on-year change. */
  scope?: string;
  yoy?: number;
  id: string;
  name: string;
  sub: string;
  cc: string;
  country: string;
  lat: number;
  lon: number;
  value: number;
  members?: { id: string; name: string; value: number }[];
  /** Full member count; `members` may be truncated for display. */
  memberCount?: number;
}

export type Mode = "airport" | "city" | "country";

/**
 * A country is only shown when most of the airports it ever reports have
 * reported for that year — otherwise the total silently understates, which is
 * worse than omitting it.
 */
export const COUNTRY_MIN_COVERAGE = 0.8;

/** A country is only aggregated when enough of its airports report, not just
 *  enough of its traffic — otherwise Russia's 33 airports, carrying 87% of
 *  Russian traffic, would pass while two thirds of its map is empty. */
export const COUNTRY_MIN_BREADTH = 0.6;

export function countryQualifies(c: Country, yearIdx: number): boolean {
  return (c.coverage[yearIdx] ?? 0) >= COUNTRY_MIN_COVERAGE
    && (c.breadth[yearIdx] ?? 0) >= COUNTRY_MIN_BREADTH;
}

/**
 * How complete a country's year is, as one of three states.
 *
 * The two failure modes look identical on a single-colour map but mean opposite
 * things. Canada reports ~100% of its passengers across 77 airports while the
 * agency suppresses 175 tiny ones: its *total* is trustworthy and its map is
 * sparse. Indonesia is missing real traffic, so neither is. Colouring them the
 * same forces a reader to distrust both, so "traffic" is drawn in its own
 * colour: count the total, don't read the dots.
 */
export type CoverageClass = "full" | "traffic";

export function coverageClass(c: Country, yearIdx: number): CoverageClass | null {
  if ((c.coverage[yearIdx] ?? 0) < COUNTRY_MIN_COVERAGE) return null;
  return (c.breadth[yearIdx] ?? 0) >= COUNTRY_MIN_BREADTH ? "full" : "traffic";
}

export class Data {
  readonly d: Dataset;
  readonly byId: Map<string, Airport>;
  readonly cityById: Map<string, City>;
  private yi: Map<number, number>;
  private scaleCache = new Map<Metric, number>();

  constructor(d: Dataset) {
    this.d = d;
    this.byId = new Map(d.airports.map((a) => [a.id, a]));
    this.cityById = new Map(d.cities.map((c) => [c.id, c]));
    this.yi = new Map(d.years.map((y, i) => [y, i]));
  }

  index(year: number): number {
    return this.yi.get(year) ?? -1;
  }

  /** Raw value for one airport in one year, or null when unreported. */
  value(metric: Metric, id: string, year: number): number | null {
    const i = this.index(year);
    if (i < 0) return null;
    return this.d.series[metric]?.[id]?.[i] ?? null;
  }

  /** Full time series for an airport, with nulls preserved for gaps. */
  series(metric: Metric, id: string): (number | null)[] {
    return this.d.series[metric]?.[id] ?? this.d.years.map(() => null);
  }

  /** City series is the sum of member airports; a year with no member data is null. */
  citySeries(metric: Metric, cityId: string): (number | null)[] {
    const c = this.cityById.get(cityId);
    if (!c) return this.d.years.map(() => null);
    return this.d.years.map((_y, i) => {
      let sum = 0;
      let any = false;
      for (const m of c.members) {
        const v = this.d.series[metric]?.[m]?.[i];
        if (v != null) {
          sum += v;
          any = true;
        }
      }
      return any ? sum : null;
    });
  }

  /**
   * The most recent year that is actually reported, not merely present.
   *
   * The newest year is always the thinnest — national statistical agencies
   * publish months to a year in arrears, so 2025 currently carries about 100
   * Chinese airports where 2024 carries 261. Opening on it makes a complete
   * dataset look threadbare. This picks the latest year holding at least 85% of
   * the best coverage in the recent window, and advances by itself as the
   * agencies catch up.
   */
  defaultYear(metric: Metric = "pax"): number {
    const years = this.d.years;
    const counts = years.map((_y, i) => {
      let n = 0;
      for (const arr of Object.values(this.d.series[metric] ?? {})) {
        if (arr[i] != null) n++;
      }
      return n;
    });
    const recent = counts.slice(-6);
    const best = Math.max(...recent, 1);
    for (let i = years.length - 1; i >= Math.max(0, years.length - 6); i--) {
      if (counts[i] >= best * 0.85) return years[i];
    }
    return years[years.length - 1];
  }

  /** Per-year count of reporting entities — drives the coverage sparkline. */
  reportingCounts(metric: Metric = "pax"): number[] {
    return this.d.years.map((_y, i) => {
      let n = 0;
      for (const arr of Object.values(this.d.series[metric] ?? {})) {
        if (arr[i] != null) n++;
      }
      return n;
    });
  }

  /** Every entity with data in `year`, ranked descending. */
  /** Country series is the sum of its member airports. */
  countrySeries(metric: Metric, cc: string): (number | null)[] {
    const c = (this.d.countries ?? []).find((x) => x.cc === cc);
    if (!c) return this.d.years.map(() => null);
    return this.d.years.map((_y, i) => {
      // Same gate the map and the ranking use, so a country's circle, its row
      // and its chart all cover the same set of years.
      if (coverageClass(c, i) == null) return null;
      let sum = 0;
      let any = false;
      for (const m of c.members) {
        const v = this.d.series[metric]?.[m]?.[i];
        if (v != null) {
          sum += v;
          any = true;
        }
      }
      return any ? sum : null;
    });
  }

  /**
   * A country as an entity for the detail panel, whether or not it qualifies.
   *
   * `ranked` deliberately withholds countries whose data is too incomplete to
   * total, but clicking one on the map should still explain *why* rather than
   * doing nothing — so the panel builds its subject here instead.
   */
  countryEntity(cc: string, metric: Metric, year: number): Entity | null {
    const i = this.index(year);
    const c = (this.d.countries ?? []).find((x) => x.cc === cc);
    if (i < 0 || !c) return null;
    let sum = 0;
    const members: { id: string; name: string; value: number }[] = [];
    for (const m of c.members) {
      const a = this.byId.get(m);
      const v = this.d.series[metric]?.[m]?.[i];
      if (!a || v == null) continue;
      sum += v;
      members.push({ id: m, name: a.iata ?? m, value: v });
    }
    members.sort((x, y) => y.value - x.value);
    const wsum = sum || 1;
    return {
      id: `cc:${cc}`,
      name: c.name,
      sub: members.length ? `${members.length} airports reporting` : "no data for this year",
      cc,
      country: c.name,
      lat: members.reduce((s2, m) => s2 + (this.byId.get(m.id)?.lat ?? 0) * m.value, 0) / wsum,
      lon: members.reduce((s2, m) => s2 + (this.byId.get(m.id)?.lon ?? 0) * m.value, 0) / wsum,
      value: sum,
      members: members.slice(0, 40),
      memberCount: members.length,
    };
  }

  /** Both completeness measures for a country-year, or null if unknown. */
  countryCoverage(
    cc: string,
    year: number,
  ): { traffic: number; breadth: number; reporting: number; expected: number } | null {
    const i = this.index(year);
    if (i < 0) return null;
    const c = (this.d.countries ?? []).find((x) => x.cc === cc);
    if (!c) return null;
    return {
      traffic: c.coverage[i] ?? 0,
      breadth: c.breadth?.[i] ?? 0,
      // The counts behind the breadth percentage: a bare "29%" invites the
      // reader to guess the denominator, and for Canada that guess is wrong by
      // an order of magnitude.
      reporting: c.reporting?.[i] ?? 0,
      expected: c.expected ?? 0,
    };
  }

  /** Point flags: whether a value is an estimate, and how its year is defined. */
  flagsFor(metric: Metric, id: string, year: number): { carried: boolean; fiscal: boolean } {
    const i = this.index(year);
    const f = i < 0 ? 0 : (this.d.flags?.[metric]?.[id]?.[i] ?? 0);
    return { carried: (f & 1) !== 0, fiscal: (f & 2) !== 0 };
  }

  /** Name and origin of the source that won this point, if known. */
  sourceFor(metric: Metric, id: string, year: number): { name: string; url: string | null } | null {
    const i = this.index(year);
    if (i < 0) return null;
    const idx = this.d.sources?.[metric]?.[id]?.[i];
    if (idx == null) return null;
    const name = this.d.meta.sourceNames?.[idx];
    if (!name) return null;
    return { name, url: this.d.meta.sourceUrls?.[idx] ?? null };
  }

  /**
   * One value-to-area scale for the whole map, shared by all three modes and
   * every year.
   *
   * Rescaling per view makes the biggest thing on screen the same size no
   * matter what it is, so a circle means nothing on its own: switching from
   * airports to countries redrew a 100M-passenger airport and a 1B-passenger
   * country at identical size, and dragging the year slider quietly resized
   * everything so growth was invisible. Anchoring on the largest value the
   * dataset contains — for any mode, in any year — makes area comparable
   * across all of them, and a country's circle then covers the same area as
   * its airports' circles do together, which is what a total should look like.
   */
  scaleMax(metric: Metric): number {
    const hit = this.scaleCache.get(metric);
    if (hit != null) return hit;
    let best = 0;
    for (let i = 0; i < this.d.years.length; i++) {
      // Country totals dominate, so they alone set the ceiling; computing them
      // is a sum over each country's members, done once per metric.
      for (const c of this.d.countries ?? []) {
        if (coverageClass(c, i) == null) continue;
        let sum = 0;
        for (const m of c.members) sum += this.d.series[metric]?.[m]?.[i] ?? 0;
        if (sum > best) best = sum;
      }
    }
    // A metric no country qualifies for still needs a ceiling.
    if (best <= 0) {
      for (const id of Object.keys(this.d.series[metric] ?? {})) {
        for (const v of this.d.series[metric][id]) if (v != null && v > best) best = v;
      }
    }
    this.scaleCache.set(metric, best || 1);
    return best || 1;
  }

  ranked(metric: Metric, year: number, mode: Mode, filter?: Filter): Entity[] {
    const i = this.index(year);
    if (i < 0) return [];
    const out: Entity[] = [];

    if (mode === "airport") {
      for (const a of this.d.airports) {
        const v = this.d.series[metric]?.[a.id]?.[i];
        if (v == null) continue;
        if (filter && !matchAirport(a, filter)) continue;
        out.push({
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
    } else if (mode === "country") {
      const yi = i;
      for (const c of this.d.countries ?? []) {
        // Both tinted classes are ranked and drawn. "Totals only" means exactly
        // that the country total is complete — which is the number a country
        // circle represents — so withholding its circle contradicted its own
        // legend entry. Its thin airport map is a separate caveat, and the
        // detail panel is where that belongs.
        if (coverageClass(c, yi) == null) continue;
        let sum = 0;
        const members: { id: string; name: string; value: number }[] = [];
        for (const m of c.members) {
          const a = this.byId.get(m);
          if (!a) continue;
          if (filter && !matchAirport(a, filter)) continue;
          const v = this.d.series[metric]?.[m]?.[yi];
          if (v == null) continue;
          sum += v;
          members.push({ id: m, name: a.iata ?? m, value: v });
        }
        if (!members.length) continue;
        members.sort((x, y) => y.value - x.value);
        const lat = members.reduce((s2, m) => s2 + (this.byId.get(m.id)?.lat ?? 0) * m.value, 0) / sum;
        const lon = members.reduce((s2, m) => s2 + (this.byId.get(m.id)?.lon ?? 0) * m.value, 0) / sum;
        out.push({
          id: `cc:${c.cc}`,
          name: c.name,
          sub: `${members.length} airports`,
          cc: c.cc,
          country: c.name,
          lat,
          lon,
          value: sum,
          members: members.slice(0, 40),
          memberCount: members.length,
        });
      }
    } else {
      for (const c of this.d.cities) {
        let sum = 0;
        const members: { id: string; name: string; value: number }[] = [];
        for (const m of c.members) {
          const a = this.byId.get(m);
          if (!a) continue;
          if (filter && !matchAirport(a, filter)) continue;
          const v = this.d.series[metric]?.[m]?.[i];
          if (v == null) continue;
          sum += v;
          members.push({ id: m, name: a.iata ?? m, value: v });
        }
        if (!members.length) continue;
        members.sort((x, y) => y.value - x.value);
        out.push({
          id: c.id,
          name: c.name,
          sub: c.country,
          cc: c.cc,
          country: c.country,
          lat: c.lat,
          lon: c.lon,
          value: sum,
          members,
        });
      }
    }

    out.sort((a, b) => b.value - a.value);
    return out;
  }
}

export interface Filter {
  q: string;
  countries: string[];
  continents: string[];
  /** City-cluster ids. An airport belongs to one via its `cluster` field. */
  cities: string[];
}

export const EMPTY_FILTER: Filter = { q: "", countries: [], continents: [], cities: [] };

export function filterActive(f: Filter): boolean {
  return (
    !!f.q || f.countries.length > 0 || f.continents.length > 0 || (f.cities?.length ?? 0) > 0
  );
}

/** Public wrapper so layers built outside `ranked()` filter identically. */
export function matchesFilter(a: Airport, f: Filter): boolean {
  return matchAirport(a, f);
}

function matchAirport(a: Airport, f: Filter): boolean {
  if (f.countries.length && !f.countries.includes(a.cc)) return false;
  if (f.continents.length && !f.continents.includes(a.continent)) return false;
  // Scoping to a city means the airports that make up that metro cluster, which
  // is not the same as airports whose `city` label happens to read "London".
  if (f.cities?.length && !f.cities.includes(a.cluster ?? "")) return false;
  if (f.q) {
    const q = f.q.toLowerCase();
    const hay = `${a.name} ${a.city ?? ""} ${a.country} ${a.iata ?? ""} ${a.icao ?? ""}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

export async function loadData(): Promise<Data> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/dataset.json`);
  if (!res.ok) throw new Error(`dataset ${res.status}`);
  return new Data(await res.json());
}

/** OAG's monthly seat capacity, loaded separately from the annual series. */
export interface SeatsEntry {
  src: string;
  seats?: number;
  seats_month?: string;
  seats_intl?: number;
  seats_intl_month?: string;
  seats_dom?: number;
  seats_dom_month?: string;
  /** Same month a year earlier, reconstructed from the published YoY change. */
  seatsPrevYear?: number;
  yoy?: number;
  rank?: number;
  priorRank?: number;
  /** What the headline figure covers: all traffic, international, or domestic. */
  scope?: "total" | "international" | "domestic";
}

/** The figure to show for an airport, and what it covers. */
export function seatsValue(
  e: SeatsEntry,
  metric: Metric,
): { value: number; scope: string; month: string } | null {
  if (metric === "pax_intl") {
    return e.seats_intl != null
      ? { value: e.seats_intl, scope: "international", month: e.seats_intl_month ?? "" }
      : null;
  }
  if (e.seats != null) return { value: e.seats, scope: "total", month: e.seats_month ?? "" };
  if (e.seats_intl != null) {
    return { value: e.seats_intl, scope: "international", month: e.seats_intl_month ?? "" };
  }
  if (e.seats_dom != null) {
    return { value: e.seats_dom, scope: "domestic", month: e.seats_dom_month ?? "" };
  }
  return null;
}

export interface SeatsMarket {
  id: string;
  label: string;
  slug: string;
  url: string;
  scope: "total" | "domestic";
  codes: string[];
}

export interface SeatsData {
  airports: Record<string, SeatsEntry>;
  latest: string;
  note: string;
  domesticOnly: string[];
  markets: SeatsMarket[];
  /** IATA -> { "YYYY-MM": seats }, recovered from archived OAG pages. */
  history?: Record<string, Record<string, number>>;
  historyNote?: string;
  sources: Record<string, string>;
}

export async function loadSeats(): Promise<SeatsData | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/seats.json`);
    if (!res.ok) return null;
    return (await res.json()) as SeatsData;
  } catch {
    // The seats layer is an extra; the map works without it.
    return null;
  }
}

/** Month string ("2026-09") as "September 2026". */
export function monthLabel(m: string): string {
  const [y, mo] = m.split("-").map(Number);
  const names = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  return `${names[(mo || 1) - 1]} ${y}`;
}
