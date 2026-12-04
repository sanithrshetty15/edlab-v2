import { navigate } from "./router";
import { prefersReducedMotion } from "./reducedMotion";

export function shouldHandleLandingLink(event) {
  if (!event) return true;
  if (event.defaultPrevented) return false;
  if (typeof event.button === "number" && event.button !== 0) return false;
  return !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
}

export function scrollToLandingHash(href) {
  if (typeof window === "undefined") return;

  const id = href.replace(/^#/, "");
  const behavior = prefersReducedMotion() ? "auto" : "smooth";

  if (!id || id === "top") {
    window.scrollTo({ top: 0, left: 0, behavior });
  } else {
    document.getElementById(id)?.scrollIntoView({ behavior, block: "start" });
  }

  if (window.location.hash !== href) {
    window.history.pushState(null, "", href);
  }
}

export function runLandingLink(event) {
  if (!shouldHandleLandingLink(event)) return { handled: false };
  event.preventDefault();

  return new Promise((resolve) => {
    window.setTimeout(() => resolve({ handled: true }), 400);
  });
}

export function finishLandingLink(result, href) {
  if (!result?.handled || typeof window === "undefined" || !href) return;

  if (href.startsWith("#")) {
    scrollToLandingHash(href);
    return;
  }

  if (/^(mailto:|tel:|https?:\/\/)/i.test(href)) {
    window.location.href = href;
    return;
  }

  navigate(href);
}
