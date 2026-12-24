import { useEffect, useRef, type MutableRefObject } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { CoverageClass, Entity, Metric, Mode } from "@/lib/data";
import { compact, flag, metricUnit } from "@/lib/format";
import { MAP_COLORS, type MapColors, type Theme } from "@/lib/theme";

// The muted pair from /london, which /tfl also uses: the data is the subject.
const OFM = "https://tiles.openfreemap.org/styles";
const STYLES: Record<Theme, string> = { light: `${OFM}/positron`, dark: `${OFM}/fiord` };

/**
 * Circle colour by what the figure covers.
 *
 * In the seats layer a circle can be a total, an international-only figure, or
 * a domestic-only one, and they are not comparable with each other. Drawing all
 * three in the same blue invited exactly the comparison the data does not
 * support — Beijing's domestic seats sitting next to Dubai's total. Colour is
 * the honest signal; the popup still spells it out.
 */
const byScope = (c: MapColors, k: "fill" | "stroke"): maplibregl.ExpressionSpecification => [
  "match",
  ["get", "scope"],
  "domestic", c.domestic[k],
  "international", c.international[k],
  c.bubble[k],
];

const CLASSES: CoverageClass[] = ["full", "traffic"];

/**
 * Choropleth steps for country mode.
 *
 * A country is an area, and its total belongs on that area rather than on a
 * circle floating over its centroid — which for Russia or the United States
 * lands nowhere near the traffic it represents, and which overlaps its
 * neighbours at the scale a billion passengers demands.
 *
 * Fixed breakpoints, not quantiles: they mean the same thing from one year to
 * the next, so playback shows countries moving up through the classes instead
 * of the classes silently rescaling underneath them.
 */
export const CHOROPLETH_STOPS = [1e6, 5e6, 2e7, 5e7, 1e8, 3e8, 1e9];
// Airport footprints only make sense once a dot stops being an honest shape.
const OUTLINE_MIN_ZOOM = 10.5;

/**
 * Per-feature radius, grown a little as you zoom in.
 *
 * MapLibre only accepts a `zoom` expression as the direct input of a *top-level*
 * `interpolate`/`step` — wrapping one inside a `["*", ...]` is rejected at
 * addLayer time and the layer silently never renders. So the interpolation stays
 * outermost and the per-feature multiply happens in each output stop.
 */
/**
 * Hand the airport over to its real footprint as you zoom in.
 *
 * A bubble sized for a world view is far larger than the airfield itself, so
 * without this the dot sits on top of the polygon it is meant to give way to.
 */
const FADE_FOR_OUTLINE = (base: number): maplibregl.ExpressionSpecification => [
  "interpolate",
  ["linear"],
  ["zoom"],
  OUTLINE_MIN_ZOOM - 1,
  base,
  12.5,
  0,
];

const ZOOM_SCALED_RADIUS: maplibregl.ExpressionSpecification = [
  "interpolate",
  ["linear"],
  ["zoom"],
  1,
  ["*", ["get", "r"], 0.62],
  4,
  ["*", ["get", "r"], 1.0],
  9,
  ["*", ["get", "r"], 1.5],
];

interface Props {
  entities: Entity[];
  /** ISO codes per coverage class; each is drawn in its own colour. */
  coverageCountries: Record<CoverageClass, string[]>;
  metric: Metric;
  /** Which entity kind is on the map; gates the click-to-country behaviour. */
  mode: Mode;
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** Clicking bare land picks that country, whether or not it is tinted. */
  onSelectCountry: (cc: string) => void;
  /** Which coverage classes the legend currently has switched on. */
  shownClasses: Record<CoverageClass, boolean>;
  /** Dataset-wide value ceiling, so circle area means the same in every mode. */
  scaleMax: number;
  /**
   * Pixel radius the ceiling draws at. 200 pairs with the annual dataset's
   * country-scale ceiling to put the busiest *airport* near 46px. A layer with
   * its own, much smaller ceiling — OAG's monthly seats top out around 5M —
   * must pass a smaller radius or its leading airport fills the screen.
   */
  maxRadius?: number;
  /** [west, south, east, north] of the selected country's airports. */
  selectedBounds?: [number, number, number, number] | null;
  /** Seats layer: the month the figures describe, and their unit. */
  periodLabel?: string;
  unitLabel?: string;
  /**
   * Whether to stroke each tinted country.
   *
   * Off for the seats layer, where the tint marks an OAG *market* — a region,
   * not a set of countries. Stroking every member drew national borders through
   * the middle of "Europe" and "Middle East", which is precisely the boundary
   * the tint is not about. Adjacent fills of the same colour already read as
   * one continuous area; dropping the strokes is what makes them look like it.
   * (A true dissolve would need the polygons unioned offline, which is the
   * better fix if the edge ever needs to be crisp.)
   */
  outlineCountries?: boolean;
  year: number;
  theme: Theme;
  /** Pixels of map the panels cover, so a selection lands in the clear part. */
  padding: () => maplibregl.PaddingOptions;
  /** For the zoom buttons, which live with the other floating controls. */
  mapRef: MutableRefObject<maplibregl.Map | null>;
}

const NOTHING: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

/** Zoom about the middle of the uncovered map, not of a window half behind panels. */
export function zoomBy(m: maplibregl.Map, by: number, p: maplibregl.PaddingOptions) {
  const [dx, dy] = clearOffset(p);
  const { clientWidth: w, clientHeight: h } = m.getContainer();
  m.easeTo({ zoom: m.getZoom() + by, duration: 300, around: m.unproject([w / 2 + dx, h / 2 + dy]) });
}

/** Offset that puts a point at the middle of the uncovered part of the map. */
function clearOffset(p: maplibregl.PaddingOptions): [number, number] {
  return [(p.left - p.right) / 2, (p.top - p.bottom) / 2];
}

/**
 * Area-proportional radius against a scale shared by every mode and year.
 *
 * Area, not radius, tracks the value — doubling the passengers doubles the ink.
 * `max` is the dataset-wide ceiling (see `Data.scaleMax`), so an airport and a
 * country carrying the same traffic draw the same circle and playback shows
 * real growth instead of a constantly renormalised picture.
 *
 * Below DOT_R the honest answer is a point. A 200,000-passenger strip against a
 * billion-passenger ceiling works out under a pixel; letting the formula run
 * would either hide it or, with a floor added to the radius, inflate it into a
 * blob that overstates it by orders of magnitude. A dot says "here, but too
 * small to size" and stops pretending to be a measurement.
 */
const DOT_R = 1.6;

/**
 * MAX_R is set against the dataset ceiling (the US, ~2.0bn passenger movements)
 * so that the busiest *airport* still draws at roughly the size it did under the
 * old per-view scale — anchoring on a country otherwise shrinks every airport by
 * a factor of three. Countries are correspondingly large, which is the point:
 * the US really is nineteen Atlantas.
 *
 * With this ceiling anything under ~130,000 passengers a year falls below DOT_R
 * and becomes a dot.
 */
function radiusFor(value: number, max: number, maxR: number): number {
  if (max <= 0 || value <= 0) return DOT_R;
  const r = maxR * Math.sqrt(value / max);
  return r < DOT_R ? DOT_R : r;
}

function toGeoJSON(entities: Entity[], max: number, maxR: number): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: entities.map((e, i) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [e.lon, e.lat] },
      properties: {
        id: e.id,
        name: e.name,
        sub: e.sub,
        cc: e.cc,
        value: e.value,
        scope: e.scope ?? "",
        yoy: e.yoy ?? "",
        rank: i + 1,
        r: radiusFor(e.value, max, maxR),
      },
    })),
  };
}

export default function MapView(props: Props) {
  const { entities, coverageCountries, mode, selected, shownClasses, scaleMax, theme } = props;
  const { maxRadius = 200, outlineCountries = true, selectedBounds = null, mapRef: map } = props;
  const ref = useRef<HTMLDivElement>(null);
  const ready = useRef(false);
  // Handlers are bound once and the style reloads on a theme change, so both
  // read the current props through this rather than a stale closure.
  const latest = useRef(props);
  latest.current = props;
  // Kept so a theme change, which drops every source, need not fetch again.
  const countries = useRef<GeoJSON.GeoJSON>(NOTHING);
  const outlines = useRef<GeoJSON.GeoJSON>(NOTHING);

  const syncEntities = () => {
    const { entities, scaleMax, maxRadius = 200, mode } = latest.current;
    // Country mode paints the polygons instead of drawing bubbles, so the
    // bubble source is emptied rather than left showing both.
    source("entities")?.setData(toGeoJSON(mode === "country" ? [] : entities, scaleMax, maxRadius));
  };

  // Colour each country by its value, in fixed classes.
  const syncChoropleth = () => {
    const m = map.current!;
    const { entities, mode, theme } = latest.current;
    const on = mode === "country";
    for (const id of ["choropleth", "choropleth-line"]) {
      m.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    }
    if (!on) return;
    const pairs: string[] = [];
    for (const e of entities) {
      let cls = 0;
      while (cls < CHOROPLETH_STOPS.length && e.value >= CHOROPLETH_STOPS[cls]) cls++;
      pairs.push(e.cc, MAP_COLORS[theme].choropleth[cls]);
    }
    m.setPaintProperty(
      "choropleth",
      "fill-color",
      pairs.length ? ["match", ["get", "cc"], ...pairs, "rgba(0,0,0,0)"] : "rgba(0,0,0,0)",
    );
  };

  const syncCoverage = () => {
    const m = map.current!;
    const { coverageCountries, shownClasses, outlineCountries = true } = latest.current;
    for (const cls of CLASSES) {
      const f: maplibregl.FilterSpecification = [
        "in",
        ["get", "cc"],
        ["literal", coverageCountries[cls] ?? []],
      ];
      const on = shownClasses[cls];
      m.setFilter(`coverage-fill-${cls}`, f);
      m.setFilter(`coverage-line-${cls}`, f);
      m.setLayoutProperty(`coverage-fill-${cls}`, "visibility", on ? "visible" : "none");
      m.setLayoutProperty(
        `coverage-line-${cls}`,
        "visibility",
        on && outlineCountries ? "visible" : "none",
      );
    }
  };

  const syncSelected = () => {
    const id = latest.current.selected ?? " ";
    map.current!.setFilter("bubbles-selected", ["==", ["get", "id"], id]);
    map.current!.setFilter("bubbles", ["!=", ["get", "id"], id]);
  };

  function source(id: string) {
    return map.current?.getSource(id) as maplibregl.GeoJSONSource | undefined;
  }

  useEffect(() => {
    if (!ref.current || map.current) return;
    const m = new maplibregl.Map({
      container: ref.current,
      style: STYLES[latest.current.theme],
      center: [10, 25],
      zoom: 1.6,
      minZoom: 1,
      maxZoom: 16,
      attributionControl: { compact: true },
    });
    map.current = m;
    const [dx, dy] = clearOffset(latest.current.padding());
    m.panBy([-dx, -dy], { duration: 0 });

    // OpenFreeMap styles reference a few icons their sprite lacks; stub them silently.
    m.on("styleimagemissing", (e) => {
      if (!m.hasImage(e.id)) m.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) });
    });
    // Start the attribution collapsed to its (i) button, as /london does.
    m.once("load", () =>
      m.getContainer().querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"),
    );

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 10,
      maxWidth: "260px",
    });

    // Fires for the first style and again after every theme change.
    m.on("style.load", () => {
      addLayers(m, MAP_COLORS[latest.current.theme]);
      source("countries")?.setData(countries.current);
      source("outlines")?.setData(outlines.current);
      ready.current = true;
      syncEntities();
      syncChoropleth();
      syncCoverage();
      syncSelected();
    });

    const load = (file: string, into: typeof countries, id: string) =>
      fetch(`${import.meta.env.BASE_URL}data/${file}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!d) return;
          into.current = d;
          source(id)?.setData(d);
        })
        .catch(() => undefined);
    load("countries.geojson", countries, "countries");

    // Outlines are a ~1MB extra; only pull them once someone zooms in far enough.
    let loadedOutlines = false;
    m.on("zoomend", () => {
      if (loadedOutlines || m.getZoom() < OUTLINE_MIN_ZOOM - 1) return;
      loadedOutlines = true;
      load("outlines.json", outlines, "outlines");
    });

    const showPopup = (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f) return;
      m.getCanvas().style.cursor = "pointer";
      const p = f.properties as Record<string, string | number>;
      const { metric, year, unitLabel, periodLabel } = latest.current;
      // In the seats layer everything about this popup differs: the unit is
      // seats not passengers, the period is a month not a year, and the
      // figure may cover only domestic or only international traffic. Saying
      // "passengers in 2025" over an OAG number would be wrong three times.
      const unit = unitLabel ?? metricUnit(metric);
      const period = periodLabel ?? String(year);
      const scope = String(p.scope ?? "");
      const scopeNote =
        scope && scope !== "total"
          ? `<div style="margin-top:3px;font-size:12px;color:var(--warning)">${scope} traffic only</div>`
          : "";
      const yoy = p.yoy === "" || p.yoy == null ? null : Number(p.yoy);
      const yoyNote =
        yoy == null
          ? ""
          : `<span style="color:${
              yoy >= 0 ? "var(--positive)" : "var(--negative-text)"
            };font-weight:600"> ${yoy >= 0 ? "▲" : "▼"}${Math.abs(yoy * 100).toFixed(1)}% YoY</span>`;
      popup
        .setLngLat((f.geometry as GeoJSON.Point).coordinates as [number, number])
        .setHTML(
          `<div style="font-weight:600">${flag(String(p.cc))} ${escapeHtml(String(p.name))}</div>
           <div style="color:var(--ink-secondary);font-size:12px">${escapeHtml(String(p.sub))}</div>
           <div style="margin-top:4px;font-size:12px;color:var(--ink-secondary);font-variant-numeric:tabular-nums">
             <span style="font-size:16px;font-weight:700;color:var(--ink)">${compact(Number(p.value))}</span>
             ${unit} · #${p.rank} · ${escapeHtml(period)}${yoyNote}
           </div>
           ${scopeNote}`,
        )
        .addTo(m);
    };

    // On a touch device the "hover" popup fires on tap and then sits on top
    // of the detail sheet the same tap just opened, covering it.
    const touch = window.matchMedia("(hover: none)").matches;

    for (const layer of BUBBLES) {
      if (!touch) m.on("mousemove", layer, showPopup);
      m.on("mouseleave", layer, () => {
        m.getCanvas().style.cursor = "";
        popup.remove();
      });
    }
    m.on("click", (e) => {
      if (!ready.current) return;
      const { onSelect, onSelectCountry, mode } = latest.current;
      const hit = m.queryRenderedFeatures(e.point, { layers: BUBBLES })[0];
      if (hit) return onSelect(String(hit.properties.id));
      // Tapping bare land opens the country panel only when countries are
      // what is being shown. Doing it from airport mode yanked the view into
      // a different mode on what is usually a misdirected tap.
      if (mode !== "country") return onSelect(null);
      const cc = m.queryRenderedFeatures(e.point, { layers: ["country-hit"] })[0]?.properties.cc;
      if (cc) onSelectCountry(cc as string);
      else onSelect(null);
    });

    return () => {
      m.remove();
      map.current = null;
      ready.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const drawnTheme = useRef(theme);
  useEffect(() => {
    if (drawnTheme.current === theme) return;
    drawnTheme.current = theme;
    ready.current = false;
    map.current?.setStyle(STYLES[theme], { diff: false });
  }, [theme, map]);

  useEffect(() => {
    if (!ready.current) return;
    syncEntities();
    syncChoropleth();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entities, scaleMax, maxRadius, mode]);

  useEffect(() => {
    if (ready.current) syncCoverage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coverageCountries, shownClasses, outlineCountries]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (ready.current) syncSelected();
    const e = selected && entities.find((x) => x.id === selected);
    if (!e) return;
    const p = latest.current.padding();
    // A country is an area, so frame the area. Flying to its centroid at
    // zoom 6.5 put Canada somewhere over Manitoba at street level.
    if (mode === "country" && selectedBounds) {
      const [w, s, east, n] = selectedBounds;
      m.fitBounds([[w, s], [east, n]], { padding: p, duration: 900, maxZoom: 6, essential: true });
      return;
    }
    m.flyTo({
      center: [e.lon, e.lat],
      zoom: Math.max(m.getZoom(), 6.5),
      offset: clearOffset(p),
      duration: 900,
      essential: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, entities, mode, selectedBounds]);

  return <div ref={ref} className="map" aria-label="World map of airport traffic" />;
}

const BUBBLES = ["bubbles", "bubbles-selected"];

/**
 * Our sources and layers over whichever basemap just loaded.
 *
 * Areas go under the basemap's labels so countries stay named through the tint;
 * circles go over everything. "Under the labels" means after the last layer
 * that is not a label: some OpenFreeMap styles interleave symbols early, and
 * "before the first symbol" would bury the tint under roads and water.
 */
function addLayers(m: maplibregl.Map, c: MapColors) {
  const base = m.getStyle().layers;
  let at = base.length;
  while (at > 0 && base[at - 1].type === "symbol") at--;
  const labels = base[at]?.id;
  if (c.labelOpacity < 1) {
    for (const l of base) {
      if (l.type === "symbol") m.setPaintProperty(l.id, "text-opacity", c.labelOpacity);
    }
  }

  m.addSource("countries", { type: "geojson", data: NOTHING });
  m.addSource("outlines", { type: "geojson", data: NOTHING });
  m.addSource("entities", { type: "geojson", data: NOTHING });

  // Coverage overlay, under everything else: a tint plus a border marking
  // the countries whose data is complete enough to aggregate. Filtered to
  // nothing until the year's qualifying set arrives.
  for (const cls of CLASSES) {
    m.addLayer(
      {
        id: `coverage-fill-${cls}`,
        type: "fill",
        source: "countries",
        filter: ["in", ["get", "cc"], ["literal", []]],
        paint: { "fill-color": c.coverage[cls], "fill-opacity": c.coverageOpacity },
      },
      labels,
    );
  }
  // Values are joined per-render through a feature-state-free `match`
  // expression, because the country polygons are a static file with no ids to
  // attach state to.
  m.addLayer(
    {
      id: "choropleth",
      type: "fill",
      source: "countries",
      layout: { visibility: "none" },
      paint: { "fill-color": "rgba(0,0,0,0)", "fill-opacity": 0.88 },
    },
    labels,
  );
  m.addLayer(
    {
      id: "choropleth-line",
      type: "line",
      source: "countries",
      layout: { visibility: "none" },
      paint: { "line-color": c.choroplethLine, "line-width": 0.5, "line-opacity": 0.8 },
    },
    labels,
  );
  // Transparent, unfiltered: the tinted layer only covers countries with
  // good data, but clicking any country should still select it.
  m.addLayer(
    {
      id: "country-hit",
      type: "fill",
      source: "countries",
      paint: { "fill-color": "#000000", "fill-opacity": 0 },
    },
    labels,
  );
  for (const cls of CLASSES) {
    m.addLayer(
      {
        id: `coverage-line-${cls}`,
        type: "line",
        source: "countries",
        filter: ["in", ["get", "cc"], ["literal", []]],
        paint: {
          "line-color": c.coverage[cls],
          "line-width": ["interpolate", ["linear"], ["zoom"], 1, 0.9, 6, 1.8],
          "line-opacity": 0.75,
        },
      },
      labels,
    );
  }

  m.addLayer({
    id: "outline-fill",
    type: "fill",
    source: "outlines",
    minzoom: OUTLINE_MIN_ZOOM,
    paint: {
      "fill-color": c.bubble.fill,
      "fill-opacity": ["interpolate", ["linear"], ["zoom"], OUTLINE_MIN_ZOOM, 0, 12.5, 0.14],
    },
  });
  m.addLayer({
    id: "outline-line",
    type: "line",
    source: "outlines",
    minzoom: OUTLINE_MIN_ZOOM,
    paint: {
      "line-color": c.bubble.fill,
      "line-width": 1,
      "line-opacity": ["interpolate", ["linear"], ["zoom"], OUTLINE_MIN_ZOOM, 0, 12.5, 0.6],
    },
  });

  m.addLayer({
    id: "bubbles",
    type: "circle",
    source: "entities",
    paint: {
      "circle-radius": ZOOM_SCALED_RADIUS,
      "circle-color": byScope(c, "fill"),
      // Dense regions (Europe, the US eastern seaboard) stack hundreds of
      // circles; a low fill with a crisper edge keeps individual airports
      // readable instead of merging into one blob.
      "circle-opacity": FADE_FOR_OUTLINE(c.bubble.opacity),
      "circle-stroke-color": byScope(c, "stroke"),
      "circle-stroke-width": 0.8,
      "circle-stroke-opacity": FADE_FOR_OUTLINE(c.bubble.strokeOpacity),
      "circle-pitch-alignment": "map",
    },
  });
  m.addLayer({
    id: "bubbles-selected",
    type: "circle",
    source: "entities",
    filter: ["==", ["get", "id"], " "],
    paint: {
      "circle-radius": ZOOM_SCALED_RADIUS,
      "circle-color": c.selected.fill,
      "circle-opacity": FADE_FOR_OUTLINE(0.5),
      "circle-stroke-color": c.selected.stroke,
      "circle-stroke-width": 2,
      "circle-stroke-opacity": FADE_FOR_OUTLINE(1),
    },
  });
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
}
