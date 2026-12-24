import type { Metric } from "./data";

/** Compact stat formatting: 92.3M, 1.24B, 47.8k. */
export function compact(n: number | null | undefined, digits = 1): string {
  if (n == null || !isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${(n / 1e9).toFixed(digits)}B`;
  if (abs >= 1e6) return `${(n / 1e6).toFixed(digits)}M`;
  if (abs >= 1e3) return `${(n / 1e3).toFixed(abs >= 1e5 ? 0 : digits)}k`;
  return `${Math.round(n)}`;
}

export function full(n: number | null | undefined): string {
  if (n == null || !isFinite(n)) return "—";
  return Math.round(n).toLocaleString("en-US");
}

export function metricUnit(m: Metric): string {
  return m === "cargo" ? "t" : m === "movements" ? "moves" : "pax";
}

export function pct(delta: number | null): string {
  if (delta == null || !isFinite(delta)) return "—";
  const s = delta > 0 ? "+" : "";
  return `${s}${(delta * 100).toFixed(1)}%`;
}

/** ISO 3166-1 alpha-2 to the regional-indicator flag emoji. */
export function flag(cc: string): string {
  if (!cc || cc.length !== 2) return "🏳";
  const base = 0x1f1e6;
  const A = "A".charCodeAt(0);
  const up = cc.toUpperCase();
  return String.fromCodePoint(base + up.charCodeAt(0) - A, base + up.charCodeAt(1) - A);
}
