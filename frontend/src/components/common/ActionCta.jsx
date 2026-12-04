import { ActionButton } from "../ui/action-button/ActionButton";
import {
  finishLandingLink,
  runLandingLink,
} from "../../utils/landingLinks";
import "./action-cta.css";

const BUTTON_VARIANTS = {
  primary: "filled",
  dark: "filled",
  outline: "outline",
  light: "filled",
  ghost: "ghost",
  danger: "danger",
  nav: "ghost",
  text: "ghost",
  footer: "ghost",
  menu: "ghost",
  "menu-email": "ghost",
  signin: "ghost",
  scroll: "ghost",
};

export function ActionCta({
  as,
  href,
  variant = "primary",
  size = "md",
  className = "",
  idleLabel,
  loadingLabel,
  successLabel,
  errorLabel,
  onAction,
  onSuccess,
  successHoldMs = 700,
  minBusy = 400,
  spinnerDelay = 0,
  children,
  ...props
}) {
  const Component = as || (href ? "a" : "button");
  const isLink = Component === "a" || Boolean(href);
  const action =
    onAction ?? (isLink ? (event) => runLandingLink(event) : undefined);
  const success =
    onSuccess ??
    (isLink ? (result) => finishLandingLink(result, href) : undefined);

  return (
    <ActionButton
      as={Component}
      href={href}
      variant={BUTTON_VARIANTS[variant] || "filled"}
      size={size}
      className={`action-cta action-cta--${variant} action-cta--${size} ${className}`.trim()}
      idleLabel={idleLabel}
      loadingLabel={loadingLabel}
      successLabel={successLabel}
      errorLabel={errorLabel}
      onAction={action}
      onSuccess={success}
      successHoldMs={successHoldMs}
      minBusy={minBusy}
      spinnerDelay={spinnerDelay}
      {...props}
    >
      {children}
    </ActionButton>
  );
}

export default ActionCta;
