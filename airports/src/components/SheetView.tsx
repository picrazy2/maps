import { useLayoutEffect, useRef, type MutableRefObject, type ReactNode } from "react";
import { Sheet } from "@/lib/sheet";

/** The sidebar card on wide screens; the detented bottom sheet on phones. */
export default function SheetView({
  sheetRef,
  head,
  children,
  scrollKey,
}: {
  sheetRef: MutableRefObject<Sheet | null>;
  head: ReactNode;
  children: ReactNode;
  /** Changing this scrolls the body back to the top. */
  scrollKey: string;
}) {
  const el = useRef<HTMLElement>(null);
  const grabber = useRef<HTMLDivElement>(null);
  const headEl = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const s = new Sheet(el.current!, grabber.current!, headEl.current!, body.current!);
    sheetRef.current = s;
    s.set("half", false);
    return () => {
      s.destroy();
      sheetRef.current = null;
    };
  }, [sheetRef]);

  // Braces matter: scrollTo returns a promise in newer browsers, and React would
  // take a returned value for a cleanup function.
  useLayoutEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [scrollKey]);

  return (
    <section ref={el} className="sheet glass-thick" aria-label="Rankings and details">
      <div ref={grabber} className="sheet-grabber" aria-hidden />
      <div ref={headEl} className="sheet-head">
        {head}
      </div>
      <div ref={body} className="sheet-body">
        {children}
      </div>
    </section>
  );
}
