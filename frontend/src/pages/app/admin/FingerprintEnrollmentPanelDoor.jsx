import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { devicesApi, doorAccessApi } from "../../../api/services";
import { Alert, AppButton, Badge } from "../../../components/app/Ui";
import { ActionButton } from "../../../components/ui/action-button/ActionButton";
import {
  CheckIcon,
  FingerprintIcon,
  RefreshIcon,
  XCircleIcon,
} from "../../../components/app/AppIcons";
import { ThreeDotLoader } from "../../../components/app/ThreeDotLoader";
import { formatRelative, titleCase } from "../../../utils/format";

const READY_READINESS = new Set(["ready", "waiting_for_finger"]);
const TERMINAL_STATUSES = new Set(["completed", "complete", "failed", "cancelled", "expired"]);
const SUCCESS_STATUSES = new Set(["completed", "complete", "finalized"]);
const WAITING_STATUSES = new Set([
  "waiting_for_finger",
  "waiting_first_scan",
  "waiting_second_scan",
]);
const CAPTURED_STATUSES = new Set(["captured", "first_scan_captured", "second_scan_captured"]);
const REMOVAL_STATUSES = new Set([
  "waiting_for_removal",
  "waiting_for_finger_removal",
  "remove_finger",
]);
const SAVING_STATUSES = new Set([
  "saving",
  "saving_template",
  "storing_template",
  "verifying",
  "finalizing",
  "backend_finalization",
  "processing",
]);
const QUEUED_STATUSES = new Set([
  "pending",
  "claim",
  "claimed",
  "claiming",
  "queued",
  "awaiting_sensor",
  "waiting_for_reader",
  "sensor_initializing",
  "sensor_initialization",
  "in_progress",
]);
const SCAN_ACTIVITY_STATUSES = new Set([
  ...WAITING_STATUSES,
  ...CAPTURED_STATUSES,
  ...REMOVAL_STATUSES,
  ...SAVING_STATUSES,
  "claim",
  "claimed",
  "finger_detected",
]);

const SESSION_TIMEOUT_MS = 90 * 1000;
const SCAN_WINDOW_SECONDS = 90;
const POLL_INTERVAL_MS = 1000;
const MAX_POLL_BACKOFF_MS = 30000;
const DEVICE_POLL_MS = 3000;
const CAPTURE_FLASH_MS = 900;
const PICKUP_TIMEOUT_MS = 15000;

const STEPS = [
  "Queued for the door reader",
  "Scan 1 of 2 waiting",
  "Scan 1 captured",
  "Remove finger",
  "Scan 2 of 2 waiting",
  "Scan 2 captured",
  "Saving fingerprint",
  "Enrollment complete",
];

const PHASE_INDEX = {
  checking: 0,
  queued: 0,
  scan1_waiting: 1,
  scan1_captured: 2,
  remove_finger: 3,
  scan2_waiting: 4,
  scan2_captured: 5,
  saving: 6,
  success: 7,
};

const PHASE_COPY = {
  checking: {
    title: "Checking the door reader",
    body: "Waiting for the door controller. Check that it is powered and connected to Wi-Fi.",
  },
  queued: {
    title: "Queued for the door reader",
    body: "The enrollment is waiting for the door controller to pick it up. Keep this dialog open.",
  },
  scan1_waiting: {
    title: "Place a finger on the door reader",
    body: "Scan 1 of 2. Place the member's finger on the reader and hold still.",
  },
  scan1_captured: {
    title: "Scan 1 captured",
    body: "The first scan is saved. Keep the finger in place for a moment.",
  },
  remove_finger: {
    title: "Remove finger",
    body: "Lift the finger from the reader, then get ready for the second scan.",
  },
  scan2_waiting: {
    title: "Scan 2 of 2 · Place the same finger again",
    body: "Use the exact same finger as the first scan.",
  },
  scan2_captured: {
    title: "Scan 2 captured",
    body: "Both scans are captured. The reader is building the fingerprint template.",
  },
  saving: {
    title: "Saving fingerprint",
    body: "The door reader is storing the template. This only takes a moment.",
  },
  success: {
    title: "Fingerprint enrolled",
    body: "The fingerprint is stored on the door reader and door access is active.",
  },
};

const ERROR_COPY = {
  first_capture_timeout: "The first fingerprint scan was not captured in time. Try again.",
  second_capture_timeout: "The second fingerprint scan was not captured in time. Try again.",
  duplicate_fingerprint: "This fingerprint is already enrolled for another member. Try a different finger.",
  finger_mismatch: "The two scans did not match. Use the same finger for both scans and try again.",
  slot_occupied: "The fingerprint slot is already in use on the door reader. Try again.",
  template_store_failed: "The door reader could not save the fingerprint template. Try again.",
  no_finger: "No finger was detected. Place the finger on the reader and try again.",
  finger_not_removed: "Lift the finger from the reader, then try again.",
  samples_did_not_match: "The two scans did not match. Try again.",
  capture_failed: "The fingerprint could not be read. Try again.",
  reader_unavailable: "The door reader is not responding. Check the controller.",
  reader_error: "The door reader is not responding. Check the controller.",
  no_free_slot: "The door reader has no free fingerprint slots.",
  backend_finalize_failed: "The fingerprint was captured but could not be saved. Try again.",
  progress_failed: "The door reader lost contact while reporting progress. Try again.",
  storage_unavailable: "The door controller could not store the enrollment. Try again.",
  power_loss_during_enrollment: "The door controller lost power during enrollment. Try again.",
  door_enrollment_failed: "The fingerprint could not be registered. Try again.",
  cancelled: "The enrollment was cancelled.",
  expired: "The scan session expired. Try again.",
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
  return !TERMINAL_STATUSES.has(String(session.status).toLowerCase());
}

function sessionStatus(session) {
  return String(session?.status || "").toLowerCase();
}

function sessionSlot(session, member) {
  return (
    session?.fingerprint_slot ??
    member?.slot ??
    member?.enrollment?.fingerprint_slot ??
    null
  );
}

function scanStartFromSession(session) {
  const raw = session?.started_at || session?.claimed_at;
  if (!raw) return null;
  const value = Date.parse(raw);
  if (!Number.isFinite(value)) return null;
  return Math.min(value, Date.now());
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

function failureCopy({ session, timedOut, pickupTimedOut, captureCount }) {
  if (pickupTimedOut) {
    return {
      title: "The door reader did not respond",
      message:
        "The enrollment was queued but the door controller did not pick it up. Check that the controller is online, then try again.",
    };
  }
  if (timedOut) {
    const code = captureCount >= 1 ? "second_capture_timeout" : "first_capture_timeout";
    return {
      title: "Scan window expired",
      message: `${ERROR_COPY[code]} The member record is still saved and can be retried.`,
    };
  }
  const status = sessionStatus(session);
  if (status === "cancelled") {
    return {
      title: "Enrollment cancelled",
      message: "The door member record is still saved and can be retried.",
    };
  }
  if (status === "expired") {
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

function derivePhase({
  session,
  timedOut,
  pickupTimedOut,
  devicesLoading,
  readerReady,
  captureCount,
  waitingCount,
  captureFlash,
}) {
  if (timedOut || pickupTimedOut) return "failure";
  if (!session) {
    return devicesLoading || !readerReady ? "checking" : "queued";
  }
  const status = sessionStatus(session);
  if (SUCCESS_STATUSES.has(status)) return "success";
  if (TERMINAL_STATUSES.has(status)) return "failure";
  if (captureFlash === 2) return "scan2_captured";
  if (captureFlash === 1) return "scan1_captured";
  if (SAVING_STATUSES.has(status)) return "saving";
  if (REMOVAL_STATUSES.has(status)) return "remove_finger";
  if (status === "finger_detected") {
    return captureCount >= 1 ? "remove_finger" : "scan1_waiting";
  }
  if (CAPTURED_STATUSES.has(status)) {
    return captureCount >= 2 ? "saving" : "remove_finger";
  }
  if (WAITING_STATUSES.has(status)) {
    if (status === "waiting_second_scan" || waitingCount >= 2 || captureCount >= 2) {
      return "scan2_waiting";
    }
    return "scan1_waiting";
  }
  if (QUEUED_STATUSES.has(status)) return "queued";
  return "queued";
}

function StepIndicator({ phase }) {
  const activeIndex = PHASE_INDEX[phase] ?? 0;
  const success = phase === "success";
  return (
    <ol className="lab-door-enroll__steps" aria-label="Enrollment progress">
      {STEPS.map((label, index) => {
        let state = index < activeIndex ? "done" : index === activeIndex ? "active" : "upcoming";
        if (success) state = index <= activeIndex ? "done" : "upcoming";
        return (
          <li
            key={label}
            className={`lab-door-enroll__step is-${state}`}
            aria-current={state === "active" ? "step" : undefined}
          >
            <span className="lab-door-enroll__step-marker" aria-hidden="true">
              {state === "done" ? (
                <CheckIcon className="h-3 w-3" />
              ) : (
                <span className="lab-door-enroll__step-dot" />
              )}
            </span>
            <span className="lab-door-enroll__step-label">{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function ScanStage({ phase }) {
  const waiting = phase === "scan1_waiting" || phase === "scan2_waiting";
  const captured = phase === "scan1_captured" || phase === "scan2_captured";
  const remove = phase === "remove_finger";
  const saving = phase === "saving";
  const success = phase === "success";
  return (
    <div className="lab-door-enroll__stage">
      <div className={`lab-door-enroll__finger is-${phase}`}>
        {waiting && (
          <>
            <span className="lab-door-enroll__ring" aria-hidden="true" />
            <span className="lab-door-enroll__ring lab-door-enroll__ring--delay" aria-hidden="true" />
          </>
        )}
        <FingerprintIcon className="lab-door-enroll__fingerprint" />
        {waiting && <span className="lab-door-enroll__scanline" aria-hidden="true" />}
        {(captured || remove) && (
          <span className="lab-door-enroll__captured" aria-hidden="true">
            <CheckIcon className="h-6 w-6" />
          </span>
        )}
        {saving && <span className="lab-door-enroll__saving-ring" aria-hidden="true" />}
        {success && (
          <span className="lab-door-enroll__captured" aria-hidden="true">
            <CheckIcon className="h-7 w-7" />
          </span>
        )}
      </div>
      {(waiting || captured || remove) && (
        <span className="lab-door-enroll__scan-pill">
          {phase === "scan2_waiting" || phase === "scan2_captured" ? "Scan 2 of 2" : "Scan 1 of 2"}
        </span>
      )}
    </div>
  );
}

function ScanCountdown({ remaining }) {
  const urgent = remaining <= 15;
  const percent = Math.max(0, Math.min(100, (remaining / SCAN_WINDOW_SECONDS) * 100));
  return (
    <div
      className={`lab-door-enroll__countdown ${urgent ? "is-urgent" : ""}`}
      role="timer"
      aria-live="off"
      aria-label={`Scan window: ${remaining} seconds left`}
    >
      <span className="lab-door-enroll__countdown-label">Scan window</span>
      <strong>{remaining}s</strong>
      <span className="lab-door-enroll__countdown-track" aria-hidden="true">
        <span style={{ width: `${percent}%` }} />
      </span>
    </div>
  );
}

function EnrollmentStatus({ phase, pollError }) {
  const copy = PHASE_COPY[phase] || PHASE_COPY.queued;
  return (
    <div className="lab-door-enroll__status" role="status" aria-live="polite">
      <span className="lab-door-enroll__eyebrow">
        Step {(PHASE_INDEX[phase] ?? 0) + 1} of {STEPS.length}
      </span>
      <h3>{copy.title}</h3>
      <p>{copy.body}</p>
      {(phase === "checking" || phase === "queued" || phase === "saving") && (
        <ThreeDotLoader size="sm" label={copy.title} />
      )}
      {pollError && (
        <span className="lab-door-enroll__reconnecting">
          <RefreshIcon className="h-3.5 w-3.5" />
          {pollError.status === 429
            ? "Server is busy, backing off before the next poll"
            : "Reconnecting to the server"}
        </span>
      )}
    </div>
  );
}

function FailureState({ session, timedOut, pickupTimedOut, captureCount, onRetry, onRetrySuccess }) {
  const copy = failureCopy({ session, timedOut, pickupTimedOut, captureCount });
  return (
    <div className="lab-door-enroll__failure" role="alert">
      <span className="lab-door-enroll__failure-icon">
        <XCircleIcon className="h-7 w-7" />
      </span>
      <h3>{copy.title}</h3>
      <p>{copy.message}</p>
      {session?.error_code && (
        <span className="lab-door-enroll__error-code">{session.error_code}</span>
      )}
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

function SuccessState({ member, session }) {
  const slot = sessionSlot(session, member);
  return (
    <div className="lab-door-enroll__success" role="status" aria-live="polite">
      <div className="lab-door-enroll__success-mark" aria-hidden="true">
        <CheckIcon className="h-8 w-8" />
      </div>
      <div className="lab-door-enroll__success-copy">
        <h3>{member?.name || "Door member"} is enrolled</h3>
        <p>{PHASE_COPY.success.body}</p>
      </div>
      <div className="lab-door-enroll__summary">
        <div>
          <span>Member</span>
          <strong>{member?.name || "Door member"}</strong>
        </div>
        <div>
          <span>Fingerprint slot</span>
          <strong>{slot ?? "—"}</strong>
        </div>
        <Badge tone="success" dot>Enrolled</Badge>
      </div>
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
  const [session, setSession] = useState(initialSession);
  const [statusChecked, setStatusChecked] = useState(false);
  const [statusError, setStatusError] = useState(null);
  const [statusNonce, setStatusNonce] = useState(0);
  const [startError, setStartError] = useState(null);
  const [startCompleted, setStartCompleted] = useState(false);
  const [pollError, setPollError] = useState(null);
  const [timedOut, setTimedOut] = useState(false);
  const [pickupTimedOut, setPickupTimedOut] = useState(false);
  const [captureCount, setCaptureCount] = useState(0);
  const [waitingCount, setWaitingCount] = useState(0);
  const [captureFlash, setCaptureFlash] = useState(null);
  const [scanStartedAt, setScanStartedAt] = useState(null);
  const [remainingSeconds, setRemainingSeconds] = useState(SCAN_WINDOW_SECONDS);
  const [wakeNonce, setWakeNonce] = useState(0);

  const sessionRef = useRef(session);
  const startingRef = useRef(false);
  const startAttemptedRef = useRef(false);
  const scanStartedAtRef = useRef(null);
  const captureCountRef = useRef(0);
  const waitingCountRef = useRef(0);
  const lastStatusRef = useRef("");
  const lastAttemptsRef = useRef(null);
  const retryPendingRef = useRef(false);
  const successRef = useRef(false);
  const timeoutTriggeredRef = useRef(false);
  const captureFlashTimerRef = useRef(null);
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
      window.clearTimeout(captureFlashTimerRef.current);
    },
    [],
  );

  const handleSession = useCallback((next) => {
    if (!next) return;
    const status = sessionStatus(next);
    if (!status || status === "none") return;

    if (retryPendingRef.current) {
      if (SUCCESS_STATUSES.has(status) || TERMINAL_STATUSES.has(status)) return;
      retryPendingRef.current = false;
    }

    const previousStatus = lastStatusRef.current;
    const statusChanged = status !== previousStatus;
    const attempts = Number(next.attempts);
    const attemptsKnown = Number.isFinite(attempts);
    const attemptsDelta =
      attemptsKnown && lastAttemptsRef.current !== null
        ? Math.max(0, attempts - lastAttemptsRef.current)
        : 0;
    if (attemptsKnown) lastAttemptsRef.current = attempts;

    if (statusChanged || attemptsDelta > 0) {
      if (CAPTURED_STATUSES.has(status)) {
        let nextCaptureCount = captureCountRef.current;
        if (status === "second_scan_captured" || waitingCountRef.current >= 2) {
          nextCaptureCount = 2;
        } else if (status === "first_scan_captured") {
          nextCaptureCount = Math.max(1, nextCaptureCount);
        } else if (!statusChanged) {
          nextCaptureCount = Math.min(2, Math.max(1, nextCaptureCount + 1));
        } else {
          nextCaptureCount = Math.min(2, nextCaptureCount + 1);
        }
        if (attemptsDelta >= 3) nextCaptureCount = 2;
        captureCountRef.current = nextCaptureCount;
        setCaptureCount(nextCaptureCount);
        setCaptureFlash(nextCaptureCount);
        window.clearTimeout(captureFlashTimerRef.current);
        captureFlashTimerRef.current = window.setTimeout(
          () => setCaptureFlash(null),
          CAPTURE_FLASH_MS,
        );
      }

      if (WAITING_STATUSES.has(status) || REMOVAL_STATUSES.has(status)) {
        if (
          status === "waiting_for_finger" &&
          !statusChanged &&
          attemptsDelta > 0 &&
          captureCountRef.current === 0
        ) {
          captureCountRef.current = 1;
          setCaptureCount(1);
        }
        if (REMOVAL_STATUSES.has(status) && captureCountRef.current === 0) {
          captureCountRef.current = 1;
          setCaptureCount(1);
        }
        let nextWaitingCount = waitingCountRef.current;
        if (status === "waiting_second_scan") {
          nextWaitingCount = Math.max(2, nextWaitingCount);
        } else if (status === "waiting_first_scan") {
          nextWaitingCount = Math.max(1, nextWaitingCount);
        } else if (captureCountRef.current >= 1) {
          nextWaitingCount = Math.max(2, nextWaitingCount);
        } else {
          nextWaitingCount = Math.max(1, nextWaitingCount);
        }
        if (nextWaitingCount !== waitingCountRef.current) {
          waitingCountRef.current = nextWaitingCount;
          setWaitingCount(nextWaitingCount);
        }
      }

      lastStatusRef.current = status;
    }

    if (!SUCCESS_STATUSES.has(status) && !TERMINAL_STATUSES.has(status)) {
      const startedAt = scanStartFromSession(next);
      if (startedAt && !scanStartedAtRef.current) {
        scanStartedAtRef.current = startedAt;
        setScanStartedAt(startedAt);
      } else if (!scanStartedAtRef.current && SCAN_ACTIVITY_STATUSES.has(status)) {
        const now = Date.now();
        scanStartedAtRef.current = now;
        setScanStartedAt(now);
      }
    }

    setSession(next);
    sessionRef.current = next;
  }, []);

  useEffect(() => {
    if (!session || !SUCCESS_STATUSES.has(sessionStatus(session)) || successRef.current) return;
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
    let timer = null;
    let controller = null;
    let rateLimitCount = 0;

    const schedule = (delay) => {
      if (!cancelled) timer = window.setTimeout(poll, delay);
    };

    const poll = async () => {
      if (cancelled) return;
      if (document.hidden) {
        schedule(POLL_INTERVAL_MS);
        return;
      }
      controller = new AbortController();
      let delay = POLL_INTERVAL_MS;
      try {
        const result = await doorAccessApi.getEnrollmentStatus(member.id, {
          signal: controller.signal,
        });
        if (cancelled) return;
        const next = extractEnrollment(result);
        if (next) handleSession(next);
        setStatusChecked(true);
        setStatusError(null);
        setPollError(null);
        rateLimitCount = 0;
        if (
          next &&
          TERMINAL_STATUSES.has(sessionStatus(next)) &&
          !retryPendingRef.current
        ) {
          return;
        }
      } catch (error) {
        if (cancelled || error?.code === "aborted") return;
        if (error?.status === 429) {
          rateLimitCount += 1;
          const retryAfter = Number(error?.retryAfter || error?.data?.retry_after || 0);
          delay =
            Number.isFinite(retryAfter) && retryAfter > 0
              ? retryAfter * 1000
              : Math.min(
                  MAX_POLL_BACKOFF_MS,
                  POLL_INTERVAL_MS * 2 ** Math.min(rateLimitCount, 5),
                );
          setPollError(error);
        } else {
          setPollError(error);
          if (error?.status === 404) {
            setStatusChecked(true);
          } else {
            setStatusError(error);
          }
        }
      } finally {
        controller = null;
      }
      schedule(delay);
    };

    schedule(0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller?.abort();
    };
  }, [handleSession, member.id, statusNonce]);

  const startEnrollment = useCallback(async () => {
    if (startingRef.current) return;
    startingRef.current = true;
    startAttemptedRef.current = true;
    setStartError(null);
    try {
      const result = await doorAccessApi.startEnrollment(member.id, {});
      retryPendingRef.current = false;
      setStartCompleted(true);
      const next = extractEnrollment(result);
      if (next) handleSession(next);
    } catch (error) {
      if (error?.status === 409) {
        try {
          const result = await doorAccessApi.getEnrollmentStatus(member.id);
          const next = extractEnrollment(result);
          if (next && sessionIsActive(next)) {
            retryPendingRef.current = false;
            setStartCompleted(true);
            handleSession(next);
          } else {
            setStartError(
              new Error(
                "An enrollment is already active for this member. Wait for it to finish or try again.",
              ),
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
    if (session || !startCompleted || startError || pickupTimedOut || timedOut) {
      return undefined;
    }
    const timer = window.setTimeout(() => setPickupTimedOut(true), PICKUP_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [pickupTimedOut, session, startCompleted, startError, timedOut]);

  const terminal = Boolean(session && TERMINAL_STATUSES.has(sessionStatus(session)));

  useEffect(() => {
    if (!scanStartedAt || terminal || timedOut) return undefined;
    const tick = () => {
      const elapsed = Date.now() - scanStartedAt;
      const next = Math.max(0, Math.ceil((SESSION_TIMEOUT_MS - elapsed) / 1000));
      setRemainingSeconds(next);
      if (next > 0 || timeoutTriggeredRef.current) return;
      timeoutTriggeredRef.current = true;
      setTimedOut(true);
      const current = sessionRef.current;
      if (sessionIsActive(current)) {
        doorAccessApi.cancelEnrollment(member.id).catch(() => {});
      }
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [member.id, scanStartedAt, terminal, timedOut]);

  const retryEnrollment = async () => {
    const current = sessionRef.current;
    if (sessionIsActive(current)) {
      try {
        await doorAccessApi.cancelEnrollment(member.id);
      } catch {
        // Retrying below reports the real problem if it persists.
      }
    }
    return true;
  };

  const finishRetryEnrollment = () => {
    window.clearTimeout(captureFlashTimerRef.current);
    setSession(null);
    sessionRef.current = null;
    setPollError(null);
    setTimedOut(false);
    setPickupTimedOut(false);
    setCaptureCount(0);
    setWaitingCount(0);
    setCaptureFlash(null);
    setScanStartedAt(null);
    setRemainingSeconds(SCAN_WINDOW_SECONDS);
    setStartError(null);
    setStartCompleted(false);
    captureCountRef.current = 0;
    waitingCountRef.current = 0;
    lastStatusRef.current = "";
    lastAttemptsRef.current = null;
    retryPendingRef.current = true;
    startAttemptedRef.current = false;
    startingRef.current = false;
    scanStartedAtRef.current = null;
    successRef.current = false;
    timeoutTriggeredRef.current = false;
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

  const phase = derivePhase({
    session,
    timedOut,
    pickupTimedOut,
    devicesLoading,
    readerReady,
    captureCount,
    waitingCount,
    captureFlash,
  });
  const failed = phase === "failure";
  const success = phase === "success";
  const stepPhase = failed
    ? pickupTimedOut
      ? "queued"
      : captureCount >= 2
        ? "saving"
        : captureCount >= 1
          ? "remove_finger"
          : "scan1_waiting"
    : phase;

  if (success) {
    return (
      <div className="lab-door-enroll">
        <SuccessState member={member} session={session} />
      </div>
    );
  }

  return (
    <div className="lab-door-enroll">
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
            <ActionButton
              variant="outline"
              size="sm"
              idleLabel="Try again"
              loadingLabel="Resetting"
              successLabel="Retrying"
              errorLabel="Try again"
              onAction={retryEnrollment}
              onSuccess={finishRetryEnrollment}
            />
          }
        >
          {startError.message}
        </Alert>
      )}

      {!startError && !statusError && (
        <>
          <StepIndicator phase={failed ? stepPhase : phase} />
          {failed ? (
            <FailureState
              session={session}
              timedOut={timedOut}
              pickupTimedOut={pickupTimedOut}
              captureCount={captureCount}
              onRetry={retryEnrollment}
              onRetrySuccess={finishRetryEnrollment}
            />
          ) : (
            <>
              <ScanStage phase={phase} />
              {scanStartedAt && <ScanCountdown remaining={remainingSeconds} />}
              <EnrollmentStatus phase={phase} pollError={pollError} />
            </>
          )}
        </>
      )}
    </div>
  );
}
