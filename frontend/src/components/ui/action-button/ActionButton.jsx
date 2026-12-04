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
  variant = "filled",
  idleLabel,
  loadingLabel = "Working",
  successLabel = "Done",
  errorLabel = "Try again",
  onAction,
  onSuccess,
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

    const disposeAction = actionButton(button, async (event) => {
      const result = await actionRef.current?.(event);
      successRef.current?.(result);
      return result;
    });
    const disposeLive = liveButton(button);

    return () => {
      disposeLive();
      disposeAction();
      button.removeAttribute("data-theme");
    };
  }, []);

  return (
    <button
      ref={buttonRef}
      type={type}
      className={`ui-btn ${className}`.trim()}
      data-variant={VARIANTS[variant] || VARIANTS.filled}
      data-size={size}
      disabled={disabled}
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
    </button>
  );
}

export default ActionButton;
