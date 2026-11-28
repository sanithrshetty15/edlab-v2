import { useEffect, useState } from "react";
import { attendanceTerminalsApi } from "../../api/services";
import {
  Alert,
  Badge,
  Spinner,
  EmptyState,
} from "./Ui";
import { ShieldIcon } from "./AppIcons";
import { ThreeDotLoader } from "./ThreeDotLoader";
import { formatRelative } from "../../utils/format";

const TERMINAL_ONLINE_TONE = "success";
const TERMINAL_OFFLINE_TONE = "danger";
const READY_READINESS = new Set(["ready", "waiting_for_finger"]);

export default function ReaderStatusPanel({
  pollingInterval = 5000,
  terminal: providedTerminal = null,
  controlled = false,
}) {
  const [terminals, setTerminals] = useState([]);
  const [terminalError, setTerminalError] = useState(null);
  const [isLoading, setIsLoading] = useState(!controlled);

  useEffect(() => {
    if (controlled) return undefined;
    let cancelled = false;

    const poll = async () => {
      try {
        const result = await attendanceTerminalsApi.list({ limit: 1 });
        if (cancelled) return;
        setTerminals(result.terminals || []);
        setTerminalError(null);
      } catch (error) {
        if (cancelled) return;
        setTerminalError(error);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    poll();
    const timer = window.setInterval(poll, pollingInterval);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [controlled, pollingInterval]);

  if (controlled && !providedTerminal) {
    return (
      <div className="lab-reader-status-panel">
        <div className="lab-reader-status-panel__head">
          <div>
            <strong>Attendance terminal</strong>
            <Badge tone="neutral" dot>Checking</Badge>
          </div>
        </div>
        <div className="lab-reader-status-panel__body">
          <ThreeDotLoader size="sm" label="Looking for the terminal" />
          <p className="lab-reader-status__waiting-message">Looking for the terminal…</p>
        </div>
      </div>
    );
  }

  if (!controlled && terminals.length === 0 && !terminalError && isLoading) {
    return <Spinner />;
  }

  if (!controlled && terminalError) {
    return (
      <Alert tone="danger" title="Terminal status unavailable">
        {terminalError.message || "Could not load terminal status"}
      </Alert>
    );
  }

  if (!controlled && terminals.length === 0) {
    return (
      <EmptyState
        icon={ShieldIcon}
        title="No attendance terminals"
        description="Provision an attendance device with device_type attendance_terminal."
      />
    );
  }

  const terminal = controlled ? providedTerminal : terminals[0];
  const reader = terminal.reader;
  const online = Boolean(terminal.online);
  const readerConnected = reader?.connected;
  const readerAvailable = reader?.available !== false;
  const readerReadiness = reader?.readiness;
  const lastSeen = reader?.last_seen_at;
  const slotsUsed = terminal.slots_used ?? 0;
  const slotCapacity = terminal.slot_capacity ?? 1000;
  const slotsAvailable = Math.max(0, slotCapacity - slotsUsed);

  const isReady = READY_READINESS.has(readerReadiness) && readerAvailable;
  const isOnline = online && readerConnected && isReady;

  const getReaderStatusTone = () => {
    if (!online) return TERMINAL_OFFLINE_TONE;
    if (!readerConnected) return TERMINAL_OFFLINE_TONE;
    if (isReady) return TERMINAL_ONLINE_TONE;
    return "warning";
  };

  const getReaderStatusLabel = () => {
    if (!online) return "Offline";
    if (!readerConnected) return "Reader disconnected";
    if (isReady) return "Reader ready";
    if (readerReadiness === "enrolling") return "Enrolling";
    if (readerReadiness === "not_ready") return "Not ready";
    return readerReadiness || "Unknown";
  };

  const readerTone = getReaderStatusTone();
  const readerLabel = getReaderStatusLabel();

  const readinessClass = isReady ? "lab-reader-status--ready" : "";

  const statusMessage = isOnline
    ? <p className="lab-reader-status__ready-message">Reader is ready, you can register a fingerprint</p>
    : <p className="lab-reader-status__waiting-message">Waiting for the reader</p>;

  return (
    <div className="lab-reader-status-panel">
      <div className="lab-reader-status-panel__head">
        <div>
          <strong>{terminal.name || terminal.device_uid || "Attendance terminal"}</strong>
          <Badge tone={online ? TERMINAL_ONLINE_TONE : TERMINAL_OFFLINE_TONE} dot>
            {online ? "Online" : "Offline"}
          </Badge>
        </div>
        <div>
          <Badge tone={readerTone} className={readinessClass} dot>
            {readerLabel}
          </Badge>
        </div>
      </div>

      <div className="lab-reader-status-panel__body">
        {lastSeen && (
          <div className="lab-reader-status-panel__last-seen">
            <span>Last seen</span>
            <strong>{formatRelative(lastSeen)}</strong>
          </div>
        )}

        <div className="lab-reader-status-panel__slots">
          <span>Slots</span>
          <strong>{slotsAvailable} free of {slotCapacity}</strong>
        </div>
      </div>

      {isOnline && statusMessage}

      {!isOnline && !isLoading && (
        <ThreeDotLoader
          size="sm"
          label="Waiting for the reader"
          className="lab-reader-status__loader"
        />
      )}
    </div>
  );
}


