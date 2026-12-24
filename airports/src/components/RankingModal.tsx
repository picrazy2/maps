import { useMemo, useState } from "react";
import type { Entity, Mode } from "@/lib/data";
import { compact, flag } from "@/lib/format";
import { CloseButton, Delta, Dialog, Icon, RankDelta } from "@/components/ui";

interface Props {
  entities: Entity[];
  prev: Entity[];
  mode: Mode;
  periodLabel: string;
  showDeltas: boolean;
  selected: string | null;
  onSelect: (id: string) => void;
  onClose: () => void;
}

/**
 * The full ranking, on a desktop screen, in as many columns as fit.
 *
 * The sidebar is 384px wide and shows one airport per row; reading past the
 * first hundred of four and a half thousand means a lot of scrolling through a
 * narrow slot. A modal has the whole window: at 1600px that is four columns and
 * roughly sixty rows visible at once, which is the difference between browsing
 * a list and searching one.
 */
export default function RankingModal({
  entities,
  prev,
  mode,
  periodLabel,
  showDeltas,
  selected,
  onSelect,
  onClose,
}: Props) {
  const [q, setQ] = useState("");

  // Rank by position, computed once. Calling entities.indexOf(e) inside the
  // row map is O(n²), which on four and a half thousand airports is ten million
  // comparisons every render.
  const rankOf = useMemo(() => {
    const m = new Map<string, number>();
    entities.forEach((e, i) => m.set(e.id, i + 1));
    return m;
  }, [entities]);

  const prevIndex = useMemo(() => {
    const m = new Map<string, { rank: number; value: number }>();
    prev.forEach((e, i) => m.set(e.id, { rank: i + 1, value: e.value }));
    return m;
  }, [prev]);

  // Searching inside the modal filters the rows on screen without touching the
  // map's own filter — this is a reading tool, not a second control surface.
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return entities;
    return entities.filter(
      (e) =>
        e.name.toLowerCase().includes(s) ||
        e.id.toLowerCase().includes(s) ||
        (e.sub ?? "").toLowerCase().includes(s),
    );
  }, [entities, q]);

  const noun = mode === "country" ? "countries" : mode === "city" ? "cities" : "airports";

  return (
    <Dialog label={`All ${noun}`} onClose={onClose} maxWidth={1500}>
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 px-5 pb-3 pt-4">
          <span className="text-title">
            All {noun} · {periodLabel}
          </span>
          <span className="tnum text-caption text-ink-secondary">
            {shown.length.toLocaleString()}
            {shown.length !== entities.length && ` of ${entities.length.toLocaleString()}`}
          </span>
          <label className="search compact ml-auto !flex-none">
            <Icon name="search" size={18} />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filter this list…"
              aria-label="Filter this list"
            />
          </label>
          <CloseButton onClick={onClose} />
        </div>

        {/* CSS columns rather than a grid: rows keep their natural height and
            the browser balances them, so the column count follows the window
            without a resize observer. */}
        <div
          className="min-h-0 flex-1 overflow-y-auto border-t border-separator px-3 py-2"
          style={{ columnWidth: 330, columnGap: 18 }}
        >
          {shown.map((e) => {
            const p = prevIndex.get(e.id);
            const rank = rankOf.get(e.id) ?? 0;
            const rankChange = p ? p.rank - rank : null;
            const pct = p && p.value > 0 ? e.value / p.value - 1 : null;
            const isSel = e.id === selected;
            return (
              <button
                key={e.id}
                onClick={() => {
                  onSelect(e.id);
                  onClose();
                }}
                aria-pressed={isSel}
                className="rank-row rounded-md"
                style={{ breakInside: "avoid" }}
              >
                <span className="tnum w-9 shrink-0 text-right text-caption text-ink-secondary">
                  {rank}
                </span>
                {showDeltas && (
                  <span className="flex w-8 shrink-0 justify-center whitespace-nowrap">
                    <RankDelta change={rankChange} />
                  </span>
                )}
                <span className="shrink-0">{flag(e.cc)}</span>
                <span className="min-w-0 flex-1 truncate text-caption text-ink">{e.name}</span>
                <span className="tnum shrink-0 text-caption font-semibold text-ink">
                  {compact(e.value)}
                </span>
                {showDeltas && (
                  <span className="w-[56px] shrink-0 text-right">
                    <Delta v={pct} />
                  </span>
                )}
              </button>
            );
          })}
          {!shown.length && (
            <div className="px-2 py-6 text-caption text-ink-secondary">
              Nothing matches “{q}”.
            </div>
          )}
        </div>
    </Dialog>
  );
}
