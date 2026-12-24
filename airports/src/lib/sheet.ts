/**
 * The detented sheet from public/london/sheet.js, typed. Phones get three
 * detents (peek, half, full); on wide screens the same element is a floating
 * sidebar card and none of this applies.
 *
 * Touch events rather than pointer events: when the sheet is full its body
 * scrolls natively, and we need preventDefault() on touchmove to take the
 * gesture back for a drag-down once the content is scrolled to the top.
 */
export type Detent = "peek" | "half" | "full";

const WIDE = window.matchMedia("(min-width: 760px)");

// env(safe-area-inset-bottom) can't be read from JS directly; measure a probe.
let probe: HTMLDivElement | undefined;
function safeBottom(): number {
  if (!probe) {
    probe = document.createElement("div");
    probe.style.cssText =
      "position:fixed;visibility:hidden;pointer-events:none;height:env(safe-area-inset-bottom,0px)";
    document.body.append(probe);
  }
  return probe.offsetHeight;
}

interface Drag {
  x0: number;
  y0: number;
  base: number;
  decided: boolean;
  active: boolean;
  inBody: boolean;
  samples: [number, number][];
}

export class Sheet {
  detent: Detent = "peek";
  private y = 0;
  private drag: Drag | null = null;
  private abort = new AbortController();
  private observer: ResizeObserver;

  constructor(
    private el: HTMLElement,
    private grabber: HTMLElement,
    private head: HTMLElement,
    private body: HTMLElement,
  ) {
    this.bind();
    const refresh = () => this.set(this.detent, false);
    const { signal } = this.abort;
    WIDE.addEventListener("change", refresh, { signal });
    window.addEventListener("resize", refresh, { signal });
    this.observer = new ResizeObserver(() => this.detent === "peek" && refresh());
    this.observer.observe(head);
  }

  destroy() {
    this.abort.abort();
    this.observer.disconnect();
  }

  private get sheetH() {
    return this.el.offsetHeight;
  }

  /** Visible height of the sheet at each detent. */
  heightFor(detent: Detent): number {
    if (WIDE.matches) return 0;
    const peek = Math.min(this.head.offsetHeight + 20 + Math.max(safeBottom(), 10), this.sheetH);
    if (detent === "peek") return peek;
    if (detent === "half") return Math.max(peek, Math.round(window.innerHeight * 0.52));
    return this.sheetH;
  }

  set(detent: Detent, animate = true) {
    this.detent = detent;
    this.el.classList.toggle("is-full", detent === "full");
    this.el.dataset.detent = detent;
    if (WIDE.matches) return;
    this.el.classList.toggle("is-animating", animate);
    this.setY(this.sheetH - this.heightFor(detent));
    if (detent !== "full") this.body.scrollTop = 0;
  }

  private setY(y: number) {
    this.y = y;
    this.el.style.setProperty("--sheet-y", `${y}px`);
  }

  private bind() {
    const { el } = this;
    const { signal } = this.abort;
    el.addEventListener("transitionend", () => el.classList.remove("is-animating"), { signal });

    el.addEventListener(
      "touchstart",
      (e) => {
        if (WIDE.matches || e.touches.length > 1) return;
        const target = e.target as HTMLElement;
        // The year slider and lists that scroll on their own keep their gestures.
        if (target.closest("input[type=range], [data-own-touch]")) return;
        const t = e.touches[0];
        this.drag = {
          x0: t.clientX,
          y0: t.clientY,
          base: this.y,
          decided: false,
          active: false,
          inBody: this.body.contains(target),
          samples: [[t.clientY, e.timeStamp]],
        };
      },
      { passive: true, signal },
    );

    el.addEventListener(
      "touchmove",
      (e) => {
        const d = this.drag;
        if (!d) return;
        const t = e.touches[0];
        const dy = t.clientY - d.y0;
        const dx = t.clientX - d.x0;
        if (!d.decided) {
          // Decide on the very first move: iOS ignores preventDefault once a native
          // scroll has begun, so we can't wait for a distance threshold.
          if (d.inBody && this.detent === "full" && (this.body.scrollTop > 0 || dy < 0)) {
            this.drag = null;
            return;
          }
          e.preventDefault();
          if (Math.hypot(dx, dy) < 6) return;
          d.decided = true;
          if (Math.abs(dx) > Math.abs(dy)) {
            this.drag = null;
            return;
          }
          d.active = true;
          d.y0 = t.clientY;
          el.classList.remove("is-animating");
          (document.activeElement as HTMLElement | null)?.blur?.();
        }
        e.preventDefault();
        const max = this.sheetH - this.heightFor("peek");
        let y = d.base + (t.clientY - d.y0);
        // Rubber-band past the end detents.
        if (y < 0) y = -Math.sqrt(-y) * 3;
        if (y > max) y = max + Math.sqrt(y - max) * 3;
        this.setY(y);
        d.samples.push([t.clientY, e.timeStamp]);
        if (d.samples.length > 5) d.samples.shift();
      },
      { passive: false, signal },
    );

    const end = () => {
      const d = this.drag;
      this.drag = null;
      if (!d?.active) return;
      const a = d.samples[0];
      const b = d.samples[d.samples.length - 1];
      const v = (b[0] - a[0]) / Math.max(1, b[1] - a[1]); // px/ms, + = downward
      const order: Detent[] = ["full", "half", "peek"];
      const ys = order.map((k) => this.sheetH - this.heightFor(k));
      let i: number;
      if (v > 0.45) {
        // A flick goes to the next detent in its direction (ys ascend full to peek).
        i = ys.findIndex((y) => y > this.y + 1);
        if (i < 0) i = 2;
      } else if (v < -0.45) {
        i = 2;
        while (i > 0 && ys[i] >= this.y - 1) i--;
      } else {
        const at = this.y + v * 120;
        i = ys.reduce((bi, y, k) => (Math.abs(y - at) < Math.abs(ys[bi] - at) ? k : bi), 0);
      }
      this.set(order[i]);
    };
    el.addEventListener("touchend", end, { signal });
    el.addEventListener("touchcancel", end, { signal });

    // Grabber tap cycles detents, like the system sheet.
    this.grabber.addEventListener(
      "click",
      () => this.set(this.detent === "peek" ? "half" : this.detent === "half" ? "full" : "peek"),
      { signal },
    );
  }
}
