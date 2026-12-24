import { useEffect, useMemo, useRef, useState } from "react";
import type { Data, Filter, Mode } from "@/lib/data";
import { flag } from "@/lib/format";
import { Icon } from "@/components/ui";

interface Props {
  data: Data;
  filter: Filter;
  onFilter: (f: Filter) => void;
  /** Jump straight to an airport/city when the user picks a search result. */
  onPick: (id: string) => void;
  mode: Mode;
  /** Phones: a list is about to open, so the sheet needs room for it. */
  onOpen?: () => void;
}

const CONTINENTS: { id: string; label: string }[] = [
  { id: "EU", label: "Europe" },
  { id: "AS", label: "Asia" },
  { id: "NA", label: "N. America" },
  { id: "SA", label: "S. America" },
  { id: "AF", label: "Africa" },
  { id: "OC", label: "Oceania" },
];

export default function Filters({ data, filter, onFilter, onPick, mode, onOpen }: Props) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [showCountries, setShowCountries] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const countries = useMemo(() => {
    const m = new Map<string, { cc: string; name: string; n: number }>();
    for (const a of data.d.airports) {
      const e = m.get(a.cc) ?? { cc: a.cc, name: a.country, n: 0 };
      e.n++;
      m.set(a.cc, e);
    }
    return [...m.values()].sort((a, b) => b.n - a.n);
  }, [data]);

  // Search spans airports and cities so the box finds "Heathrow" and "London".
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < 2) return [];
    const out: { id: string; label: string; sub: string; cc: string }[] = [];
    if (mode === "city") {
      for (const c of data.d.cities) {
        if (c.name.toLowerCase().includes(s) || c.country.toLowerCase().includes(s)) {
          out.push({ id: c.id, label: c.name, sub: c.country, cc: c.cc });
        }
        if (out.length > 24) break;
      }
    } else {
      for (const a of data.d.airports) {
        const hay = `${a.name} ${a.city ?? ""} ${a.iata ?? ""} ${a.icao ?? ""}`.toLowerCase();
        if (hay.includes(s)) {
          out.push({
            id: a.id,
            label: a.name,
            sub: `${a.iata ?? ""}${a.city ? ` · ${a.city}` : ""}, ${a.country}`,
            cc: a.cc,
          });
        }
        if (out.length > 24) break;
      }
    }
    return out;
  }, [q, data, mode]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) {
        setOpen(false);
        setShowCountries(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const toggleCountry = (cc: string) => {
    const has = filter.countries.includes(cc);
    onFilter({
      ...filter,
      countries: has ? filter.countries.filter((c) => c !== cc) : [...filter.countries, cc],
    });
  };

  const toggleContinent = (id: string) => {
    const has = filter.continents.includes(id);
    onFilter({
      ...filter,
      continents: has ? filter.continents.filter((c) => c !== id) : [...filter.continents, id],
    });
  };

  const activeCount = filter.countries.length + filter.continents.length;

  return (
    <div ref={box} className="search-row relative !gap-2">
      <label className="search compact">
        <Icon name="search" size={18} />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            setOpen(true);
            setShowCountries(false);
            onOpen?.();
          }}
          placeholder={mode === "city" ? "Search cities…" : "Search airports…"}
          aria-label={mode === "city" ? "Search cities" : "Search airports"}
        />
        {q && (
          <button onClick={() => setQ("")} aria-label="Clear search">
            <Icon name="close" size={16} />
          </button>
        )}
      </label>
      {open && results.length > 0 && (
        <div
          className="popover inset-x-0 top-[44px] max-h-[340px] overflow-y-auto"
          data-own-touch
          role="listbox"
        >
          {results.map((r) => (
            <button
              key={r.id}
              role="option"
              aria-selected={false}
              onClick={() => {
                onPick(r.id);
                setQ("");
                setOpen(false);
              }}
              className="option"
            >
              <span className="leading-none">{flag(r.cc)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-label">{r.label}</span>
                <span className="block truncate text-[12px] text-ink-secondary">{r.sub}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      <button
        onClick={() => {
          setShowCountries((v) => !v);
          onOpen?.();
        }}
        aria-pressed={activeCount > 0}
        aria-expanded={showCountries}
        aria-label={activeCount ? `Filter, ${activeCount} active` : "Filter"}
        className="capsule !h-[38px]"
      >
        <Icon name="filter" size={17} />
        {activeCount || "Filter"}
      </button>

      {activeCount > 0 && (
        <button
          onClick={() => onFilter({ ...filter, countries: [], continents: [], cities: [] })}
          className="close"
          title="Clear filters"
          aria-label="Clear filters"
        >
          <Icon name="close" size={16} />
        </button>
      )}

      {showCountries && (
        <div className="popover inset-x-0 top-[44px] !p-3">
          <div className="eyebrow pb-1.5">Continent</div>
          <div className="flex flex-wrap gap-1.5 pb-3">
            {CONTINENTS.map((c) => (
              <button
                key={c.id}
                onClick={() => toggleContinent(c.id)}
                aria-pressed={filter.continents.includes(c.id)}
                className="capsule small"
              >
                {c.label}
              </button>
            ))}
          </div>
          <div className="eyebrow pb-1">Country</div>
          <div className="max-h-[260px] overflow-y-auto" data-own-touch>
            {countries.map((c) => (
              <button
                key={c.cc}
                onClick={() => toggleCountry(c.cc)}
                aria-pressed={filter.countries.includes(c.cc)}
                className="option"
              >
                <span className="leading-none">{flag(c.cc)}</span>
                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                <span className="tnum text-[12px] text-ink-secondary">{c.n}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
