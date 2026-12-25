import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { gsap } from "gsap";
import { CheckBadge } from "./AuthGraphics";
import "./auth.css";

function SuccessScreen({ title, subtitle }) {
  return (
    <div className="ax-root ax-success" role="status" aria-live="polite">
      <div className="ax-card ax-card--success">
        <div className="ax-success__inner">
          <CheckBadge />
          <h1 className="ax-title ax-title--plain ax-success__title">{title}</h1>
          <p className="ax-sub ax-sub--plain">{subtitle}</p>
        </div>
      </div>
    </div>
  );
}

export function showAuthSuccess({ title, subtitle, onNavigate, holdMs = 1500 }) {
  const reduced =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => {
    root.render(<SuccessScreen title={title} subtitle={subtitle} />);
  });

  const overlay = host.firstElementChild;
  const parts = overlay.querySelectorAll(".ax-success__title, .ax-sub");
  if (!reduced) {
    gsap.fromTo(parts, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.5, stagger: 0.1, delay: 0.35, ease: "power3.out" });
  }

  gsap.delayedCall(reduced ? 0.6 : holdMs / 1000, () => {
    if (onNavigate) onNavigate();
    gsap.to(overlay, {
      opacity: 0,
      duration: reduced ? 0.01 : 0.6,
      delay: 0.15,
      ease: "power2.inOut",
      onComplete: () => {
        root.unmount();
        host.remove();
      },
    });
  });
}