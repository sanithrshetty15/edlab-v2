import { useCallback, useEffect, useRef, useState } from "react";
import { getApiBaseUrl, isApiConfigured } from "../api/client";
import { authApi } from "../api/services";
import { useAuth } from "../auth/context";
import { Alert, ThreeDotLoader } from "../components/app/Ui";
import {
  ArrowLeftIcon,
  GoogleIcon,
  LockIcon,
  MailIcon,
  UserIcon,
} from "../components/app/AppIcons";
import AuthShell from "../components/auth/AuthShell";
import { artLayoutFor } from "../components/auth/authArt";
import { showAuthSuccess } from "../components/auth/authSuccess";
import OtpBoxes from "../components/auth/OtpBoxes";
import {
  ArrowRightMini,
  CheckBadge,
  EnvelopeGraphic,
  EyeIcon,
  PetalSpinner,
} from "../components/auth/AuthGraphics";
import { navigate } from "../utils/router";

const RESEND_COOLDOWN_SECONDS = 60;
const OTP_LENGTH = 4;

const MODES = [
  { value: "member", label: "Member login" },
  { value: "admin", label: "Admin login" },
];

const LOGIN_TYPES = [
  { value: "usn", label: "USN" },
  { value: "roll_number", label: "Roll number" },
];

function validateMember({ loginType, loginId, password }) {
  const errors = {};
  if (!LOGIN_TYPES.some((option) => option.value === loginType)) {
    errors.loginType = "Choose USN or roll number.";
  }
  if (!loginId.trim()) errors.loginId = "Enter your USN or roll number.";
  if (!password) errors.password = "Enter your password.";
  return errors;
}

function validateAdmin({ email }) {
  const errors = {};
  if (!email.trim()) errors.email = "Enter your admin email.";
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    errors.email = "Enter a valid email address.";
  }
  return errors;
}

function formatCountdown(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
}

function readGoogleCallbackParams() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("google_code");
  const error = params.get("google_error");
  if (!code && !error) return null;
  return { code: code || "", error: error || "" };
}

function googleLoginErrorMessage(code) {
  switch (code) {
    case "access_denied":
      return "Google sign-in was cancelled. Try again or use an email verification code.";
    case "not_authorized":
      return "This Google account does not have administrator access. Use an authorized administrator account.";
    case "invalid_state":
      return "Google sign-in expired before it completed. Please try again.";
    case "invalid_token":
      return "Google could not verify that account. Please try again.";
    case "not_configured":
      return "Google sign-in is not configured yet. Use an email verification code.";
    default:
      return "Google sign-in could not be completed. Please try again.";
  }
}

function ErrorAlerts({ error, title }) {
  if (!error) return null;
  return (
    <Alert tone="danger" title={title}>
      <p>{error.message}</p>
      {error.details?.length > 0 && (
        <ul className="lab-alert__list">
          {error.details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      )}
    </Alert>
  );
}

function AxField({ id, label, icon: Icon, error, hint, trailing, children }) {
  return (
    <div className="ax-field" data-in>
      <label className="ax-label" htmlFor={id}>
        {label}
      </label>
      <div className="ax-input-row">
        {Icon && <Icon className="ax-input-icon" />}
        {children}
        {trailing}
      </div>
      {error && (
        <p className="ax-error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
      {!error && hint && <p className="ax-hint">{hint}</p>}
    </div>
  );
}

function AxPassword({ id, label, value, onChange, error, disabled, autoComplete, placeholder }) {
  const [visible, setVisible] = useState(false);
  return (
    <AxField
      id={id}
      label={label}
      icon={LockIcon}
      error={error}
      trailing={
        <button
          type="button"
          className="ax-eye"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
        >
          <EyeIcon off={visible} />
        </button>
      }
    >
      <input
        id={id}
        className="ax-input"
        type={visible ? "text" : "password"}
        value={value}
        onChange={onChange}
        autoComplete={autoComplete}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
    </AxField>
  );
}

function SubmitButton({ loading, children, ...rest }) {
  return (
    <button
      type="submit"
      className="ax-btn"
      disabled={loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      <span className="ax-btn__label">{children}</span>
      {loading ? (
        <span className="ax-btn__spinner" aria-hidden="true" />
      ) : (
        <ArrowRightMini className="ax-btn__arrow" />
      )}
    </button>
  );
}

function finishLogin(result, kind) {
  const path = result?.mustChangePassword ? "/app/change-password" : "/app/dashboard";
  showAuthSuccess({
    title: kind === "verified" ? "You're verified" : "Welcome back",
    subtitle:
      kind === "verified"
        ? "Your email is confirmed. Opening your dashboard…"
        : "Opening your dashboard…",
    onNavigate: () => navigate(path, { replace: true }),
  });
}

export default function LoginPage({ sessionError, expired = false, initialView = "login" }) {
  const auth = useAuth();
  const { completeGoogleLogin } = auth;
  const [googleCallback] = useState(readGoogleCallbackParams);
  const [view, setView] = useState(initialView);
  const [mode, setMode] = useState(() => (googleCallback ? "admin" : "member"));
  const [loginType, setLoginType] = useState("usn");
  const [loginId, setLoginId] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [resetLoginId, setResetLoginId] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirmation, setNewPasswordConfirmation] = useState("");
  const [otp, setOtp] = useState("");
  const [otpContext, setOtpContext] = useState("admin");
  const [otpStatus, setOtpStatus] = useState("idle");
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(() =>
    googleCallback?.error ? new Error(googleLoginErrorMessage(googleCallback.error)) : null,
  );
  const [statusMessage, setStatusMessage] = useState(null);
  const [googleCompleting, setGoogleCompleting] = useState(() =>
    Boolean(googleCallback?.code && !googleCallback?.error),
  );
  const [submitting, setSubmitting] = useState(() =>
    Boolean(googleCallback?.code && !googleCallback?.error),
  );
  const [emailStatus, setEmailStatus] = useState("queued");
  const [resendSeconds, setResendSeconds] = useState(0);
  const googleCallbackHandled = useRef(false);
  const timers = useRef([]);
  const verifyRef = useRef(null);

  const later = useCallback((fn, ms) => {
    const id = window.setTimeout(fn, ms);
    timers.current.push(id);
    return id;
  }, []);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((id) => window.clearTimeout(id));
  }, []);

  useEffect(() => {
    if (!googleCallback || googleCallbackHandled.current) return;
    googleCallbackHandled.current = true;

    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete("google_code");
    cleanUrl.searchParams.delete("google_error");
    window.history.replaceState({}, "", `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);

    if (googleCallback.error) return;

    completeGoogleLogin(googleCallback.code)
      .then((result) => {
        if (!result?.user) {
          throw new Error("The server did not complete the admin session.");
        }
        finishLogin(result, "member");
      })
      .catch((error) => setFormError(error))
      .finally(() => {
        setGoogleCompleting(false);
        setSubmitting(false);
      });
  }, [completeGoogleLogin, googleCallback]);

  useEffect(() => {
    document.title = initialView === "forgot" ? "Reset password — Edwins Lab" : "Sign in — Edwins Lab";
    document.body.classList.add("login-mode");
    return () => document.body.classList.remove("login-mode");
  }, [initialView]);

  useEffect(() => {
    if (resendSeconds <= 0) return undefined;
    const timer = window.setTimeout(
      () => setResendSeconds((current) => Math.max(current - 1, 0)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  const clearMessages = () => {
    setErrors({});
    setFormError(null);
    setStatusMessage(null);
  };

  const switchMode = (nextMode) => {
    if (nextMode === mode || submitting) return;
    setMode(nextMode);
    clearMessages();
    setPassword("");
  };

  const goView = (next) => {
    clearMessages();
    setView(next);
  };

  const resetOtpState = () => {
    setOtp("");
    setOtpStatus("idle");
    setResendSeconds(0);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;

    const nextErrors =
      mode === "member"
        ? validateMember({ loginType, loginId, password })
        : validateAdmin({ email });

    setErrors(nextErrors);
    setFormError(null);
    setStatusMessage(null);
    if (Object.keys(nextErrors).length) return;

    setSubmitting(true);
    try {
      if (mode === "member") {
        const result = await auth.loginMember({
          loginType,
          loginId: loginId.trim(),
          password,
        });
        finishLogin(result, "member");
        return;
      }

      const nextEmail = email.trim();
      const result = await auth.loginAdmin({ email: nextEmail });
      setEmail(nextEmail);
      setEmailStatus(result?.emailStatus || "queued");
      setOtp("");
      setOtpStatus("idle");
      setOtpContext("admin");
      setResendSeconds(RESEND_COOLDOWN_SECONDS);
      goView("otp");
    } catch (error) {
      setFormError(error);
      if (error?.status === 401) setPassword("");
    } finally {
      setSubmitting(false);
    }
  };

  const requestReset = async (event) => {
    event.preventDefault();
    if (submitting) return;
    if (!resetLoginId.trim()) {
      setErrors({ resetLoginId: "Enter your lab login ID." });
      return;
    }
    setErrors({});
    setFormError(null);
    setSubmitting(true);
    try {
      await authApi.requestPasswordReset({ loginId: resetLoginId.trim() });
      setOtp("");
      setOtpStatus("idle");
      setOtpContext("reset");
      setResendSeconds(RESEND_COOLDOWN_SECONDS);
      goView("otp");
    } catch (error) {
      setFormError(error);
    } finally {
      setSubmitting(false);
    }
  };

  const resendCode = async () => {
    if (submitting || resendSeconds > 0) return;
    setErrors({});
    setFormError(null);
    setStatusMessage(null);
    setSubmitting(true);
    try {
      if (otpContext === "admin") {
        const result = await auth.loginAdmin({ email: email.trim() });
        setEmailStatus(result?.emailStatus || "queued");
      } else {
        await authApi.requestPasswordReset({ loginId: resetLoginId.trim() });
      }
      setResendSeconds(RESEND_COOLDOWN_SECONDS);
      setStatusMessage("A new code is on its way.");
    } catch (error) {
      setFormError(error);
    } finally {
      setSubmitting(false);
    }
  };

  const verifyAdminCode = async (code) => {
    setOtpStatus("checking");
    setFormError(null);
    setSubmitting(true);
    try {
      const result = await auth.verifyAndCompleteAdminLogin(code);
      if (!result?.user) {
        throw new Error("The server did not complete the admin session.");
      }
      finishLogin(result, "verified");
    } catch (error) {
      setFormError(error);
      setOtpStatus("wrong");
      later(() => {
        setOtp("");
        setOtpStatus("idle");
      }, 1200);
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    verifyRef.current = verifyAdminCode;
  });

  useEffect(() => {
    if (view !== "otp" || otp.length !== OTP_LENGTH || otpStatus !== "idle") return undefined;
    const id = window.setTimeout(() => {
      if (otpContext === "reset") {
        setErrors({});
        setFormError(null);
        setView("newpass");
      } else if (verifyRef.current) {
        verifyRef.current(otp);
      }
    }, 300);
    return () => window.clearTimeout(id);
  }, [view, otp, otpStatus, otpContext]);

  const completeReset = async (event) => {
    event.preventDefault();
    if (submitting) return;

    const nextErrors = {};
    if (newPassword.length < 8) nextErrors.newPassword = "Use at least 8 characters.";
    if (newPasswordConfirmation !== newPassword) {
      nextErrors.newPasswordConfirmation = "Passwords do not match.";
    }
    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length) return;

    setSubmitting(true);
    try {
      await authApi.completePasswordReset({
        loginId: resetLoginId.trim(),
        otpCode: otp.trim(),
        newPassword,
        passwordConfirmation: newPasswordConfirmation,
      });
      setNewPassword("");
      setNewPasswordConfirmation("");
      setView("done");
    } catch (error) {
      setFormError(error);
    } finally {
      setSubmitting(false);
    }
  };

  const backFromOtp = () => {
    resetOtpState();
    goView(otpContext === "reset" ? "forgot" : "login");
  };

  const reenterCode = () => {
    resetOtpState();
    setResendSeconds(0);
    goView("otp");
  };

  const backToLogin = () => {
    resetOtpState();
    setMode("member");
    goView("login");
  };

  const emailDeliveryCopy =
    otpContext === "admin"
      ? emailStatus === "sent"
        ? `We sent a ${OTP_LENGTH}-digit code to ${email}.`
        : `We queued a ${OTP_LENGTH}-digit code for ${email}. It should arrive shortly.`
      : `We emailed a ${OTP_LENGTH}-digit code for ${resetLoginId.trim()}.`;

  const renderLogin = () => (
    <>
      <div className="ax-head" data-in>
        <h1 className="ax-title">Welcome Back</h1>
        <p className="ax-sub ax-sub--swap" key={mode}>
          {mode === "admin"
            ? "Administrators sign in with a one-time code sent by email."
            : "Sign in to your Edwins Lab account."}
        </p>
      </div>
      <div className="ax-body">
        <div className="ax-alerts">
          {!isApiConfigured() && (
            <div data-in>
              <Alert tone="warning" title="API connection is not configured">
                Set <code>VITE_API_BASE_URL</code> in the frontend environment to the deployed
                Edwins Lab API URL, then restart or rebuild.
              </Alert>
            </div>
          )}
          {expired && (
            <div data-in>
              <Alert tone="warning" title="Session expired">
                Your session has ended. Sign in again to continue where you left off.
              </Alert>
            </div>
          )}
          {sessionError && !expired && (
            <div data-in>
              <Alert tone="warning" title="Session could not be verified">
                {sessionError.message || "Check your connection and sign in again."}
              </Alert>
            </div>
          )}
          {formError && (
            <div data-in>
              <ErrorAlerts error={formError} title="Sign-in failed" />
            </div>
          )}
          {googleCompleting && (
            <div data-in>
              <Alert tone="info" title="Completing Google sign-in">
                <div className="login-completing-state">
                  <ThreeDotLoader size="sm" />
                  <span>Verifying your Google account and creating your admin session…</span>
                </div>
              </Alert>
            </div>
          )}
        </div>

        <div className="ax-tabs" role="tablist" aria-label="Login type" data-in>
          <span
            className="ax-tabs__thumb"
            style={{ transform: mode === "admin" ? "translateX(100%)" : "none" }}
            aria-hidden="true"
          />
          {MODES.map((option) => (
            <button
              key={option.value}
              type="button"
              role="tab"
              aria-selected={mode === option.value}
              onClick={() => switchMode(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="ax-swap" key={mode}>
            {mode === "member" ? (
              <>
                <div className="ax-chips" role="group" aria-label="Member login identifier" data-in>
                  {LOGIN_TYPES.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className="ax-chip"
                      aria-pressed={loginType === option.value}
                      disabled={submitting}
                      onClick={() => {
                        setLoginType(option.value);
                        setErrors((current) => ({ ...current, loginType: undefined }));
                      }}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>

                <AxField
                  id="member-login-id"
                  label={loginType === "usn" ? "USN" : "Roll number"}
                  icon={UserIcon}
                  error={errors.loginId}
                >
                  <input
                    id="member-login-id"
                    className="ax-input"
                    value={loginId}
                    onChange={(event) => setLoginId(event.target.value)}
                    placeholder={loginType === "usn" ? "4AL25CS000" : "Your roll number"}
                    autoComplete="username"
                    autoCapitalize="characters"
                    spellCheck="false"
                    disabled={submitting}
                    aria-invalid={errors.loginId ? "true" : undefined}
                    aria-describedby={errors.loginId ? "member-login-id-error" : undefined}
                  />
                </AxField>

                <AxPassword
                  id="login-password"
                  label="Password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  error={errors.password}
                  disabled={submitting}
                />

                <div className="ax-row" data-in>
                  <button
                    type="button"
                    className="ax-link"
                    onClick={() => {
                      setResetLoginId(loginId);
                      goView("forgot");
                    }}
                  >
                    Forgot password?
                  </button>
                </div>

                <div data-in>
                  <SubmitButton loading={submitting}>Sign in</SubmitButton>
                </div>
                <p className="ax-note" data-in>
                  Member accounts are created by lab administrators.
                </p>
              </>
            ) : (
              <>
                <AxField
                  id="admin-email"
                  label="Admin email"
                  icon={MailIcon}
                  error={errors.email}
                  hint={`We will email a ${OTP_LENGTH}-digit verification code to this address.`}
                >
                  <input
                    id="admin-email"
                    className="ax-input"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="name@edwinslab.org"
                    autoComplete="username"
                    spellCheck="false"
                    disabled={submitting}
                    aria-invalid={errors.email ? "true" : undefined}
                    aria-describedby={errors.email ? "admin-email-error" : undefined}
                  />
                </AxField>

                <div data-in style={{ marginTop: 20 }}>
                  <SubmitButton loading={submitting}>Send verification code</SubmitButton>
                </div>

                {isApiConfigured() && (
                  <>
                    <div className="ax-divider" role="separator" data-in>
                      or continue with
                    </div>
                    <div data-in>
                      <a
                        className="ax-btn ax-btn--ghost"
                        href={`${getApiBaseUrl()}/api/v1/oauth/google/start`}
                        aria-disabled={submitting || undefined}
                        tabIndex={submitting ? -1 : undefined}
                        onClick={(event) => {
                          if (submitting) event.preventDefault();
                        }}
                      >
                        <GoogleIcon className="h-4 w-4" />
                        Continue with Google
                      </a>
                    </div>
                    <p className="ax-note" data-in>
                      Only existing Edwins Lab administrators can use Google sign-in.
                    </p>
                  </>
                )}
              </>
            )}
          </div>
        </form>
      </div>
    </>
  );

  const renderForgot = () => (
    <>
      <div className="ax-head" data-in>
        <h1 className="ax-title">Forgot your password?</h1>
        <p className="ax-sub">We will email you a code to set a new one.</p>
      </div>
      <div className="ax-body">
        {formError && (
          <div className="ax-alerts" data-in>
            <ErrorAlerts error={formError} title="Password reset failed" />
          </div>
        )}
        <form onSubmit={requestReset} noValidate>
          <AxField
            id="reset-login"
            label="Lab login ID"
            icon={UserIcon}
            error={errors.resetLoginId}
          >
            <input
              id="reset-login"
              className="ax-input"
              value={resetLoginId}
              onChange={(event) => {
                setResetLoginId(event.target.value);
                setErrors({});
              }}
              placeholder="Your USN or lab login ID"
              autoComplete="username"
              spellCheck="false"
              disabled={submitting}
              aria-invalid={errors.resetLoginId ? "true" : undefined}
              aria-describedby={errors.resetLoginId ? "reset-login-error" : undefined}
            />
          </AxField>
          <div data-in style={{ marginTop: 22 }}>
            <SubmitButton loading={submitting}>Send verification code</SubmitButton>
          </div>
        </form>
      </div>
    </>
  );

  const renderOtp = () => {
    const wrong = otpStatus === "wrong";
    const checking = otpStatus === "checking";
    const title = checking ? "Checking your code" : wrong ? "Let's try again" : "Check your email";
    const subtitle = checking
      ? ""
      : wrong
        ? formError?.message || "That code isn't right."
        : emailDeliveryCopy;
    return (
      <div className="ax-body">
        <button type="button" className="ax-linkback" onClick={backFromOtp} data-in>
          <ArrowLeftIcon /> Back
        </button>
        <div className="ax-envelope" data-envelope="" data-dim={checking ? "true" : "false"}>
          <EnvelopeGraphic />
        </div>
        <div data-in aria-live="polite">
          <h1 className="ax-title ax-title--plain" key={title}>
            {title}
          </h1>
          <p className={`ax-sub ax-sub--plain ${wrong ? "ax-sub--error" : ""}`} key={subtitle}>
            {subtitle}
          </p>
        </div>
        <div data-in>
          <OtpBoxes
            value={otp}
            onChange={setOtp}
            length={OTP_LENGTH}
            status={otpStatus}
            disabled={checking || submitting}
          />
        </div>
        <div className="ax-petals-slot" data-in>
          {checking ? <PetalSpinner /> : null}
        </div>
        <p className="ax-resend" data-in>
          {resendSeconds > 0 ? (
            <span aria-live="polite">Resend code in {formatCountdown(resendSeconds)}</span>
          ) : (
            <button type="button" className="ax-link" onClick={resendCode} disabled={submitting || checking}>
              Resend code
            </button>
          )}
        </p>
        {statusMessage && <p className="ax-hint">{statusMessage}</p>}
        {otpContext === "admin" && (
          <p className="ax-resend" style={{ marginTop: 6 }} data-in>
            <button type="button" className="ax-link" onClick={backFromOtp} disabled={checking}>
              Use a different email address
            </button>
          </p>
        )}
      </div>
    );
  };

  const renderNewPassword = () => (
    <div className="ax-body">
      <button type="button" className="ax-linkback" onClick={reenterCode} data-in>
        <ArrowLeftIcon /> Back
      </button>
      <div className="ax-envelope" data-in>
        <EnvelopeGraphic />
      </div>
      <div data-in>
        <h1 className="ax-title ax-title--plain">Set a new password</h1>
        <p className="ax-sub ax-sub--plain">Use at least 8 characters.</p>
      </div>
      <form className="ax-form-plain" onSubmit={completeReset} noValidate>
        {formError && (
          <div className="ax-alerts" data-in>
            <ErrorAlerts error={formError} title="Password reset failed" />
            <button type="button" className="ax-link" onClick={reenterCode}>
              Enter the code again
            </button>
          </div>
        )}
        <AxPassword
          id="new-password"
          label="New password"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          autoComplete="new-password"
          placeholder="Create a password"
          error={errors.newPassword}
          disabled={submitting}
        />
        <AxPassword
          id="new-password-confirm"
          label="Confirm password"
          value={newPasswordConfirmation}
          onChange={(event) => setNewPasswordConfirmation(event.target.value)}
          autoComplete="new-password"
          placeholder="Repeat the password"
          error={errors.newPasswordConfirmation}
          disabled={submitting}
        />
        <div data-in style={{ marginTop: 22 }}>
          <SubmitButton loading={submitting}>Reset password</SubmitButton>
        </div>
      </form>
    </div>
  );

  const renderDone = () => (
    <div className="ax-body">
      <div className="ax-envelope" data-in>
        <EnvelopeGraphic />
      </div>
      <div data-in aria-live="polite">
        <h1 className="ax-title ax-title--plain">Password updated</h1>
        <p className="ax-sub ax-sub--plain">
          Your password was changed. Sign in with the new one.
        </p>
      </div>
      <CheckBadge />
      <div className="ax-done-actions" data-in>
        <button type="button" className="ax-btn" onClick={backToLogin}>
          <span className="ax-btn__label">Back to log in</span>
          <ArrowRightMini className="ax-btn__arrow" />
        </button>
      </div>
    </div>
  );

  const renderView = (name) => {
    if (name === "forgot") return renderForgot();
    if (name === "otp") return renderOtp();
    if (name === "newpass") return renderNewPassword();
    if (name === "done") return renderDone();
    return renderLogin();
  };

  return (
    <AuthShell
      view={view}
      layout={artLayoutFor(view, mode)}
      busy={submitting || otpStatus === "checking"}
      renderView={renderView}
      onBack={() => {
        setErrors({});
        setFormError(null);
        setView("login");
      }}
    />
  );
}