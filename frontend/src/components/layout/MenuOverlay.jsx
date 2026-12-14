import { useCallback, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { gsap } from "../../utils/animations";
import { prefersReducedMotion } from "../../utils/reducedMotion";
import wordmarkLight from "../../assets/images/edwins-lab-wordmark-light.png";
import { Close } from "../common/Icons";
import { socialLinks } from "../../content/labContent";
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
          hasOpenedRef.current = false;
          return undefined;
        }

        const tl = gsap.timeline({
          onComplete: () => {
            overlay.style.visibility = "hidden";
            overlay.style.pointerEvents = "none";
            hasOpenedRef.current = false;
          },
        });
        tl.to(overlay, {
          y: "-100%",
          borderBottomLeftRadius: "50% 12vh",
          borderBottomRightRadius: "50% 12vh",
          autoAlpha: 0,
          duration: 0.5,
          ease: "power2.in",
        });
        timelineRef.current = tl;
        return () => tl.kill();
      }

      overlay.style.visibility = "hidden";
      overlay.style.pointerEvents = "none";
      hasOpenedRef.current = false;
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

    if (prefersReducedMotion()) {
      gsap.set(overlay, { autoAlpha: 1, y: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 });
      gsap.set(overlay.querySelectorAll(".menu-link"), { autoAlpha: 1, y: 0, transform: "none" });
    } else {
      const tl = gsap.timeline();

      tl.fromTo(
        overlay,
        { y: "-100%", borderBottomLeftRadius: "20px", borderBottomRightRadius: "20px", autoAlpha: 0 },
        { y: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, autoAlpha: 1, duration: 0.7, ease: "power3.out" },
      );

      const linkElements = overlay.querySelectorAll(".menu-link:not(.menu-link__bottom)");
      tl.fromTo(
        linkElements,
        { autoAlpha: 0, y: "110%", transform: "skewY(-6deg)" },
        { autoAlpha: 1, y: 0, transform: "skewY(0deg)" },
        { stagger: 0.06, ease: "power3.out", start: 0.4 }
      );

      tl.to(
        overlay.querySelectorAll(".menu-link__bottom"),
        { autoAlpha: 1, duration: 0.6, ease: "power3.out", start: 0.55 }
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

  const isMobile = typeof window !== "undefined" && window.innerWidth <= 639;

  return createPortal(
    <div
      ref={overlayRef}
      id="site-menu"
      className={["menu-overlay", isMobile && "menu-overlay--mobile"].filter(Boolean).join(" ")}
      role="dialog"
      aria-modal="true"
      aria-label="Site menu"
      aria-hidden={!open}
      inert={!open}
      style={{
        transform: "translateY(-100%)",
        borderBottomLeftRadius: "20px",
        borderBottomRightRadius: "20px",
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
              <div className="menu-overlink-list">
                {links.map((link) => (
                  <div
                    key={link.label}
                    className="menu-link__wrap"
                  >
                    <a
                      href={link.href}
                      onClick={closeMenu}
                      className="menu-link"
                    >
                      {link.label}
                    </a>
                  </div>
                ))}
              </div>
              {links.length > 4 && (
                <div className="menu-link__bottom">
                  {links.slice(4).map((link) => (
                    <a
                      key={link.label}
                      href={link.href}
                      onClick={closeMenu}
                      className="menu-link__bottom"
                    >
                      {link.label}
                    </a>
                  ))}
                </div>
              )}
            </nav>
          </div>
        </div>

        <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-5 py-5 font-poppins text-[0.6875rem] uppercase tracking-[0.16em] text-white/45 sm:px-8 lg:px-12">
          <span>Edwins Lab</span>
          <span>Learn. Build. Innovate.</span>
        </div>

        {socialLinks.length > 0 && (
          <div className="menu-link__bottom">
            <div className="grid grid-cols-2 gap-2 text-[0.75rem]">
              {socialLinks.map((link) => (
                <a
                  key={link.id}
                  href={link.href}
                  onClick={closeMenu}
                  className="menu-link__bottom"
                  {...(link.external && { target: "_blank", rel: "noopener noreferrer" })}
                >
                  {link.label}
                </a>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}