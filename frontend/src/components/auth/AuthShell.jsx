import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import { createArt, layoutForView } from "./authArt";
import { ArrowLeftIcon } from "../app/AppIcons";
import portrait from "../../assets/images/edwins-portrait.png";
import wordmarkLight from "../../assets/images/edwins-lab-wordmark-light.png";
import "./auth.css";

const SPLASH_KEY = "edwins_auth_splash_seen";
const WORD = "EDWINS LAB";

function prefersReducedNow() {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function readSplashSeen() {
  try {
    return window.sessionStorage.getItem(SPLASH_KEY) === "1";
  } catch {
    return false;
  }
}

function markSplashSeen() {
  try {
    window.sessionStorage.setItem(SPLASH_KEY, "1");
  } catch {
    return;
  }
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(prefersReducedNow);
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const listener = (event) => setReduced(event.matches);
    query.addEventListener("change", listener);
    return () => query.removeEventListener("change", listener);
  }, []);
  return reduced;
}

export default function AuthShell({ view, renderView, onBack }) {
  const reduced = usePrefersReducedMotion();
  const [initial] = useState(() => ({
    intro: !prefersReducedNow() && !readSplashSeen(),
    view,
  }));

  const rootRef = useRef(null);
  const cardRef = useRef(null);
  const svgRef = useRef(null);
  const artRef = useRef(null);
  const panelRef = useRef(null);
  const logoRef = useRef(null);
  const splashRef = useRef(null);
  const shownRef = useRef(view);
  const viewRef = useRef(view);
  const introActiveRef = useRef(initial.intro);

  const [intro, setIntro] = useState(initial.intro);
  const [shown, setShown] = useState(view);
  const [layoutName, setLayoutName] = useState(
    initial.intro ? "splash" : layoutForView(view),
  );

  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  useLayoutEffect(() => {
    shownRef.current = shown;
  }, [shown]);

  useLayoutEffect(() => {
    const art = createArt(svgRef.current, { animateIdle: !prefersReducedNow() });
    artRef.current = art;
    art.set(initial.intro ? "splash" : layoutForView(initial.view));
    if (!prefersReducedNow()) art.start();
    return () => {
      art.destroy();
      artRef.current = null;
    };
  }, [initial]);

  useLayoutEffect(() => {
    if (!initial.intro) return undefined;
    const art = artRef.current;
    const root = rootRef.current;
    const panel = panelRef.current;
    const splash = splashRef.current;
    const logoEl = logoRef.current;
    if (!art || !root || !panel || !splash || !logoEl) return undefined;

    const ctx = gsap.context(() => {
      const q = gsap.utils.selector(root);
      const group = q(".ax-splash__group")[0];
      const leafA = q(".ax-splash__leaf--a")[0];
      const leafB = q(".ax-splash__leaf--b")[0];
      const logo = q(".ax-splash__logo")[0];
      const word = q(".ax-splash__word")[0];
      const letters = q(".ax-splash__word span");
      const ins = q("[data-in]");

      art.set("splash");
      gsap.set(splash, { backgroundColor: "#161616" });
      gsap.set(group, { clearProps: "transform" });
      const groupRect = group.getBoundingClientRect();
      const logoRect = logoEl.getBoundingClientRect();
      const wordWidth = word.getBoundingClientRect().width;
      const dx = logoRect.left + 40 - (groupRect.left + groupRect.width / 2);
      const dy = logoRect.top + logoRect.height / 2 - (groupRect.top + groupRect.height / 2);
      const scale = Math.max(0.22, (logoRect.height / groupRect.height) * 1.5);

      gsap.set(panel, { opacity: 1 });
      gsap.set(ins, { opacity: 0, y: 18 });
      gsap.set([leafA, leafB], { opacity: 0, scale: 0.4, transformOrigin: "50% 50%" });
      gsap.set(leafA, { x: -90, y: -60, rotate: -60 });
      gsap.set(leafB, { x: 90, y: 60, rotate: 120 });
      gsap.set(logo, { opacity: 0, scale: 0.7 });
      gsap.set(letters, { opacity: 0, y: 8 });
      gsap.set(group, { x: wordWidth / 2 + 7 });

      const tl = gsap.timeline({
        onComplete: () => {
          markSplashSeen();
          introActiveRef.current = false;
          gsap.set(ins, { clearProps: "opacity,transform" });
          setIntro(false);
        },
      });

      tl.to([leafA, leafB], { x: 0, y: 0, rotate: (i) => (i ? 180 : 0), scale: 1, opacity: 1, duration: 0.9, ease: "power3.out" }, 0.3)
        .to([leafA, leafB], { opacity: 0, scale: 0.8, duration: 0.3, ease: "power1.in" }, 1.15)
        .to(logo, { opacity: 1, scale: 1, duration: 0.45, ease: "back.out(1.6)" }, 1.1)
        .to(letters, { opacity: 1, y: 0, duration: 0.3, stagger: 0.055, ease: "power2.out" }, 1.55)
        .to(group, { x: 0, duration: 0.6, ease: "power2.out" }, 1.55)
        .add("out", 2.9)
        .call(() => setLayoutName(layoutForView(viewRef.current)), null, "out")
        .add(art.to(layoutForView(viewRef.current), { duration: 1.3, ease: "power3.inOut" }), "out")
        .to(splash, { backgroundColor: "rgba(22,22,22,0)", duration: 0.9, ease: "power2.inOut" }, "out+=0.1")
        .to(letters, { opacity: 0, duration: 0.25 }, "out")
        .to(group, { x: dx, y: dy, scale, duration: 1, ease: "power3.inOut" }, "out")
        .to(group, { opacity: 0, duration: 0.3 }, "out+=0.8")
        .to(ins, { opacity: 1, y: 0, duration: 0.55, stagger: 0.07, ease: "power3.out" }, "out+=0.85");
    }, root);

    return () => ctx.revert();
  }, [initial]);

  useEffect(() => {
    if (view === shownRef.current) return undefined;
    const art = artRef.current;
    const nextLayout = layoutForView(view);
    const sameLayout = layoutForView(shownRef.current) === nextLayout;
    setLayoutName(nextLayout);

    if (reduced || !art || !panelRef.current) {
      if (art) art.set(nextLayout);
      setShown(view);
      return undefined;
    }

    const tl = gsap.timeline();
    if (!sameLayout) tl.add(art.to(nextLayout, { duration: 0.95, ease: "power3.inOut" }), 0);
    tl.to(panelRef.current, { opacity: 0, y: -14, duration: 0.26, ease: "power2.in", onComplete: () => setShown(view) }, 0);
    return () => {
      tl.kill();
    };
  }, [view, reduced]);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel || introActiveRef.current) return undefined;
    if (reduced) {
      gsap.set(panel, { opacity: 1, y: 0 });
      return undefined;
    }
    const ctx = gsap.context(() => {
      const ins = panel.querySelectorAll("[data-in]");
      const env = panel.querySelector("[data-envelope]");
      gsap.set(panel, { opacity: 1, y: 0 });
      if (env) {
        const cardRect = cardRef.current.getBoundingClientRect();
        gsap.set(env, { clearProps: "transform" });
        const envRect = env.getBoundingClientRect();
        const dy = cardRect.top + cardRect.height / 2 - (envRect.top + envRect.height / 2);
        gsap.set(ins, { opacity: 0, y: 14 });
        gsap
          .timeline()
          .fromTo(env, { y: dy, scale: 1.2, opacity: 0 }, { scale: 2.6, opacity: 1, duration: 0.55, ease: "back.out(1.7)" })
          .to(env, { y: 0, scale: 1, duration: 0.75, ease: "power3.inOut" }, "+=0.45")
          .to(ins, { opacity: 1, y: 0, duration: 0.45, stagger: 0.07, ease: "power3.out" }, "-=0.3");
        return;
      }
      gsap.fromTo(ins, { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.5, stagger: 0.07, ease: "power3.out" });
    }, panel);
    return () => ctx.revert();
  }, [shown, reduced]);

  const panelLayout = layoutForView(shown);

  return (
    <div className="ax-root" ref={rootRef}>
      <div className="ax-card" ref={cardRef} data-layout={layoutName}>
        <svg className="ax-art" ref={svgRef} viewBox="0 0 400 800" preserveAspectRatio="none" aria-hidden="true" focusable="false">
          {Array.from({ length: 6 }, (_, i) => (
            <path key={i} data-band="" d="M0 0Z" />
          ))}
          <path data-sheet="" d="M0 0Z" />
        </svg>

        <div className="ax-logo" ref={logoRef}>
          <img src={wordmarkLight} alt="Edwins Lab" />
        </div>
        <button
          type="button"
          className="ax-back"
          onClick={onBack}
          tabIndex={layoutName === "alt" ? 0 : -1}
          aria-hidden={layoutName === "alt" ? undefined : "true"}
        >
          <ArrowLeftIcon className="ax-back__icon" /> Back
        </button>

        <div className={`ax-panel ax-panel--${panelLayout}`} key={shown} ref={panelRef}>
          {renderView(shown)}
        </div>
      </div>

      {intro && (
        <div className="ax-splash" ref={splashRef} aria-hidden="true">
          <div className="ax-splash__group">
            <div className="ax-splash__mark">
              <svg className="ax-splash__leaf ax-splash__leaf--a" viewBox="0 0 40 64" width="40" height="64">
                <path d="M20 2 C34 16 36 40 20 62 C4 40 6 16 20 2 Z" fill="#b3ef31" />
              </svg>
              <svg className="ax-splash__leaf ax-splash__leaf--b" viewBox="0 0 40 64" width="40" height="64">
                <path d="M20 2 C34 16 36 40 20 62 C4 40 6 16 20 2 Z" fill="#dff7a0" />
              </svg>
              <img className="ax-splash__logo" src={portrait} alt="" />
            </div>
            <div className="ax-splash__word">
              {WORD.split("").map((char, i) => (
                <span key={i}>{char === " " ? "\u00a0" : char}</span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}