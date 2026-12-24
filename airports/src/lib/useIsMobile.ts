import { useSyncExternalStore } from "react";

// The same breakpoint the shared stylesheet turns the sheet into a sidebar at.
const media = window.matchMedia("(max-width: 759.98px)");

export function useIsMobile(): boolean {
  return useSyncExternalStore(
    (notify) => {
      media.addEventListener("change", notify);
      return () => media.removeEventListener("change", notify);
    },
    () => media.matches,
  );
}
