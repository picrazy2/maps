import { useSyncExternalStore } from "react";
import type { CoverageClass } from "./data";

export type Theme = "light" | "dark";

const media = window.matchMedia("(prefers-color-scheme: dark)");
const read = (): Theme => (media.matches ? "dark" : "light");

/** Follows the OS, and keeps the attribute the shared stylesheet keys off. */
export function useTheme(): Theme {
  return useSyncExternalStore((notify) => {
    const on = () => {
      document.documentElement.dataset.theme = read();
      notify();
    };
    media.addEventListener("change", on);
    return () => media.removeEventListener("change", on);
  }, read);
}

export interface MapColors {
  /** Circles and airport footprints. */
  bubble: { fill: string; stroke: string; opacity: number; strokeOpacity: number };
  international: { fill: string; stroke: string };
  domestic: { fill: string; stroke: string };
  selected: { fill: string; stroke: string };
  /**
   * One colour per coverage class. Teal reads as clearly different rather than
   * "slightly worse amber", because the class it marks is a different statement
   * about the data, not a weaker one.
   */
  coverage: Record<CoverageClass, string>;
  coverageOpacity: number;
  /**
   * Choropleth steps, lowest first. The low end recedes towards the basemap in
   * each theme, so light runs pale to deep and dark runs deep to pale. Neither
   * goes all the way: the basemap's labels sit on top and have to stay legible.
   */
  choropleth: string[];
  choroplethLine: string;
  /** Positron's bold black country names would otherwise outrank the data. */
  labelOpacity: number;
}

/**
 * Colours MapLibre draws with, which cannot be CSS variables. The map and its
 * key both read from here, so the key can't drift from what it explains.
 */
export const MAP_COLORS: Record<Theme, MapColors> = {
  light: {
    bubble: { fill: "#0a84ff", stroke: "#0060df", opacity: 0.24, strokeOpacity: 0.6 },
    international: { fill: "#7a5af0", stroke: "#5233c9" },
    domestic: { fill: "#e0458a", stroke: "#b32467" },
    selected: { fill: "#ff9f0a", stroke: "#b85c00" },
    coverage: { full: "#c56a00", traffic: "#00857a" },
    coverageOpacity: 0.12,
    choropleth: ["#e4f0fd", "#c9e0fa", "#abcff7", "#8bbcf3", "#6aa8ee", "#4b94e6", "#2f80da", "#1f6bc2"],
    choroplethLine: "#ffffff",
    labelOpacity: 0.65,
  },
  dark: {
    bubble: { fill: "#5baaff", stroke: "#a9d2ff", opacity: 0.26, strokeOpacity: 0.6 },
    international: { fill: "#a596ff", stroke: "#cfc6ff" },
    domestic: { fill: "#ff8fb8", stroke: "#ffc6da" },
    selected: { fill: "#ffb340", stroke: "#ffd79a" },
    coverage: { full: "#ffc061", traffic: "#4fd1c5" },
    coverageOpacity: 0.12,
    choropleth: ["#1a2b47", "#1d3f6b", "#23568a", "#2b6daa", "#3584c8", "#4a9be0", "#6bb2ee", "#93cbf5"],
    choroplethLine: "#0b1220",
    labelOpacity: 1,
  },
};
