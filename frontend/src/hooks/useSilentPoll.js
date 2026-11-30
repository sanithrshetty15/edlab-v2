import { useEffect, useRef, useState } from "react";

// Silent polling: runs `fetcher` every `intervalMs` while the tab is visible.
// - Pauses while document.visibilityState is "hidden" and refreshes at once on return.
// - Backs off 3 s, 6 s, 12 s (then stays at 12 s) after consecutive failures, and recovers
//   on the next success.
// - Never toggles a loading flag after the first load, so the UI does not flash.
// - Aborts an in-flight request on unmount or when `enabled`/`deps` change.
export const POLL_BACKOFF_MS = [3000, 6000, 12000];

export function useSilentPoll(fetcher, { enabled = true, intervalMs = 4000, deps = [], onData } = {}) {
  const [state, setState] = useState({
    status: "idle", // idle | live | reconnecting
    lastUpdated: null,
    error: null,
    failures: 0,
  });
  const fetcherRef = useRef(fetcher);
  const onDataRef = useRef(onData);
  useEffect(() => {
    fetcherRef.current = fetcher;
    onDataRef.current = onData;
  });

  useEffect(() => {
    if (!enabled) return undefined;
    let stopped = false;
    let timer = null;
    let controller = null;
    let failures = 0;

    const clear = () => {
      if (timer) window.clearTimeout(timer);
      timer = null;
    };

    const schedule = (delay) => {
      clear();
      if (stopped) return;
      timer = window.setTimeout(run, delay);
    };

    const run = async () => {
      clear();
      if (stopped) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        // Paused; resumed by the visibilitychange listener.
        return;
      }
      controller?.abort();
      controller = new AbortController();
      try {
        const result = await fetcherRef.current(controller.signal);
        if (stopped) return;
        failures = 0;
        onDataRef.current?.(result);
        setState({ status: "live", lastUpdated: new Date(), error: null, failures: 0 });
        schedule(intervalMs);
      } catch (error) {
        if (stopped || error?.code === "aborted" || error?.name === "AbortError") return;
        failures += 1;
        const backoff = POLL_BACKOFF_MS[Math.min(failures - 1, POLL_BACKOFF_MS.length - 1)];
        setState((current) => ({ ...current, status: "reconnecting", error, failures }));
        schedule(Math.max(backoff, intervalMs));
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        run();
      } else {
        clear();
        controller?.abort();
      }
    };

    run();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      clear();
      controller?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, intervalMs, ...deps]);

  return state;
}
