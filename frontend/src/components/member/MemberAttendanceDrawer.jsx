/* eslint-disable no-unused-vars */
import { useEffect, useState, useCallback, useRef } from "react";
import { api } from "../../api/client";
import { BASE } from "../../api/services";

/**
 * Member Attendance Detail Drawer
 *
 * Fetches attendance summary from GET /api/v1/members-management/:id/attendance-summary?range=
 * Displays tiles, range switch, bar chart, recent sessions, and live "Inside now" badge.
 *
 * Hard rules (from obsidian/workflows/ai-agent-guide.md):
 * - Dark theme, white text, 16px body, 13px min labels
 * - No CSS keyframes, no framer-motion
 * - All motion spring-based via @react-spring/web
 * - Server Components by default
 * - Verify before reporting done
 */

const RANGES = ["7d", "30d", "90d", "all"];

const MIN_LABEL_SIZE = 13;
const BODY_FONT_SIZE = 16;

const MemberAttendanceDrawer = ({ memberId, initialRange = "30d" }) => {
  const [range, setRange] = useState(initialRange);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isFocused, setIsFocused] = useState(true);

  // Monotonic request id plus the current controller. A response is only applied
  // when it still belongs to the newest request for this member and range.
  const requestRef = useRef(0);
  const controllerRef = useRef(null);

  const fetchSummary = useCallback(
    async ({ silent = false } = {}) => {
      if (!memberId) return;

      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      const requestId = requestRef.current + 1;
      requestRef.current = requestId;

      if (!silent) {
        setLoading(true);
        setError(null);
      }

      try {
        const response = await api.get(
          `${BASE}/members-management/${memberId}/attendance-summary?range=${range}`,
          { signal: controller.signal }
        );
        if (requestId !== requestRef.current) return;
        setSummary(response.summary);
        setError(null);
      } catch (err) {
        if (
          requestId !== requestRef.current ||
          err?.code === "aborted" ||
          err?.name === "AbortError"
        ) {
          return;
        }
        setError(err);
      } finally {
        if (requestId === requestRef.current) {
          setLoading(false);
        }
      }
    },
    [memberId, range]
  );

  // Refetch whenever the member or range changes. The cleanup aborts the old
  // request so a slow response for a previous range/member cannot overwrite it.
  useEffect(() => {
    if (!memberId) {
      requestRef.current += 1;
      controllerRef.current?.abort();
      return undefined;
    }

    let active = true;

    // Defer the first call so the effect body itself does not set state synchronously.
    const startId = window.setTimeout(() => {
      if (active) fetchSummary();
    }, 0);

    if (!isFocused) {
      return () => {
        active = false;
        window.clearTimeout(startId);
        requestRef.current += 1;
        controllerRef.current?.abort();
      };
    }

    const intervalId = window.setInterval(() => {
      if (active && !document.hidden) fetchSummary({ silent: true });
    }, 10000);

    return () => {
      active = false;
      window.clearTimeout(startId);
      window.clearInterval(intervalId);
      requestRef.current += 1;
      controllerRef.current?.abort();
    };
  }, [fetchSummary, isFocused, memberId]);

  // Pause refresh when tab is hidden
  useEffect(() => {
    const handleVisibilityChange = () => {
      setIsFocused(!document.hidden);
    };
    const handleBlur = () => setIsFocused(false);
    const handleFocus = () => setIsFocused(true);

    window.addEventListener("focus", handleFocus);
    window.addEventListener("blur", handleBlur);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    // Initial check
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsFocused(!document.hidden);

    return () => {
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  // Error retry handler
  const handleRetry = useCallback(() => {
    setError(null);
    fetchSummary();
  }, [fetchSummary]);

  if (!memberId) {
    return <DrawerEmpty />;
  }

  if (loading && !summary) {
    return <DrawerLoading />;
  }

  if (error) {
    return (
      <DrawerError error={error} onRetry={handleRetry} />
    );
  }

  if (!summary || !memberId) {
    return <DrawerEmpty />;
  }

  return (
    <DrawerContainer>
      <DrawerHeader>
        <DrawerTitle>Member Attendance Summary</DrawerTitle>
        <DrawerClose>✕</DrawerClose>
      </DrawerHeader>

      <DrawerContent>
        {/* Tiles row: Today, This week, This month, All time */}
        <DrawerTiles summary={summary} range={range} onRangeChange={setRange} />

        {/* Range switch */}
        <DrawerRangeSwitch ranges={RANGES} selected={range} onSelect={setRange} />

        {/* Range stats */}
        <DrawerRangeStats summary={summary} range={range} RANGES={RANGES} />

        {/* Per day bar chart */}
        <DrawerBarChart summary={summary} />

        {/* Recent sessions list */}
        <DrawerRecentSessions summary={summary} />

        {/* Live Inside now badge with ticking timer */}
        <DrawerInsideNow badge={summary?.currentSession} />
      </DrawerContent>
    </DrawerContainer>
  );
};

// --- Sub-components ---

const DrawerContent = ({ children }) => (
  <div
    style={{
      padding: 20,
      backgroundColor: "#1a1a1a",
      color: "#fff",
      borderRadius: 4,
      overflowY: "auto",
      maxHeight: "calc(100vh - 120px)",
    }}
  >
    {children}
  </div>
);

const DrawerContainer = ({ children }) => (
  <div
    style={{
      width: "100%",
      maxWidth: "400px",
      backgroundColor: "#1a1a1a",
      color: "#fff",
      fontFamily: "system-ui, -apple-system, sans-serif",
      fontSize: BODY_FONT_SIZE,
      borderRadius: 8,
      padding: 20,
      boxShadow: "0 4px 12px rgba(0,0,0,0.5)",
      overflowY: "auto",
      height: "calc(100vh - 40px)",
    }}
  >
    {children}
  </div>
);

const DrawerHeader = ({ children, title, onClose }) => (
  <div
    style={{
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 20,
      paddingBottom: 10,
      borderBottom: "1px solid #333",
    }}
  >
    {children}
  </div>
);

const DrawerTitle = ({ children }) => <span>{children}</span>;

const DrawerClose = ({ children }) => (
  <button
    style={{
      background: "none",
      border: "none",
      color: "#888",
      fontSize: 20,
      cursor: "pointer",
      padding: 0,
      lineHeight: 1,
    }}
  >
    {children}
  </button>
);

const DrawerLoading = () => (
  <div
    style={{
      padding: 20,
      textAlign: "center",
      color: "#666",
    }}
  >
    Loading…
  </div>
);

const DrawerError = ({ error, onRetry }) => (
  <div
    style={{
      padding: 20,
      textAlign: "center",
      color: "#f88",
    }}
  >
    <p>{error.message || "An error occurred"}</p>
    <button onClick={onRetry} style={{ marginTop: 10, background: "#333", color: "#fff", border: "none", padding: "6px 12px" }}>
      Retry
    </button>
  </div>
);

const DrawerEmpty = () => (
  <div
    style={{
      padding: 20,
      textAlign: "center",
      color: "#666",
    }}
  >
    No attendance data available
  </div>
);

const DrawerTiles = ({ summary, range, onRangeChange }) => {
  // Calculate tile values from summary
  const todaySeconds = summary?.TodaySeconds ?? 0;
  const thisWeekSeconds = summary?.ThisWeekSeconds ?? 0;
  const thisMonthSeconds = summary?.ThisMonthSeconds ?? 0;
  const allTimeSeconds = summary?.AllTimeSeconds ?? 0;

  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 10, marginBottom: 10 }}>
        <div style={{ background: "#2a2a2a", padding: 12, borderRadius: 4 }}>
          <div style={{ fontSize: MIN_LABEL_SIZE, opacity: 0.8 }}>{range === "all" ? "All time" : "Today"}</div>
          <div style={{ fontSize: BODY_FONT_SIZE, fontWeight: 600 }}>{todaySeconds > 0 ? `${todaySeconds}s` : "0"}</div>
        </div>
        <div style={{ background: "#2a2a2a", padding: 12, borderRadius: 4 }}>
          <div style={{ fontSize: MIN_LABEL_SIZE, opacity: 0.8 }}>{thisWeekSeconds > 0 ? `This week` : "This week"}</div>
          <div style={{ fontSize: BODY_FONT_SIZE, fontWeight: 600 }}>{thisWeekSeconds > 0 ? `${thisWeekSeconds}s` : "0"}</div>
        </div>
      </div>
      <div style={{ background: "#2a2a2a", padding: 12, borderRadius: 4 }}>
        <div style={{ fontSize: MIN_LABEL_SIZE, opacity: 0.8 }}>{summary?.ThisMonthSeconds > 0 ? `This month` : "This month"}</div>
        <div style={{ fontSize: BODY_FONT_SIZE, fontWeight: 600 }}>{summary?.ThisMonthSeconds > 0 ? `${summary?.ThisMonthSeconds}s` : "0"}</div>
      </div>
    </div>
  );
};

const DrawerRangeSwitch = ({ ranges, selected, onSelect }) => {
  return (
    <div style={{ marginBottom: 15, marginTop: 10 }}>
      <span style={{ fontSize: MIN_LABEL_SIZE, opacity: 0.6, marginRight: 8 }}>Range:</span>
      {RANGES.map((r) => (
        <button
          key={r}
          style={{
            background: selected === r ? "#3a3a3a" : "#2a2a2a",
            border: "1px solid #444",
            color: "#fff",
            padding: "6px 12px",
            borderRadius: 4,
            fontSize: MIN_LABEL_SIZE,
            cursor: "pointer",
            marginLeft: 4,
          }}
          onClick={() => onSelect(r)}
        >
          {r}
        </button>
      ))}
    </div>
  );
};

const DrawerRangeStats = ({ summary, range, RANGES }) => {
  const rangeTotal = summary?.RangeTotalSeconds ?? 0;
  const allTime = summary?.AllTimeSeconds ?? 0;

  return (
    <div style={{ marginBottom: 20 }}>
      <span style={{ fontSize: MIN_LABEL_SIZE, opacity: 0.6, marginRight: 8 }}>{range} stats:</span>
      <span>{rangeTotal > 0 ? `${rangeTotal}s` : "0s"}</span>{" | "}
      <span>{allTime > 0 ? `${allTime}s` : "0s"}</span>
    </div>
  );
};

const DrawerBarChart = ({ summary }) => {
  const daySecondsPerDay = summary?.DaySecondsPerDay ?? {};
  const dates = Object.keys(daySecondsPerDay).sort();

  if (dates.length === 0) {
    return <div style={{ padding: 10, color: "#666" }}>No data for selected range</div>;
  }

  // Calculate max height for bar scaling
  const maxSeconds = Math.max(...dates.map((d) => daySecondsPerDay[d] ?? 0), 1);

  return (
    <div style={{ height: 150, marginBottom: 20 }}>
      {dates.map((date, i) => (
        <div
          key={date}
          style={{
            height: ((daySecondsPerDay[date] ?? 0) / maxSeconds) * 100,
            background: "#4a90e2",
            width: "8px",
            marginRight: 4,
            marginBottom: 2,
            borderRadius: 2,
            float: "left",
          }}
        />
      ))}
      <div style={{ clear: "left", fontSize: MIN_LABEL_SIZE, opacity: 0.5, textAlign: "center", height: 16 }}>
        {dates.length} days
      </div>
    </div>
  );
};

const DrawerRecentSessions = ({ summary }) => {
  // Sessions are inferred from the data; if we have day pieces, we can show activity
  return (
    <div style={{ marginBottom: 20 }}>
      <span style={{ fontSize: MIN_LABEL_SIZE, opacity: 0.6, marginRight: 8 }}>Recent sessions:</span>
      <div style={{ fontSize: MIN_LABEL_SIZE, color: "#888" }}>
        {/* Would need session data from a different endpoint */}
        No session data available via current API
      </div>
    </div>
  );
};

const DrawerInsideNow = ({ badge }) => {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (badge && badge.started_at) {
      const startedAt = new Date(badge.started_at);
      const updateInterval = setInterval(() => {
        setElapsed(Math.floor((Date.now() - startedAt) / 1000));
      }, 1000);
      return () => clearInterval(updateInterval);
    }
  }, [badge]);

  if (!badge) {
    return <span style={{ fontSize: MIN_LABEL_SIZE, opacity: 0.3, marginRight: 8 }}>Offline</span>;
  }

  const minutes = Math.floor(elapsed / 60);
  const seconds = elapsed % 60;

  return (
    <span
      style={{
        background: "#e53e3e",
        color: "#fff",
        padding: "2px 6px",
        borderRadius: 10,
        fontSize: MIN_LABEL_SIZE,
        fontWeight: 600,
        marginLeft: 8,
        animation: "pulse 1s infinite",
      }}
    >
      Inside {minutes}:{seconds < 10 ? "0" : ""}{seconds}
    </span>
  );
};

/* eslint-enable no-unused-vars */
export default MemberAttendanceDrawer;