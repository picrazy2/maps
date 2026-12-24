import type { Config } from "tailwindcss";

const SYSTEM =
  '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Inter", system-ui, "Segoe UI", Roboto, sans-serif';

// Names map to the tokens in public/london/styles.css, plus the few extra ones
// in src/index.css. Components reference these names, never raw colours, which
// is what makes light and dark work without a variant on every class.
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        surface: { 1: "var(--surface-1)", 2: "var(--surface-2)", 3: "var(--surface-3)" },
        card: "var(--card)",
        field: "var(--field)",
        hover: "var(--hover)",
        separator: "var(--separator)",
        ink: { DEFAULT: "var(--ink)", secondary: "var(--ink-secondary)", faint: "var(--ink-faint)" },
        accent: { DEFAULT: "var(--accent)", soft: "var(--accent-soft)", ink: "var(--accent-text)" },
        positive: "var(--positive)",
        warning: "var(--warning)",
        negative: "var(--negative-text)",
      },
      borderRadius: {
        sm: "6px",
        md: "var(--r-xs)",
        lg: "var(--r-sm)",
        xl: "var(--r-md)",
      },
      fontFamily: { sans: SYSTEM },
      fontSize: {
        title: ["1.25rem", { lineHeight: "1.2", fontWeight: "700" }],
        body: ["0.9375rem", { lineHeight: "1.5" }],
        label: ["0.875rem", { lineHeight: "1.4", fontWeight: "500" }],
        caption: ["0.8125rem", { lineHeight: "1.4" }],
        tiny: ["0.6875rem", { lineHeight: "1.35" }],
      },
    },
  },
  plugins: [],
} satisfies Config;
