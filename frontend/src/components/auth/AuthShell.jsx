import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import { createArt, layoutForView } from "./authArt";
import { PenguinMark } from "./AuthGraphics";
import { ArrowLeftIcon } from "../app/AppIcons";
import { navigate } from "../../utils/router";
import portrait from "../../assets/images/edwins-portrait.png";
import "./auth.css";

const WORD = "EDWINS LAB";
const PENGUIN_COLORS = [
  ["#b3ef31", "#f5f5f1"],
  ["#f5f5f1", "#b3ef31"],
  ["#dff7a0", "#3f6212"],
  ["#8fd61f", "#e4f9ad"],
  ["#b3ef31", "#f5f5f1"],
];

function prefersReducedNow() {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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

export default function AuthShell({ view, layout, busy = false, renderView, onBack }) {
  const reduced = usePrefersReducedMotion();
  const [initial] = useState(() => ({
    intro: !prefersReducedNow(),
    view,
    layout,
  }));

  const rootRef = useRef(null);
  const cardRef = useRef(null);
  const svgRef = useRef(null);
  const artRef = useRef(null);
  const panelRef = useRef(null);
  const brandRef = useRef(null);
  const splashRef = useRef(null);
  const introTlRef = useRef(null);
  const shownRef = useRef(view);
  const layoutPropRef = useRef(layout);
  const introActiveRef = useRef(initial.intro);

  const [intro, setIntro] = useState(initial.intro);
  const [shown, setShown] = useState(view);
  const [layoutName, setLayoutName] = useState(initial.intro ? "splash" : layout);

  useLayoutEffect(() => {
    layoutPropRef.current = layout;
  }, [layout]);

  useLayoutEffect(() => {
    shownRef.current = shown;
  }, [shown]);

  useLayoutEffect(() => {
    const art = createArt(svgRef.current, { animateIdle: !prefersReducedNow() });
    artRef.current = art;
    art.set(initial.intro ? "splash" : initial.layout);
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
    const brand = brandRef.current;
    if (!art || !root || !panel || !splash || !brand) return undefined;

    const ctx = gsap.context(() => {
      const q = gsap.utils.selector(root);
      const group = q(".ax-splash__group")[0];
      const penguin = q(".ax-splash__penguin")[0];
      const bodyEls = q(".ax-splash__penguin [data-pg='body']");
      const bellyEls = q(".ax-splash__penguin [data-pg='belly']");
      const logo = q(".ax-splash__logo")[0];
      const word = q(".ax-splash__word")[0];
      const letters = q(".ax-splash__word span");
      const ins = q("[data-in]");

      art.set("splash");
      gsap.set(splash, { backgroundColor: "#161616" });
      gsap.set(group, { clearProps: "transform", transformOrigin: "0% 0%" });
      const groupRect = group.getBoundingClientRect();
      const brandRect = brand.getBoundingClientRect();
      const wordWidth = word.getBoundingClientRect().width;
      const dx = brandRect.left - groupRect.left;
      const dy = brandRect.top - groupRect.top;
      const scale = brandRect.height / groupRect.height;
      const markCenter = groupRect.width - wordWidth - 14;

      gsap.set(panel, { opacity: 1 });
      gsap.set(ins, { opacity: 0, y: 18 });
      gsap.set(brand, { opacity: 0, transition: "none" });
      gsap.set(penguin, { opacity: 0, scale: 0.3, transformOrigin: "50% 60%" });
      gsap.set(bodyEls, { fill: PENGUIN_COLORS[0][0] });
      gsap.set(bellyEls, { fill: PENGUIN_COLORS[0][1] });
      gsap.set(logo, { opacity: 0, scale: 0.5 });
      gsap.set(letters, { opacity: 0, y: 8 });
      gsap.set(group, { x: (groupRect.width - markCenter) / 2 });

      const tl = gsap.timeline({
        onComplete: () => {
          introActiveRef.current = false;
          introTlRef.current = null;
          gsap.set(brand, { clearProps: "opacity,transition" });
          gsap.set(ins, { clearProps: "opacity,transform" });
          setLayoutName(layoutPropRef.current);
          setIntro(false);
        },
      });
      introTlRef.current = tl;

      tl.to(penguin, { opacity: 1, scale: 1, duration: 0.55, ease: "back.out(2.2)" }, 0.25);
      tl.to(penguin, { keyframes: { rotate: [-8, 8, -6, 6, 0] }, duration: 1.5, ease: "sine.inOut" }, 0.7);
      PENGUIN_COLORS.slice(1).forEach((pair, i) => {
        tl.to(bodyEls, { fill: pair[0], duration: 0.28, ease: "power1.inOut" }, 0.7 + i * 0.32);
        tl.to(bellyEls, { fill: pair[1], duration: 0.28, ease: "power1.inOut" }, 0.7 + i * 0.32);
      });
      tl.to(penguin, { opacity: 0, scale: 0.35, duration: 0.3, ease: "power2.in" }, 2.1);
      tl.to(logo, { opacity: 1, scale: 1, duration: 0.55, ease: "back.out(1.8)" }, 2.15);
      tl.to(letters, { opacity: 1, y: 0, duration: 0.3, stagger: 0.055, ease: "power2.out" }, 2.65);
      tl.to(group, { x: 0, duration: 0.7, ease: "power2.out" }, 2.65);
      tl.add("out", 3.9);
      tl.call(() => setLayoutName(layoutPropRef.current), null, "out");
      tl.add(art.to(layoutPropRef.current, { duration: 1.3, ease: "power3.inOut" }), "out");
      tl.to(splash, { backgroundColor: "rgba(22,22,22,0)", duration: 0.9, ease: "power2.inOut" }, "out+=0.1");
      tl.to(group, { x: dx, y: dy, scale, duration: 1, ease: "power3.inOut" }, "out");
      tl.set(group, { opacity: 0 }, "out+=1.02");
      tl.set(brand, { opacity: 1 }, "out+=1.02");
      tl.to(ins, { opacity: 1, y: 0, duration: 0.55, stagger: 0.07, ease: "power3.out" }, "out+=0.85");
    }, root);

    return () => {
      introTlRef.current = null;
      ctx.revert();
    };
  }, [initial]);

  useEffect(() => {
    if (introActiveRef.current) return;
    const art = artRef.current;
    if (!art) return;
    setLayoutName(layout);
    if (art.name === layout) return;
    if (reduced) art.set(layout);
    else art.to(layout, { duration: 0.95, ease: "power3.inOut" });
  }, [layout, reduced]);

  useEffect(() => {
    const art = artRef.current;
    if (art && !reduced) art.setBusy(busy);
  }, [busy, reduced]);

  useEffect(() => {
    if (view === shownRef.current) return undefined;
    if (reduced || !panelRef.current) {
      setShown(view);
      return undefined;
    }
    const tween = gsap.to(panelRef.current, {
      opacity: 0,
      y: -14,
      duration: 0.26,
      ease: "power2.in",
      onComplete: () => setShown(view),
    });
    return () => {
      tween.kill();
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

  const skipIntro = () => {
    const tl = introTlRef.current;
    if (tl && tl.time() < tl.labels.out) tl.seek("out");
  };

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

        <a
          className="ax-brand"
          ref={brandRef}
          href="/"
          aria-label="Edwins Lab home"
          onClick={(event) => {
            event.preventDefault();
            navigate("/");
          }}
        >
          <img className="ax-brand__mark" src={portrait} alt="" />
          <span className="ax-brand__text">{WORD}</span>
        </a>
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
        <div className="ax-splash" ref={splashRef} onClick={skipIntro} aria-hidden="true">
          <div className="ax-splash__group">
            <div className="ax-splash__mark">
              <PenguinMark className="ax-splash__penguin" />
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