import { useCallback, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { gsap } from "../../utils/animations";
import { prefersReducedMotion } from "../../utils/reducedMotion";
import wordmarkLight from "../../assets/images/edwins-lab-wordmark-light.png";
import { Close, Mail } from "../common/Icons";
import "./MenuOverlay.css";

export default function MenuOverlay({
  open,
  onClose,
  links,
  menuButtonRef,
}) {
  const overlayRef = useRef(null);
  const closeRef = useRef(null);
  const hasOpenedRef = useRef(false);
  const timelineRef = useRef(null);

  const closeMenu = useCallback(() => {
    onClose();
  }, [onClose]);

  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return undefined;

    if (!open) {
      if (hasOpenedRef.current) {
        if (prefersReducedMotion()) {
          gsap.set(overlay, { autoAlpha: 0 });
          overlay.style.visibility = "hidden";
          overlay.style.pointerEvents = "none";
          return undefined;
        }

        const primaryTexts = overlay.querySelectorAll("[data-menu-link-text]");
        const tl = gsap.timeline();
        tl.to(overlay, {
          y: "-100%",
          borderBottomLeftRadius: "50% 12vh",
          borderBottomRightRadius: "50% 12vh",
          autoAlpha: 0,
          duration: 0.7,
          ease: "power2.in",
        })
          .to(primaryTexts, {
            autoAlpha: 0,
            y: "110%",
            duration: 0.3,
            stagger: 0.04,
          }, 0)
          .eventCallback("onComplete", () => {
            overlay.style.visibility = "hidden";
            overlay.style.pointerEvents = "none";
          });
        timelineRef.current = tl;
        return () => tl.kill();
      }

      overlay.style.visibility = "hidden";
      overlay.style.pointerEvents = "none";
      return undefined;
    }

    hasOpenedRef.current = true;
    overlay.style.visibility = "visible";
    overlay.style.pointerEvents = "auto";

    const previousOverflow = document.body.style.overflow;
    const menuButton = menuButtonRef?.current;
    const root = document.getElementById("root");
    document.body.style.overflow = "hidden";
    root?.setAttribute("inert", "");

    const focusTimer = window.setTimeout(
      () => closeRef.current?.focus(),
      80,
    );

    const primaryTexts = overlay.querySelectorAll("[data-menu-link-text]");

    if (prefersReducedMotion()) {
      gsap.set(overlay, { autoAlpha: 1, y: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 });
      gsap.set(primaryTexts, { autoAlpha: 1, y: 0 });
    } else {
      const tl = gsap.timeline();
      tl      .fromTo(
        overlay,
        { y: "-100%", borderBottomLeftRadius: "50% 12vh", borderBottomRightRadius: "50% 12vh", autoAlpha: 0 },
        { y: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, autoAlpha: 1, duration: 0.9, ease: "power2.out" },
      )
        .fromTo(
          primaryTexts,
          { autoAlpha: 0, y: "110%" },
          { autoAlpha: 1, y: 0, duration: 0.6, stagger: 0.08, ease: "power2.out" },
          "-=0.45",
        );
      timelineRef.current = tl;
    }

    const focusableSelector =
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== "Tab") return;

      const focusable = Array.from(
        overlay.querySelectorAll(focusableSelector),
      ).filter((element) => element.offsetParent !== null);
      if (!focusable.length) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      timelineRef.current?.kill();
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
      root?.removeAttribute("inert");
      menuButton?.focus();
    };
  }, [menuButtonRef, onClose, open]);

  if (typeof document === "undefined") return null;

  const primaryLinks = links.slice(0, 3);
  const secondaryLinks = links.slice(3, -1);
  const contactLink = links[links.length - 1];

  return createPortal(
    <div
      ref={overlayRef}
      id="site-menu"
      className="menu-overlay invisible fixed inset-0 z-[90] overflow-hidden bg-edwins-dark text-edwins-neutral opacity-0"
      role="dialog"
      aria-modal="true"
      aria-label="Site menu"
      aria-hidden={!open}
      inert={!open}
      style={{
        transform: "translateY(-100%)",
        borderBottomLeftRadius: "50% 12vh",
        borderBottomRightRadius: "50% 12vh",
      }}
    >
      <div className="menu-overlay__grid" aria-hidden="true" />
      <div className="relative z-10 flex min-h-full flex-col">
        <div className="flex items-center justify-between px-5 pb-6 pt-5 sm:px-8 lg:px-12 lg:pt-7">
          <a
            href="#top"
            onClick={closeMenu}
            className="inline-flex items-center gap-2"
            aria-label="Edwins Lab home"
          >
            <img
              src={wordmarkLight}
              alt="Edwins Lab"
              className="h-6 w-auto sm:h-7"
            />
          </a>
          <button
            ref={closeRef}
            type="button"
            onClick={closeMenu}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15 text-white transition-colors duration-300 hover:border-maze-lime hover:bg-maze-lime hover:text-edwins-dark"
            aria-label="Close menu"
          >
            <Close className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-1 items-center px-5 py-8 sm:px-8 lg:px-12">
          <div className="flex w-full flex-col lg:flex-row lg:items-start gap-8">
            <nav aria-label="Menu" className="menu-primary flex flex-col">
              <p
                className="mb-6 font-orbitron text-[0.625rem] font-semibold uppercase tracking-[0.24em] text-white/55"
              >
                Navigate
              </p>
              {primaryLinks.map((link) => (
                <div
                  key={link.label}
                  className="menu-link__wrap overflow-hidden"
                >
                  <a
                    href={link.href}
                    onClick={closeMenu}
                    data-menu-link-text
                    className="menu-link__text block font-orbitron font-[800] leading-[0.95] text-white uppercase tracking-tight"
                  >
                    {link.label}
                  </a>
                </div>
              ))}
            </nav>

            <div className="menu-secondary flex flex-col justify-center lg:ml-auto">
              {secondaryLinks.map((link) => (
                <a
                  key={link.label}
                  href={link.href}
                  onClick={closeMenu}
                  className="mt-4 lg:mt-0 block text-sm font-medium text-white/60 hover:text-white"
                >
                  {link.label}
                </a>
              ))}
            </div>
          </div>
        </div>

        {contactLink && (
          <div className="mx-5 mb-8 flex justify-end sm:mx-8 lg:mx-12 lg:mb-0 lg:mt-auto">
            <a
              href={contactLink.href}
              onClick={closeMenu}
              className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-[0.16em] text-white/60 hover:text-white"
            >
              {contactLink.label}
              <Mail className="h-3.5 w-3.5" />
            </a>
          </div>
        )}

        <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-5 py-5 font-poppins text-[0.6875rem] uppercase tracking-[0.16em] text-white/45 sm:px-8 lg:px-12">
          <span>Edwins Lab</span>
          <span>Learn. Build. Innovate.</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
