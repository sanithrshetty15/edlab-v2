import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { devicesApi, doorAccessApi } from "../../../api/services";
import { Alert, AppButton, Badge } from "../../../components/app/Ui";
import {
  CheckIcon,
  FingerprintIcon,
  RefreshIcon,
  XCircleIcon,
} from "../../../components/app/AppIcons";
import { ThreeDotLoader } from "../../../components/app/ThreeDotLoader";
import { formatRelative, titleCase } from "../../../utils/format";

const READY_READINESS = new Set(["ready", "waiting_for_finger"]);
const TERMINAL_STATUSES = new Set(["completed", "failed", "cancelled", "expired"]);
const SESSION_TIMEOUT_MS = 2 * 60 * 1000;
const POLL_INTERVAL_MS = 1000;
const IDLE_POLL_MS = 2500;
const DEVICE_POLL_MS = 3000;
const FIRST_READING_MS = 600;
const SECOND_READING_MS = 500;
const PICKUP_TIMEOUT_MS = 15000;

const ERROR_COPY = {
  no_finger: "No finger detected. Try again.",
  finger_not_removed: "Lift the finger from the reader, then try again.",
  samples_did_not_match: "The two scans did not match. Try again.",
  duplicate_fingerprint: "This finger is already registered.",
  capture_failed: "The fingerprint could not be read. Try again.",
  reader_unavailable: "The door reader is not responding. Check the controller.",
  reader_error: "The door reader is not responding. Check the controller.",
  slot_occupied: "That fingerprint slot is already in use. Try again.",
  no_free_slot: "The door reader has no free fingerprint slots.",
  template_store_failed: "The door reader could not save the fingerprint. Try again.",
  backend_finalize_failed: "The fingerprint was captured but could not be saved. Try again.",
  progress_failed: "The door reader lost contact while reporting progress. Try again.",
  storage_unavailable: "The door controller could not store the enrollment. Try again.",
  power_loss_during_enrollment: "The door controller lost power during enrollment. Try again.",
  door_enrollment_failed: "The fingerprint could not be registered. Try again.",
  cancelled: "The enrollment was cancelled.",
  expired: "The scan session expired. Try again.",
};

const STATUS_COPY = {
  checking: {
    title: "Checking the door reader",
    body: "Waiting for the door controller. Check that it is powered and connected to Wi-Fi.",
  },
  connecting: {
    title: "Waiting for the door reader",
    body: "The enrollment is queued. The door controller will pick it up in a few seconds.",
  },
  ready: {
    title: "Place a finger on the door reader",
    body: null,
  },
  ready_second: {
    title: "Place the same finger again",
    body: "Use the same finger as the first scan.",
  },
  reading: {
    title: "Reading, hold still",
    body: null,
  },
  scan1_done: {
    title: "Scan 1 captured",
    body: "Lift the finger, then place the same finger again.",
  },
  saving: {
    title: "Saving fingerprint",
    body: "This only takes a moment.",
  },
};

function normalizeEnrollment(value) {
  if (!value || typeof value !== "object") return null;
  const status = String(value.status || "").toLowerCase();
  if (!status || status === "none") return null;
  return value;
}

function extractEnrollment(payload) {
  if (!payload || typeof payload !== "object") return null;
  const direct = normalizeEnrollment(payload.enrollment);
  if (direct) return direct;
  const session = normalizeEnrollment(payload.session);
  if (session) return session;
  const memberEnrollment = normalizeEnrollment(payload.member?.enrollment);
  if (memberEnrollment) return memberEnrollment;
  if (payload.session_uid || payload.member_id || payload.fingerprint_slot) {
    return normalizeEnrollment(payload);
  }
  return null;
}

function sessionIsActive(session) {
  if (!session?.status) return false;
  if (session.is_active === false) return false;
  return !TERMINAL_STATUSES.has(session.status);
}

function pickDoorDevice(devices) {
  return (
    devices.find((device) => device.device_type === "door_access") ||
    devices.find((device) => /^door access$/i.test(String(device.name || "").trim())) ||
    devices.find((device) =>
      (device.readers || []).some((reader) => reader.key === "door"),
    ) ||
    null
  );
}

function pickDoorReader(device) {
  const readers = device?.readers || [];
  return (
    readers.find((reader) => reader.key === "door") ||
    readers.find((reader) => /door/i.test(String(reader.label || ""))) ||
    readers[0] ||
    null
  );
}

function readerIsReady(device, reader) {
  return Boolean(
    device?.online &&
      reader?.connected &&
      reader?.available !== false &&
      READY_READINESS.has(reader?.readiness),
  );
}

function failureCopy(session, timedOut, pickupTimedOut) {
  if (pickupTimedOut) {
    return {
      title: "The door reader did not respond",
      message:
        "The enrollment was queued but the door controller did not pick it up. Check that the controller is online, then try again.",
    };
  }
  if (timedOut) {
    return {
      title: "Scan timed out",
      message:
        "The scan session timed out after two minutes. The member record is still here and can be retried.",
    };
  }
  if (session?.status === "cancelled") {
    return {
      title: "Enrollment cancelled",
      message: "The door member record is still saved and can be retried.",
    };
  }
  if (session?.status === "expired") {
    return {
      title: "Session expired",
      message: "The scan session expired. The door member record is still saved and can be retried.",
    };
  }
  const code = session?.error_code || "";
  return {
    title: "Fingerprint not registered",
    message:
      ERROR_COPY[code] ||
      session?.error_message ||
      "The fingerprint could not be registered on the door reader. Try again.",
  };
}

function derivePhase({ session, timedOut, pickupTimedOut, readerReady, firstReading, secondReading }) {
  if (timedOut || pickupTimedOut) return "failure";
  if (!session) return readerReady ? "connecting" : "checking";
  if (session.status === "completed") return "success";
  if (TERMINAL_STATUSES.has(session.status)) return "failure";
  if (session.status === "pending") return "connecting";
  if (session.status === "waiting_for_finger") return readerReady ? "ready" : "connecting";
  if (session.status === "finger_detected") return firstReading ? "reading" : "scan1_done";
  if (session.status === "captured") return secondReading ? "reading" : "saving";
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
    phase === "ready" && scanIndex === 2 ? STATUS_COPY.ready_second : STATUS_COPY[phase] || STATUS_COPY.connecting;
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
          Reconnecting
        </span>
      )}
    </div>
  );
}

function FailureState({ session, timedOut, pickupTimedOut, onRetry, retrying }) {
  const copy = failureCopy(session, timedOut, pickupTimedOut);
  return (
    <div className="lab-scan__failure" role="alert">
      <span className="lab-scan__failure-icon">
        <XCircleIcon className="h-7 w-7" />
      </span>
      <h3>{copy.title}</h3>
      <p>{copy.message}</p>
      <AppButton variant="primary" onClick={onRetry} loading={retrying}>
        Try again
      </AppButton>
    </div>
  );
}

function DoorReaderStatusPanel({ device, reader, loading, error, onRetry }) {
  if (error) {
    return (
      <Alert
        tone="warning"
        title="Door reader status unavailable"
        action={
          <AppButton variant="outline" size="sm" onClick={onRetry}>
            Check again
          </AppButton>
        }
      >
        {error.message || "Could not load the door controller status. Retrying automatically."}
      </Alert>
    );
  }

  if (loading && !device) {
    return (
      <div className="lab-reader-status-panel">
        <div className="lab-reader-status-panel__head">
          <div>
            <strong>Door reader</strong>
            <Badge tone="neutral" dot>Checking</Badge>
          </div>
        </div>
        <div className="lab-reader-status-panel__body">
          <ThreeDotLoader size="sm" label="Looking for the door reader" />
          <p className="lab-reader-status__waiting-message">Looking for the door reader</p>
        </div>
      </div>
    );
  }

  if (!device) {
    return (
      <Alert
        tone="danger"
        title="Door reader not found"
        action={
          <AppButton variant="outline" size="sm" onClick={onRetry}>
            Check again
          </AppButton>
        }
      >
        The door access controller is not reporting to the server. Check its power and Wi-Fi
        connection.
      </Alert>
    );
  }

  const online = Boolean(device.online);
  const connected = Boolean(reader?.connected);
  const ready = readerIsReady(device, reader);
  const readerLabel = reader?.label || "Door reader";
  const deviceLabel = device.name || device.device_uid || "Door controller";
  const statusLabel = !online
    ? "Offline"
    : !reader
      ? "No reader"
      : !connected
        ? "Reader disconnected"
        : ready
          ? "Reader ready"
          : reader.readiness === "enrolling"
            ? "Enrolling"
            : titleCase(reader.readiness || "not ready");
  const statusTone = !online || !reader || !connected ? "danger" : ready ? "success" : "warning";
  const lastSeen = reader?.last_seen_at || device.last_seen_at;

  return (
    <div className="lab-reader-status-panel">
      <div className="lab-reader-status-panel__head">
        <div>
          <strong>{deviceLabel}</strong>
          <Badge tone={online ? "success" : "danger"} dot>
            {online ? "Online" : "Offline"}
          </Badge>
        </div>
        <div>
          <Badge tone={statusTone} dot>{statusLabel}</Badge>
        </div>
      </div>
      <div className="lab-reader-status-panel__body">
        <div className="lab-reader-status-panel__slots">
          <span>Reader</span>
          <strong>{readerLabel}</strong>
        </div>
        {lastSeen && (
          <div className="lab-reader-status-panel__last-seen">
            <span>Last seen</span>
            <strong>{formatRelative(lastSeen)}</strong>
          </div>
        )}
      </div>
      {ready ? (
        <p className="lab-reader-status__ready-message">Door reader is ready for a fingerprint</p>
      ) : (
        <p className="lab-reader-status__waiting-message">Waiting for the door reader</p>
      )}
    </div>
  );
}

export default function FingerprintEnrollmentPanelDoor({
  member,
  initialSession = null,
  onSuccess,
}) {
  const [devices, setDevices] = useState([]);
  const [devicesLoading, setDevicesLoading] = useState(true);
  const [devicesError, setDevicesError] = useState(null);
  const [deviceNonce, setDeviceNonce] = useState(0);
  const [session, setSession] = useState(() =>
    sessionIsActive(initialSession) ? initialSession : null,
  );
  const [statusChecked, setStatusChecked] = useState(false);
  const [statusError, setStatusError] = useState(null);
  const [statusNonce, setStatusNonce] = useState(0);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState(null);
  const [startCompleted, setStartCompleted] = useState(false);
  const [pollError, setPollError] = useState(null);
  const [timedOut, setTimedOut] = useState(false);
  const [pickupTimedOut, setPickupTimedOut] = useState(false);
  const [scanOneCaptured, setScanOneCaptured] = useState(false);
  const [scanTwo, setScanTwo] = useState(false);
  const [firstReading, setFirstReading] = useState(false);
  const [secondReading, setSecondReading] = useState(false);
  const [wakeNonce, setWakeNonce] = useState(0);

  const sessionRef = useRef(session);
  const startingRef = useRef(false);
  const startAttemptedRef = useRef(false);
  const startedAtRef = useRef(null);
  const scanOneCapturedRef = useRef(false);
  const scanTwoRef = useRef(false);
  const secondReadingShownRef = useRef(false);
  const successRef = useRef(false);
  const firstReadingTimerRef = useRef(null);
  const secondReadingTimerRef = useRef(null);
  const onSuccessRef = useRef(onSuccess);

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

    if (next.status === "waiting_for_finger" && scanOneCapturedRef.current && !scanTwoRef.current) {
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
    if (session?.status !== "completed" || successRef.current) return;
    successRef.current = true;
    onSuccessRef.current?.({
      member: { ...member, status: "enrolled", enrollment: session },
      enrollment: session,
    });
  }, [member, session]);

  useEffect(() => {
    let cancelled = false;
    let timer = null;

    const load = async () => {
      try {
        const result = await devicesApi.list();
        if (cancelled) return;
        setDevices(Array.isArray(result?.devices) ? result.devices : []);
        setDevicesError(null);
      } catch (error) {
        if (cancelled) return;
        setDevicesError(error);
      } finally {
        if (!cancelled) {
          setDevicesLoading(false);
          timer = window.setTimeout(load, DEVICE_POLL_MS);
        }
      }
    };

    load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [deviceNonce, wakeNonce]);

  useEffect(() => {
    let cancelled = false;
    doorAccessApi
      .getEnrollmentStatus(member.id)
      .then((result) => {
        if (cancelled) return;
        const next = extractEnrollment(result);
        if (next) handleSession(next);
        setStatusChecked(true);
      })
      .catch((error) => {
        if (cancelled) return;
        if (error?.status === 404) {
          setStatusChecked(true);
          return;
        }
        setStatusError(error);
        setStatusChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, [handleSession, member.id, statusNonce]);

  const startEnrollment = useCallback(async () => {
    if (startingRef.current) return;
    startingRef.current = true;
    startAttemptedRef.current = true;
    setStarting(true);
    setStartError(null);
    try {
      const result = await doorAccessApi.startEnrollment(member.id, {});
      setStartCompleted(true);
      const next = extractEnrollment(result);
      if (next) handleSession(next);
    } catch (error) {
      if (error?.status === 409) {
        try {
          const result = await doorAccessApi.getEnrollmentStatus(member.id);
          const next = extractEnrollment(result);
          if (next) {
            handleSession(next);
          } else {
            setStartError(
              new Error("An enrollment is already active for this member. Wait for it to finish or try again."),
            );
          }
        } catch (fetchError) {
          setStartError(fetchError);
        }
      } else {
        setStartError(error);
      }
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  }, [handleSession, member.id]);

  const doorDevice = useMemo(() => pickDoorDevice(devices), [devices]);
  const doorReader = useMemo(() => pickDoorReader(doorDevice), [doorDevice]);
  const readerReady = readerIsReady(doorDevice, doorReader);

  useEffect(() => {
    if (
      !statusChecked ||
      statusError ||
      devicesLoading ||
      session ||
      startAttemptedRef.current ||
      pickupTimedOut ||
      timedOut ||
      !readerReady
    ) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      void startEnrollment();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    devicesLoading,
    pickupTimedOut,
    readerReady,
    session,
    startEnrollment,
    statusChecked,
    statusError,
    timedOut,
  ]);

  useEffect(() => {
    if (session || !startCompleted || startError || pickupTimedOut) return undefined;
    const timer = window.setTimeout(() => setPickupTimedOut(true), PICKUP_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [pickupTimedOut, session, startCompleted, startError]);

  const sessionTerminal = Boolean(session && TERMINAL_STATUSES.has(session.status));
  const sessionUid = session?.session_uid || null;
  const sessionStatus = session?.status || null;

  useEffect(() => {
    if (!statusChecked || statusError) return undefined;
    if (sessionTerminal || timedOut) return undefined;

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
        const result = await doorAccessApi.getEnrollmentStatus(member.id);
        if (cancelled) return;
        const next = extractEnrollment(result);
        if (next) handleSession(next);
        setPollError(null);
      } catch (error) {
        if (cancelled || error?.code === "aborted") return;
        setPollError(error);
      } finally {
        if (!cancelled) {
          schedule(sessionRef.current ? POLL_INTERVAL_MS : IDLE_POLL_MS);
        }
      }
    };

    timer = window.setTimeout(poll, 500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [handleSession, member.id, sessionTerminal, statusChecked, statusError, timedOut, wakeNonce]);

  useEffect(() => {
    if (!sessionStatus || TERMINAL_STATUSES.has(sessionStatus) || timedOut) return undefined;
    const started = startedAtRef.current || Date.now();
    const remaining = Math.max(0, SESSION_TIMEOUT_MS - (Date.now() - started));
    const timer = window.setTimeout(() => {
      setTimedOut(true);
      doorAccessApi.cancelEnrollment(member.id).catch(() => {});
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [member.id, sessionStatus, sessionUid, timedOut]);

  const handleRetry = () => {
    const current = sessionRef.current;
    if (current && sessionIsActive(current)) {
      doorAccessApi.cancelEnrollment(member.id).catch(() => {});
    }
    setSession(null);
    sessionRef.current = null;
    setPollError(null);
    setTimedOut(false);
    setPickupTimedOut(false);
    setScanOneCaptured(false);
    setScanTwo(false);
    setFirstReading(false);
    setSecondReading(false);
    setStartError(null);
    setStartCompleted(false);
    setStarting(false);
    scanOneCapturedRef.current = false;
    scanTwoRef.current = false;
    secondReadingShownRef.current = false;
    startAttemptedRef.current = false;
    startingRef.current = false;
    startedAtRef.current = null;
    successRef.current = false;
    window.clearTimeout(firstReadingTimerRef.current);
    window.clearTimeout(secondReadingTimerRef.current);
    setStatusChecked(false);
    setStatusError(null);
    setStatusNonce((currentNonce) => currentNonce + 1);
  };

  const handleRefreshDevices = () => {
    setDevicesError(null);
    setDeviceNonce((current) => current + 1);
  };

  const handleRefreshStatus = () => {
    setStatusChecked(false);
    setStatusError(null);
    setStatusNonce((current) => current + 1);
  };

  const effectiveScanTwo = scanTwo || (session?.status === "waiting_for_finger" && scanOneCaptured);
  const scanIndex = effectiveScanTwo ? 2 : 1;
  const phase = derivePhase({
    session,
    timedOut,
    pickupTimedOut,
    readerReady,
    firstReading,
    secondReading,
  });
  const hasReader = Boolean(doorDevice && doorReader);

  if (session?.status === "completed") {
    return (
      <div className="lab-scan__finalizing" role="status">
        <ThreeDotLoader size="md" label="Finishing enrollment" />
        <p>Finishing enrollment</p>
      </div>
    );
  }

  return (
    <div className="lab-scan">
      <DoorReaderStatusPanel
        device={doorDevice}
        reader={doorReader}
        loading={devicesLoading}
        error={devicesError}
        onRetry={handleRefreshDevices}
      />

      {statusError && (
        <Alert
          tone="warning"
          title="Enrollment status unavailable"
          action={
            <AppButton variant="outline" size="sm" onClick={handleRefreshStatus}>
              Retry
            </AppButton>
          }
        >
          {statusError.message}
        </Alert>
      )}

      {startError && (
        <Alert
          tone="danger"
          title="Could not start fingerprint enrollment"
          action={
            <AppButton variant="outline" size="sm" onClick={handleRetry}>
              Try again
            </AppButton>
          }
        >
          {startError.message}
        </Alert>
      )}

      {hasReader && !startError && !statusError && phase !== "failure" && (
        <>
          <ScanStage phase={phase} />
          <ScanStatus
            phase={phase}
            scanIndex={scanIndex}
            scanOneDone={scanOneCaptured}
            pollError={pollError}
          />
        </>
      )}

      {phase === "failure" && (
        <FailureState
          session={session}
          timedOut={timedOut}
          pickupTimedOut={pickupTimedOut}
          onRetry={handleRetry}
          retrying={starting}
        />
      )}
    </div>
  );
}
