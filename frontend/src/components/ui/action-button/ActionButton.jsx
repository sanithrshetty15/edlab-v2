import { useEffect, useRef } from "react";
import { actionButton, liveButton } from "./action-button.js";
import "./tokens.css";
import "./action-button.css";
import "./action-button-theme.css";

const VARIANTS = {
  filled: "filled",
  outline: "bordered",
  ghost: "ghost",
  danger: "danger",
};

export function ActionButton({
  as,
  href,
  variant = "filled",
  idleLabel,
  loadingLabel = "Working",
  successLabel = "Done",
  errorLabel = "Try again",
  onAction,
  onSuccess,
  successHoldMs = 700,
  spinnerDelay = 150,
  minBusy = 500,
  disabled = false,
  type = "button",
  className = "",
  size = "md",
  children,
  ...props
}) {
  const buttonRef = useRef(null);
  const actionRef = useRef(onAction);
  const successRef = useRef(onSuccess);
  const successTimerRef = useRef(0);
  const pendingResultRef = useRef(null);

  useEffect(() => {
    actionRef.current = onAction;
  }, [onAction]);

  useEffect(() => {
    successRef.current = onSuccess;
  }, [onSuccess]);

  useEffect(() => {
    const button = buttonRef.current;
    if (!button) return undefined;

    const portal = button.closest(".lab-app");
    if (
      portal ||
      document.body.classList.contains("login-mode") ||
      document.body.classList.contains("app-mode") ||
      document.body.classList.contains("password-mode")
    ) {
      button.setAttribute("data-theme", "dark");
    }

    button.dataset.state = "idle";

    const disposeAction = actionButton(
      button,
      async (event) => {
        const result = await actionRef.current?.(event);
        pendingResultRef.current = { result };
        return result;
      },
      {
        spinnerDelay,
        minBusy,
        hold: Math.max(successHoldMs + 100, 900),
      },
    );
    const disposeLive = liveButton(button);

    const observer = new MutationObserver(() => {
      const state = button.dataset.state;
      if (state !== "success") {
        window.clearTimeout(successTimerRef.current);
        successTimerRef.current = 0;
        if (state === "pending" || state === "loading" || state === "error") {
          pendingResultRef.current = null;
        }
        return;
      }
      if (pendingResultRef.current === null || successTimerRef.current) return;
      const { result } = pendingResultRef.current;
      successTimerRef.current = window.setTimeout(() => {
        successTimerRef.current = 0;
        pendingResultRef.current = null;
        successRef.current?.(result);
      }, successHoldMs);
    });
    observer.observe(button, { attributes: true, attributeFilter: ["data-state"] });

    return () => {
      observer.disconnect();
      window.clearTimeout(successTimerRef.current);
      successTimerRef.current = 0;
      pendingResultRef.current = null;
      disposeLive();
      disposeAction();
      button.removeAttribute("data-theme");
    };
  }, [minBusy, spinnerDelay, successHoldMs]);

  const Component = as || (href ? "a" : "button");
  const isButton = Component === "button";
  const componentProps = isButton
    ? { type, disabled }
    : { href, "aria-disabled": disabled || undefined };

  return (
    <Component
      ref={buttonRef}
      className={`ui-btn ${className}`.trim()}
      data-variant={VARIANTS[variant] || VARIANTS.filled}
      data-size={size}
      {...componentProps}
      {...props}
    >
      <span className="ui-btn__face" data-face="idle">
        {children ?? idleLabel}
      </span>
      <span className="ui-btn__face" data-face="loading">
        {loadingLabel}
      </span>
      <span className="ui-btn__face" data-face="success">
        {successLabel}
      </span>
      <span className="ui-btn__face" data-face="error">
        {errorLabel}
      </span>
    </Component>
  );
}

export default ActionButton;
