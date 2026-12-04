import { useCallback, useEffect, useRef, useState } from "react";
import { attendanceTerminalsApi } from "../../../api/services";
import { Alert, AppButton, Field, Select } from "../../../components/app/Ui";
import { ActionButton } from "../../../components/ui/action-button/ActionButton";
import {
  CheckIcon,
  FingerprintIcon,
  RefreshIcon,
  XCircleIcon,
} from "../../../components/app/AppIcons";
import ReaderStatusPanel from "../../../components/app/ReaderStatusPanel";
import { ThreeDotLoader } from "../../../components/app/ThreeDotLoader";

const READY_READINESS = new Set(["ready", "waiting_for_finger"]);
const TERMINAL_STATUSES = new Set(["completed", "failed", "cancelled", "expired"]);
const SESSION_TIMEOUT_MS = 2 * 60 * 1000;
const POLL_INTERVAL_MS = 1000;
const TERMINAL_POLL_MS = 2000;
const FIRST_READING_MS = 600;
const SECOND_READING_MS = 500;

const ERROR_COPY = {
  no_finger: "No finger detected, try again.",
  finger_not_removed: "Lift your finger, then try again.",
  samples_did_not_match: "The two scans did not match, try again.",
  duplicate_fingerprint: "This finger is already registered.",
  capture_failed: "The fingerprint image could not be read. Try again.",
  reader_unavailable: "The fingerprint reader is not responding. Check the terminal.",
  reader_error: "The fingerprint reader is not responding. Check the terminal.",
  slot_occupied: "That fingerprint slot is already in use. Try again.",
  no_free_slot: "The reader has no free fingerprint slots.",
  template_store_failed: "The reader could not save the fingerprint. Try again.",
  backend_finalize_failed: "The fingerprint was captured but could not be saved. Try again.",
  progress_failed: "The terminal lost contact while reporting progress. Try again.",
  storage_unavailable: "The terminal could not store the enrollment. Try again.",
  power_loss_during_enrollment: "The terminal lost power during enrollment. Try again.",
  attendance_enrollment_failed: "The fingerprint could not be registered. Try again.",
  cancelled: "The enrollment was cancelled.",
  expired: "The scan session expired. Try again.",
};

const STATUS_COPY = {
  checking: {
    title: "Checking the reader",
    body: "Waiting for the terminal. Check that it is powered and connected to Wi-Fi.",
  },
  connecting: {
    title: "Connecting to the reader",
    body: "Connecting to the reader, this can take a few seconds.",
  },
  ready: {
    title: "Reader is ready. Place the finger on the sensor.",
    body: null,
  },
  reading: {
    title: "Reading, hold still",
    body: null,
  },
  scan1_done: {
    title: "Scan 1 captured",
    body: "Lift your finger, then place the same finger again.",
  },
  saving: {
    title: "Saving fingerprint",
    body: "This only takes a moment.",
  },
};

function terminalIsReady(terminal) {
  if (!terminal) return false;
  const reader = terminal.reader;
  return Boolean(
    terminal.online &&
      reader?.connected &&
      reader?.available !== false &&
      READY_READINESS.has(reader?.readiness),
  );
}

function failureCopy(session, timedOut) {
  if (timedOut) {
    return {
      title: "Scan timed out",
      message:
        "The scan session timed out after two minutes. The member is still awaiting fingerprint enrollment.",
    };
  }
  if (session?.status === "cancelled") {
    return {
      title: "Enrollment cancelled",
      message: "The member is still awaiting fingerprint enrollment.",
    };
  }
  if (session?.status === "expired") {
    return {
      title: "Session expired",
      message:
        "The scan session expired. The member is still awaiting fingerprint enrollment.",
    };
  }
  const code = session?.error_code || "";
  return {
    title: "Fingerprint not registered",
    message:
      ERROR_COPY[code] ||
      session?.error_message ||
      "The fingerprint could not be registered. Try again.",
  };
}

function derivePhase({ session, timedOut, selectedTerminal, firstReading, secondReading }) {
  if (timedOut) return "failure";
  if (!session) {
    if (!selectedTerminal || !terminalIsReady(selectedTerminal)) return "checking";
    return "connecting";
  }
  if (session.status === "completed") return "success";
  if (TERMINAL_STATUSES.has(session.status)) return "failure";
  if (session.status === "pending") return "connecting";
  if (session.status === "waiting_for_finger") return "ready";
  if (session.status === "finger_detected") {
    return firstReading ? "reading" : "scan1_done";
  }
  if (session.status === "captured") {
    return secondReading ? "reading" : "saving";
  }
  if (session.status === "in_progress") return "connecting";
  return "connecting";
}

function ScanStage({ phase }) {
  const ready = phase === "ready";
  const reading = phase === "reading";
  const captured = phase === "scan1_done";
  const saving = phase === "saving";
  return (
    <div className={`lab-scan__stage is-${phase}`}>
      <div
        className={`lab-scan__fingerprint ${ready ? "is-ready" : ""} ${reading ? "is-reading" : ""} ${captured ? "is-captured" : ""} ${saving ? "is-saving" : ""}`}
      >
        {ready && (
          <>
            <span className="lab-scan__ring" aria-hidden="true" />
            <span className="lab-scan__ring lab-scan__ring--delay" aria-hidden="true" />
          </>
        )}
        <FingerprintIcon className="lab-scan__fingerprint-icon" />
        {reading && <span className="lab-scan__scanline" aria-hidden="true" />}
        {captured && (
          <span className="lab-scan__captured-tick" aria-hidden="true">
            <CheckIcon className="h-6 w-6" />
          </span>
        )}
      </div>
    </div>
  );
}

function ScanStatus({ phase, scanIndex, scanOneDone, pollError }) {
  const copy =
    phase === "ready" && scanIndex === 2
      ? {
          title: "Place the same finger again",
          body: "Use the same finger as the first scan.",
        }
      : STATUS_COPY[phase] || STATUS_COPY.connecting;
  return (
    <div className="lab-scan__status" role="status" aria-live="polite">
      <div className="lab-scan__dots" aria-label={`Scan ${scanIndex} of 2`}>
        <span className={`lab-scan__dot ${scanOneDone || scanIndex === 2 ? "is-done" : "is-active"}`} />
        <span className={`lab-scan__dot ${scanIndex === 2 ? "is-active" : ""}`} />
        <span className="lab-scan__scan-label">Scan {scanIndex} of 2</span>
      </div>
      <h3>{copy.title}</h3>
      {copy.body && <p>{copy.body}</p>}
      {phase === "connecting" && (
        <div className="lab-scan__progress" aria-hidden="true">
          <span />
        </div>
      )}
      {(phase === "checking" || phase === "connecting" || phase === "saving") && (
        <ThreeDotLoader size="sm" label={copy.title} />
      )}
      {pollError && (
        <span className="lab-scan__reconnecting">
          <RefreshIcon className="h-3.5 w-3.5" />
          Reconnecting…
        </span>
      )}
    </div>
  );
}

function FailureState({ session, timedOut, onRetry, onRetrySuccess }) {
  const copy = failureCopy(session, timedOut);
  return (
    <div className="lab-scan__failure" role="alert">
      <span className="lab-scan__failure-icon">
        <XCircleIcon className="h-7 w-7" />
      </span>
      <h3>{copy.title}</h3>
      <p>{copy.message}</p>
      <ActionButton
        variant="filled"
        idleLabel="Try again"
        loadingLabel="Resetting"
        successLabel="Retrying"
        errorLabel="Try again"
        onAction={onRetry}
        onSuccess={onRetrySuccess}
      />
    </div>
  );
}

export default function FingerprintEnrollmentPanel({
  member,
  paused = false,
  onSessionChange,
  onSuccess,
}) {
  const [terminals, setTerminals] = useState([]);
  const [terminalsLoading, setTerminalsLoading] = useState(true);
  const [terminalError, setTerminalError] = useState(null);
  const [selectedTerminalId, setSelectedTerminalId] = useState(null);
  const [session, setSession] = useState(null);
  const [createError, setCreateError] = useState(null);
  const [pollError, setPollError] = useState(null);
  const [timedOut, setTimedOut] = useState(false);
  const [scanOneCaptured, setScanOneCaptured] = useState(false);
  const [scanTwo, setScanTwo] = useState(false);
  const [firstReading, setFirstReading] = useState(false);
  const [secondReading, setSecondReading] = useState(false);
  const [wakeNonce, setWakeNonce] = useState(0);
  const [retryNonce, setRetryNonce] = useState(0);

  const sessionRef = useRef(null);
  const creatingRef = useRef(false);
  const createBlockedRef = useRef(false);
  const startedAtRef = useRef(null);
  const backoffRef = useRef(POLL_INTERVAL_MS);
  const scanOneCapturedRef = useRef(false);
  const scanTwoRef = useRef(false);
  const secondReadingShownRef = useRef(false);
  const successRef = useRef(false);
  const sessionStatusRef = useRef(null);
  const firstReadingTimerRef = useRef(null);
  const secondReadingTimerRef = useRef(null);
  const onSessionChangeRef = useRef(onSessionChange);
  const onSuccessRef = useRef(onSuccess);

  useEffect(() => {
    onSessionChangeRef.current = onSessionChange;
  }, [onSessionChange]);

  useEffect(() => {
    onSuccessRef.current = onSuccess;
  }, [onSuccess]);

  useEffect(() => {
    const handleVisibility = () => {
      if (!document.hidden) setWakeNonce((current) => current + 1);
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, []);

  useEffect(
    () => () => {
      window.clearTimeout(firstReadingTimerRef.current);
      window.clearTimeout(secondReadingTimerRef.current);
    },
    [],
  );

  const handleSession = useCallback((next) => {
    if (!next) return;
    setSession(next);
    sessionRef.current = next;
    sessionStatusRef.current = next.status;
    if (!startedAtRef.current) startedAtRef.current = Date.now();

    if (next.status === "finger_detected" && !scanOneCapturedRef.current) {
      setFirstReading(true);
      window.clearTimeout(firstReadingTimerRef.current);
      firstReadingTimerRef.current = window.setTimeout(() => {
        scanOneCapturedRef.current = true;
        setScanOneCaptured(true);
        setFirstReading(false);
      }, FIRST_READING_MS);
    }

    if (
      next.status === "waiting_for_finger" &&
      scanOneCapturedRef.current &&
      !scanTwoRef.current
    ) {
      scanTwoRef.current = true;
      setScanTwo(true);
    }

    if (next.status === "captured") {
      if (!scanTwoRef.current) {
        scanTwoRef.current = true;
        setScanTwo(true);
      }
      if (!secondReadingShownRef.current) {
        secondReadingShownRef.current = true;
        setSecondReading(true);
        window.clearTimeout(secondReadingTimerRef.current);
        secondReadingTimerRef.current = window.setTimeout(
          () => setSecondReading(false),
          SECOND_READING_MS,
        );
      }
    }
  }, []);

  useEffect(() => {
    onSessionChangeRef.current?.({ terminalId: selectedTerminalId, session });
  }, [selectedTerminalId, session]);

  useEffect(() => {
    if (session?.status !== "completed" || successRef.current) return;
    successRef.current = true;
    onSuccessRef.current?.({
      member: { ...member, status: "active" },
      enrollment: session,
    });
  }, [member, session]);

  useEffect(() => {
    let cancelled = false;
    let timer = null;

    const load = async () => {
      if (document.hidden) {
        timer = window.setTimeout(load, TERMINAL_POLL_MS);
        return;
      }
      try {
        const result = await attendanceTerminalsApi.list();
        if (cancelled) return;
        const list = result?.terminals || [];
        setTerminals(list);
        setTerminalError(null);
        setTerminalsLoading(false);
        setSelectedTerminalId((current) => {
          if (current && list.some((terminal) => terminal.id === current)) return current;
          if (list.length === 1) return list[0].id;
          const ready = list.find(terminalIsReady);
          return ready?.id ?? list[0]?.id ?? null;
        });
      } catch (error) {
        if (cancelled) return;
        setTerminalError(error);
        setTerminalsLoading(false);
      } finally {
        if (!cancelled) {
          timer = window.setTimeout(
            load,
            sessionRef.current ? 5000 : TERMINAL_POLL_MS,
          );
        }
      }
    };

    load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [retryNonce, wakeNonce]);

  const handleCreateSession = useCallback(
    async (terminal) => {
      if (!terminal || creatingRef.current || createBlockedRef.current) return;
      creatingRef.current = true;
      setCreateError(null);
      try {
        const result = await attendanceTerminalsApi.startEnrollment(terminal.id, {
          member_id: member.id,
          operation: "enroll",
        });
        if (result?.enrollment) {
          handleSession(result.enrollment);
        }
      } catch (error) {
        if (error?.status === 409 && /already active/i.test(error?.message || "")) {
          setWakeNonce((current) => current + 1);
        } else {
          createBlockedRef.current = true;
          setCreateError(error);
        }
      } finally {
        creatingRef.current = false;
      }
    },
    [handleSession, member.id],
  );

  useEffect(() => {
    if (session || creatingRef.current || createBlockedRef.current || paused || timedOut) {
      return;
    }
    const terminal = terminals.find((item) => item.id === selectedTerminalId);
    if (!terminal) return;

    const active = terminal.active_session;
    if (active && Number(active.member_id) === Number(member.id)) {
      const timer = window.setTimeout(() => handleSession(active), 0);
      return () => window.clearTimeout(timer);
    }
    if (active) return;
    if (terminal.cleanup_session) return;
    if (!terminalIsReady(terminal)) return;
    const timer = window.setTimeout(() => handleCreateSession(terminal), 0);
    return () => window.clearTimeout(timer);
  }, [
    handleCreateSession,
    handleSession,
    member.id,
    paused,
    selectedTerminalId,
    session,
    terminals,
    timedOut,
  ]);

  useEffect(() => {
    const uid = session?.session_uid;
    if (!uid || !selectedTerminalId || paused) return undefined;
    if (TERMINAL_STATUSES.has(sessionStatusRef.current)) return undefined;

    let cancelled = false;
    let timer = null;

    const schedule = (delay) => {
      if (!cancelled) timer = window.setTimeout(poll, delay);
    };

    const poll = async () => {
      if (cancelled) return;
      if (document.hidden) {
        schedule(POLL_INTERVAL_MS);
        return;
      }
      try {
        const result = await attendanceTerminalsApi.getEnrollment(
          selectedTerminalId,
          uid,
        );
        if (cancelled) return;
        const next = result?.enrollment;
        if (!next) {
          schedule(POLL_INTERVAL_MS);
          return;
        }
        handleSession(next);
        setPollError(null);
        backoffRef.current = POLL_INTERVAL_MS;
        if (!TERMINAL_STATUSES.has(next.status)) schedule(POLL_INTERVAL_MS);
      } catch (error) {
        if (cancelled) return;
        setPollError(error);
        const delay = backoffRef.current;
        backoffRef.current = Math.min(delay * 2, 8000);
        schedule(delay);
      }
    };

    poll();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [handleSession, paused, selectedTerminalId, session?.session_uid, wakeNonce]);

  useEffect(() => {
    if (!session?.session_uid || TERMINAL_STATUSES.has(session.status) || timedOut) {
      return undefined;
    }
    const started = startedAtRef.current || Date.now();
    const remaining = Math.max(0, SESSION_TIMEOUT_MS - (Date.now() - started));
    const timer = window.setTimeout(() => {
      setTimedOut(true);
      const current = sessionRef.current;
      if (current?.is_active && selectedTerminalId) {
        attendanceTerminalsApi
          .cancelEnrollment(selectedTerminalId, current.session_uid)
          .catch(() => {});
      }
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [selectedTerminalId, session?.session_uid, session?.status, timedOut]);

  const retryEnrollment = async () => {
    const current = sessionRef.current;
    if (current?.is_active && selectedTerminalId) {
      try {
        await attendanceTerminalsApi.cancelEnrollment(
          selectedTerminalId,
          current.session_uid,
        );
      } catch {
        // The create attempt below reports the real problem if it persists.
      }
    }
    return true;
  };

  const finishRetryEnrollment = () => {
    setSession(null);
    sessionRef.current = null;
    sessionStatusRef.current = null;
    setPollError(null);
    setTimedOut(false);
    setScanOneCaptured(false);
    setScanTwo(false);
    setFirstReading(false);
    setSecondReading(false);
    setCreateError(null);
    setTerminalError(null);
    scanOneCapturedRef.current = false;
    scanTwoRef.current = false;
    secondReadingShownRef.current = false;
    createBlockedRef.current = false;
    startedAtRef.current = null;
    backoffRef.current = POLL_INTERVAL_MS;
    successRef.current = false;
    window.clearTimeout(firstReadingTimerRef.current);
    window.clearTimeout(secondReadingTimerRef.current);
    setRetryNonce((currentNonce) => currentNonce + 1);
  };

  const handleRefreshTerminals = () => {
    setTerminalError(null);
    setCreateError(null);
    createBlockedRef.current = false;
    setWakeNonce((current) => current + 1);
  };

  const selectedTerminal =
    terminals.find((terminal) => terminal.id === selectedTerminalId) || null;
  const busyWithOther = Boolean(
    selectedTerminal?.active_session &&
      Number(selectedTerminal.active_session.member_id) !== Number(member.id),
  );
  const effectiveScanTwo =
    scanTwo || (session?.status === "waiting_for_finger" && scanOneCaptured);
  const scanIndex = effectiveScanTwo ? 2 : 1;
  const phase = derivePhase({
    session,
    timedOut,
    selectedTerminal,
    firstReading,
    secondReading,
  });

  if (session?.status === "completed") {
    return (
      <div className="lab-scan__finalizing" role="status">
        <ThreeDotLoader size="md" label="Activating member" />
        <p>Activating member…</p>
      </div>
    );
  }

  return (
    <div className="lab-scan">
      <ReaderStatusPanel terminal={selectedTerminal} controlled />

      {terminals.length > 1 && !session && (
        <Field
          label="Attendance terminal"
          htmlFor="scan-terminal"
          hint="Select the terminal the member will use."
        >
          <Select
            id="scan-terminal"
            value={selectedTerminalId ?? ""}
            onChange={(event) => setSelectedTerminalId(Number(event.target.value))}
          >
            {terminals.map((terminal) => (
              <option key={terminal.id} value={terminal.id}>
                {terminal.name || terminal.device_uid || `Terminal ${terminal.id}`}
              </option>
            ))}
          </Select>
        </Field>
      )}

      {terminalError && (
        <Alert
          tone="warning"
          title="Terminal status unavailable"
          action={
            <AppButton variant="outline" size="sm" onClick={handleRefreshTerminals}>
              Check again
            </AppButton>
          }
        >
          {terminalError.message || "Could not load the terminal status. Retrying automatically."}
        </Alert>
      )}

      {createError && (
        <Alert
          tone="danger"
          title="Could not start fingerprint enrollment"
          action={
            <AppButton variant="outline" size="sm" onClick={handleRefreshTerminals}>
              Try again
            </AppButton>
          }
        >
          {createError.message}
        </Alert>
      )}

      {busyWithOther && (
        <Alert tone="info" title="Terminal busy">
          Another registration is in progress on this terminal. Waiting for it to finish.
        </Alert>
      )}

      {!terminalsLoading || terminals.length > 0 ? (
        phase === "failure" ? (
          <FailureState
            session={session}
            timedOut={timedOut}
            onRetry={retryEnrollment}
            onRetrySuccess={finishRetryEnrollment}
          />
        ) : (
          <>
            <ScanStage phase={phase} />
            <ScanStatus
              phase={phase}
              scanIndex={scanIndex}
              scanOneDone={scanOneCaptured}
              pollError={pollError}
            />
          </>
        )
      ) : null}
    </div>
  );
}
