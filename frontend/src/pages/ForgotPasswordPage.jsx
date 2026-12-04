import { useEffect, useState } from "react";
import wordmarkLight from "../assets/images/edwins-lab-wordmark-light.png";
import { authApi } from "../api/services";
import { AppLink } from "../components/app/Link";
import { ArrowLeftIcon, ArrowRightIcon, LockIcon, MailIcon } from "../components/app/AppIcons";
import { Alert, Field, PasswordField, TextInput } from "../components/app/Ui";
import { ActionButton } from "../components/ui/action-button/ActionButton";
import { navigate } from "../utils/router";

const RESEND_COOLDOWN_SECONDS = 60;

function formatCountdown(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
}

export default function ForgotPasswordPage() {
  const [step, setStep] = useState("request");
  const [loginId, setLoginId] = useState("");
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);
  const [resendSeconds, setResendSeconds] = useState(0);

  useEffect(() => {
    document.title = "Reset password — Edwins Lab";
    document.body.classList.add("login-mode");
    return () => document.body.classList.remove("login-mode");
  }, []);

  useEffect(() => {
    if (resendSeconds <= 0) return undefined;
    const timer = window.setTimeout(
      () => setResendSeconds((current) => Math.max(current - 1, 0)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  const sendCode = async (resend = false) => {
    if (submitting || (resend && resendSeconds > 0)) {
      throw new Error("The resend cooldown is still active.");
    }

    if (!loginId.trim()) {
      setErrors({ loginId: "Enter your lab login ID." });
      throw new Error("Enter your lab login ID.");
    }

    setSubmitting(true);
    setFormError(null);
    setStatusMessage(null);
    try {
      await authApi.requestPasswordReset({ loginId: loginId.trim() });
      return { resend };
    } catch (error) {
      setFormError(error);
      setSubmitting(false);
      throw error;
    }
  };

  const finishSendCode = ({ resend }) => {
    setSent(true);
    setStep("reset");
    setResendSeconds(RESEND_COOLDOWN_SECONDS);
    if (resend) {
      setStatusMessage("A new verification code was queued for delivery.");
    }
    setSubmitting(false);
  };

  const requestCode = (event) => {
    event.preventDefault();
  };

  const resetPassword = async () => {
    const nextErrors = {};
    if (!/^\d{4}$/.test(otp.trim())) nextErrors.otp = "Enter the 4-digit code from your email.";
    if (password.length < 8) nextErrors.password = "Use at least 8 characters.";
    if (passwordConfirmation !== password) {
      nextErrors.passwordConfirmation = "Passwords do not match.";
    }
    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length) {
      throw new Error("Check the highlighted fields and try again.");
    }

    setSubmitting(true);
    try {
      await authApi.completePasswordReset({
        loginId: loginId.trim(),
        otpCode: otp.trim(),
        newPassword: password,
        passwordConfirmation,
      });
    } catch (error) {
      setFormError(error);
      setSubmitting(false);
      throw error;
    }
  };

  const finishResetPassword = () => {
    navigate("/login", { replace: true });
  };

  return (
    <div className="login-page forgot-page">
      <div className="login-page__grid" aria-hidden="true" />

      <section className="login-brand" aria-label="Edwins Lab">
        <div className="login-brand__top">
          <AppLink to="/" className="login-brand__wordmark" aria-label="Edwins Lab home">
            <img src={wordmarkLight} alt="Edwins Lab" />
          </AppLink>
        </div>
        <div className="login-brand__copy">
          <p className="login-brand__eyebrow">Account recovery</p>
          <h1>
            Get back
            <br />
            into the lab.
          </h1>
          <p className="login-brand__lead">
            We will email a one-time verification code to the address on your member
            record. Codes expire after a short window.
          </p>
        </div>
        <div className="login-brand__footer">
          <span>Edwins Lab</span>
          <span>Secure account recovery</span>
        </div>
      </section>

      <section className="login-panel" aria-label="Reset password">
        <div className="login-panel__inner">
          <AppLink to="/login" className="login-back">
            <ArrowLeftIcon className="h-4 w-4" />
            Back to sign in
          </AppLink>

          <header className="login-head">
            <p className="login-head__eyebrow">{step === "request" ? "Step 1 of 2" : "Step 2 of 2"}</p>
            <h2>{step === "request" ? "Reset your password" : "Enter your code"}</h2>
            <p>
              {step === "request"
                ? "Enter the login ID your lab account uses."
                : `If an account exists for ${loginId}, a 4-digit code was queued for the email on record.`}
            </p>
          </header>

          {statusMessage && (
            <Alert tone="success" title="Code requested">
              {statusMessage}
            </Alert>
          )}

          {sent && step === "reset" && !statusMessage && (
            <Alert tone="info" title="Check your email">
              Enter the verification code and choose a new password. It expires five
              minutes after it is created. If the email does not arrive, contact the lab
              team.
            </Alert>
          )}

          {formError && (
            <Alert tone="danger" title="Password reset failed">
              {formError.message}
            </Alert>
          )}

          {step === "request" ? (
            <form className="login-form" onSubmit={requestCode} noValidate>
              <Field label="Lab login ID" htmlFor="reset-login" error={errors.loginId} required>
                <div className="lab-input-wrap">
                  <MailIcon className="lab-input-icon" />
                  <TextInput
                    id="reset-login"
                    className={`lab-input--with-icon ${errors.loginId ? "lab-input--invalid" : ""}`}
                    value={loginId}
                    onChange={(event) => {
                      setLoginId(event.target.value);
                      setErrors({});
                    }}
                    placeholder="your.name"
                    autoComplete="username"
                    disabled={submitting}
                  />
                </div>
              </Field>
              <ActionButton
                type="submit"
                size="lg"
                variant="filled"
                className="login-submit"
                idleLabel="Send verification code"
                loadingLabel="Sending"
                successLabel="Sent"
                errorLabel="Try again"
                onAction={() => sendCode(false)}
                onSuccess={finishSendCode}
              >
                Send verification code
                <ArrowRightIcon className="h-4 w-4" />
              </ActionButton>
            </form>
          ) : (
            <form className="login-form" onSubmit={requestCode} noValidate>
              <Field
                label="Verification code"
                htmlFor="reset-otp"
                error={errors.otp}
                hint="The four-digit code from your email."
                required
              >
                <TextInput
                  id="reset-otp"
                  className={`login-otp-input ${errors.otp ? "lab-input--invalid" : ""}`}
                  value={otp}
                  onChange={(event) => {
                    setOtp(event.target.value.replace(/\D/g, "").slice(0, 4));
                    setErrors((current) => ({ ...current, otp: undefined }));
                  }}
                  inputMode="numeric"
                  pattern="[0-9]{4}"
                  maxLength={4}
                  autoComplete="one-time-code"
                  placeholder="0000"
                  autoFocus
                  disabled={submitting}
                />
              </Field>
              <PasswordField
                id="reset-password"
                label="New password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                placeholder="At least 8 characters"
                error={errors.password}
                required
                disabled={submitting}
              />
              <PasswordField
                id="reset-password-confirmation"
                label="Confirm new password"
                value={passwordConfirmation}
                onChange={(event) => setPasswordConfirmation(event.target.value)}
                autoComplete="new-password"
                placeholder="Repeat your new password"
                error={errors.passwordConfirmation}
                required
                disabled={submitting}
              />
              <div className="login-form__meta">
                <span>
                  <LockIcon className="h-3.5 w-3.5" />
                  Sessions are signed out after reset
                </span>
              </div>
              <ActionButton
                type="submit"
                size="lg"
                variant="filled"
                className="login-submit"
                idleLabel="Reset password"
                loadingLabel="Resetting"
                successLabel="Password reset"
                errorLabel="Try again"
                onAction={resetPassword}
                onSuccess={finishResetPassword}
              >
                Reset password
                <ArrowRightIcon className="h-4 w-4" />
              </ActionButton>
              <div className="login-otp-actions">
                <p className="login-help">
                  Did not receive the code?{" "}
                  {resendSeconds > 0 ? (
                    <span className="login-resend-countdown" aria-live="polite">
                      Resend available in {formatCountdown(resendSeconds)}
                    </span>
                  ) : (
                    <ActionButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="login-resend-action"
                      idleLabel="Resend code"
                      loadingLabel="Resending"
                      successLabel="Sent"
                      errorLabel="Try again"
                      onAction={() => sendCode(true)}
                      onSuccess={finishSendCode}
                    />
                  )}
                </p>
                <button
                  type="button"
                  className="login-resend-button"
                  onClick={() => {
                    setStep("request");
                    setFormError(null);
                    setStatusMessage(null);
                    setOtp("");
                    setResendSeconds(0);
                  }}
                  disabled={submitting}
                >
                  Use a different login ID
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
