import type { ReactNode } from "react";
import type { CoverageClass } from "@/lib/data";
import type { MapColors } from "@/lib/theme";
import { compact } from "@/lib/format";
import { CHOROPLETH_STOPS } from "@/map/MapView";

export interface LegendProps {
  colors: MapColors;
  counts: Record<CoverageClass, number>;
  shown: Record<CoverageClass, boolean>;
  onToggle: (cls: CoverageClass) => void;
  /** Dataset-wide value ceiling the circle areas are scaled against. */
  scaleMax: number;
  /** Pixel radius that ceiling draws at; must match the map's. */
  maxRadius: number;
  /** Largest value currently drawn, which is what the marks are chosen around. */
  topValue?: number;
  /** Seats layer: the circle colours carry meaning, so they are keyed too. */
  scopes: boolean;
  /** Country mode: the choropleth classes, shown instead of circle sizes. */
  choropleth: boolean;
  /** Unit label for the current metric ("pax", "tonnes", …). */
  unit: string;
  /** Overrides for the class names, since the tint means something different
   *  in the seats layer (where it marks OAG's market pages). */
  labels: Record<CoverageClass, string>;
  hints?: Record<CoverageClass, string>;
  /** Heading above the class rows. */
  heading: string;
}

/**
 * Three reference circles, drawn exactly as the map draws them, so a circle can
 * be read rather than only compared.
 *
 * Derived from the largest value **actually on the map**, not from the scale's
 * ceiling. The ceiling is a country total — around 2 billion — so marks taken
 * from it drew a 1bn circle 141px across in a panel meant to be read at a
 * glance, while the biggest thing on screen in airport mode is Atlanta at 106M.
 * Hard-coded marks were the other failed attempt: they broke the moment the
 * seats layer arrived with a maximum near 5M.
 */
function sizeMarks(scaleMax: number): number[] {
  const round = (v: number) => {
    const mag = Math.pow(10, Math.floor(Math.log10(Math.max(v, 1))));
    return Math.max(1, Math.round(v / mag)) * mag;
  };
  return [round(scaleMax * 0.5), round(scaleMax * 0.12), round(scaleMax * 0.025)];
}

const CLASSES: CoverageClass[] = ["full", "traffic"];

const HINT: Record<CoverageClass, string> = {
  full: "Both the country total and the airports on the map are complete.",
  traffic:
    "The country total is complete, but the agency publishes only its larger airports — trust the total, not the dots.",
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-3 border-t border-separator pt-2.5">
      <div className="eyebrow mb-2">{title}</div>
      {children}
    </div>
  );
}

/**
 * The map key, and the control for it.
 *
 * This replaces a single unlabelled toggle that turned "the overlay" on and off.
 * That button had to be discovered, and once found it said nothing about what
 * the tint meant. A legend has to be on screen anyway to explain two colours,
 * so it is the switch: clicking a row hides that class, and the row dims to
 * show it is off. One control, and it explains itself.
 */
export default function CoverageLegend({
  colors,
  counts,
  shown,
  onToggle,
  scaleMax,
  maxRadius,
  topValue,
  scopes,
  choropleth,
  unit,
  labels,
  hints = HINT,
  heading,
}: LegendProps) {
  const marks = sizeMarks(topValue && topValue > 0 ? topValue : scaleMax);
  // Mirrors MapView.radiusFor. Kept in step by using the same ceiling.
  const radius = (v: number) => Math.max(1.6, maxRadius * Math.sqrt(v / (scaleMax || 1)));
  const tint = (c: string, on: boolean) => ({
    borderColor: c,
    background: on ? `color-mix(in srgb, ${c} 22%, transparent)` : "transparent",
  });
  return (
    <div>
      <div className="eyebrow mb-1">{heading}</div>
      {CLASSES.map((cls) => (
        <button
          key={cls}
          onClick={() => onToggle(cls)}
          title={hints[cls]}
          aria-pressed={shown[cls]}
          className={`flex w-full items-center gap-2 rounded-md py-1 text-left text-label transition-opacity ${
            shown[cls] ? "" : "opacity-50"
          }`}
        >
          <span
            className="h-[16px] w-[16px] shrink-0 rounded-[5px] border-2"
            style={tint(colors.coverage[cls], shown[cls])}
          />
          <span>{labels[cls]}</span>
          <span className="tnum ml-auto pl-2 text-caption text-ink-secondary">{counts[cls]}</span>
        </button>
      ))}

      {choropleth ? (
        <Section title={unit[0].toUpperCase() + unit.slice(1)}>
          <div className="flex overflow-hidden rounded-[3px]">
            {colors.choropleth.map((c) => (
              <span key={c} className="h-3 flex-1" style={{ background: c }} />
            ))}
          </div>
          <div className="tnum mt-1 flex justify-between text-tiny text-ink-secondary">
            <span>0</span>
            {CHOROPLETH_STOPS.filter((_, i) => i % 2 === 1).map((v) => (
              <span key={v}>{compact(v, 0)}</span>
            ))}
            <span>+</span>
          </div>
        </Section>
      ) : (
        <Section title="Circle size">
          <div className="flex items-end gap-3">
            {marks.map((v) => (
              <div key={v} className="flex flex-col items-center gap-1">
                <svg
                  aria-hidden
                  width={radius(v) * 2 + 2}
                  height={radius(v) * 2 + 2}
                  className="block overflow-visible"
                >
                  <circle
                    cx="50%"
                    cy="50%"
                    r={radius(v)}
                    fill={colors.bubble.fill}
                    fillOpacity={colors.bubble.opacity}
                    stroke={colors.bubble.stroke}
                    strokeOpacity={colors.bubble.strokeOpacity}
                    strokeWidth={0.8}
                  />
                </svg>
                <span className="tnum text-tiny text-ink-secondary">{compact(v)}</span>
              </div>
            ))}
          </div>
          <div className="mt-1 text-tiny text-ink-secondary">Area ∝ {unit}.</div>
        </Section>
      )}

      {scopes && !choropleth && (
        <Section title="Circle colour">
          {[
            { label: "All traffic", color: colors.bubble },
            { label: "International only", color: colors.international },
            { label: "Domestic only", color: colors.domestic },
          ].map((k) => (
            <div key={k.label} className="flex items-center gap-2 py-0.5 text-caption">
              <span
                className="h-3 w-3 shrink-0 rounded-full border"
                style={tint(k.color.stroke, true)}
              />
              <span>{k.label}</span>
            </div>
          ))}
        </Section>
      )}
    </div>
  );
}
