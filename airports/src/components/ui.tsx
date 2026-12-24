import { ICONS } from "@/lib/icons";
import type { ReactNode } from "react";

/** The canonical multi-option control: pill track with a sliding thumb. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  size = "md",
  className = "",
}: {
  options: readonly { id: T; label: string; title?: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const i = Math.max(0, options.findIndex((o) => o.id === value));
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`segmented ${size === "sm" ? "small" : ""} ${className}`}
    >
      <div
        aria-hidden
        className="segmented-thumb"
        style={{
          width: `calc((100% - ${size === "sm" ? 4 : 6}px) / ${options.length})`,
          transform: `translateX(${i * 100}%)`,
        }}
      />
      {options.map((o) => (
        <button
          key={o.id}
          role="radio"
          aria-checked={o.id === value}
          title={o.title}
          onClick={() => onChange(o.id)}
          style={{ flex: `1 1 ${100 / options.length}%` }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Signed change pill — green for growth, red for decline. */
export function Delta({ v, className = "" }: { v: number | null; className?: string }) {
  if (v == null || !isFinite(v)) return null;
  const color = v >= 0 ? "var(--positive)" : "var(--negative-text)";
  return (
    <span
      className={`tnum inline-flex items-center rounded-full py-[1px] pl-[2px] pr-[6px] text-tiny font-semibold ${className}`}
      style={{ color, background: `color-mix(in srgb, ${color} 11%, transparent)` }}
    >
      <Icon name={v >= 0 ? "up" : "down"} size={12} />
      {Math.abs(v * 100).toFixed(1)}%
    </span>
  );
}

/** Rank movement since the previous year. */
export function RankDelta({ change }: { change: number | null }) {
  if (change == null) return <span className="text-tiny text-ink-secondary">new</span>;
  if (change === 0) return <span className="text-tiny text-ink-faint">—</span>;
  const up = change > 0;
  return (
    <span
      className="tnum inline-flex items-center text-tiny font-semibold"
      style={{ color: up ? "var(--positive)" : "var(--negative-text)" }}
    >
      <Icon name={up ? "up" : "down"} size={11} />
      {Math.abs(change)}
    </span>
  );
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <div className="eyebrow">{children}</div>;
}

/** The round close button from the London place card. */
export function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} className="close" aria-label="Close">
      <Icon name="close" size={18} />
    </button>
  );
}

/** Modal card over a scrim; clicking outside or pressing Close dismisses it. */
export function Dialog({
  label,
  onClose,
  maxWidth,
  children,
}: {
  label: string;
  onClose: () => void;
  maxWidth: number;
  children: ReactNode;
}) {
  return (
    <div
      className="scrim"
      onClick={onClose}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div
        className="glass-thick dialog"
        style={{ maxWidth }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal
        aria-label={label}
        tabIndex={-1}
        // Focus moves in so Escape reaches the handler, unless a field took it.
        ref={(el) => {
          if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
        }}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * A compact select styled like the rest of the chrome.
 *
 * Segmented controls read well in the sidebar but on a phone the mode and
 * metric pills together ran wider than the screen and had to be scrolled
 * sideways to reach "Moves". A dropdown costs one tap and a fixed
 * amount of space.
 */
export function Dropdown<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <label className="capsule relative !px-0">
      <select value={value} onChange={(e) => onChange(e.target.value as T)} aria-label={label}>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon name="chevronDown" size={14} className="pointer-events-none absolute right-2" />
    </label>
  );
}

/** A line icon, drawn from inlined markup so it can never flash as text. */
export function Icon({
  name,
  size = 20,
  className = "",
}: {
  name: string;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`inline-block shrink-0 align-middle ${className}`}
      dangerouslySetInnerHTML={{ __html: ICONS[name] ?? "" }}
    />
  );
}
