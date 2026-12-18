import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import { EXPLORE_INTRO_DONE_EVENT, gsap } from "../../utils/animations";
import { prefersReducedMotion } from "../../utils/reducedMotion";
import "./ExploreIntro.css";

export const EXPLORE_INTRO_ONCE_PER_SESSION = false;

export const EXPLORE_INTRO_COUNTER_DURATION = 2.4;
export const EXPLORE_INTRO_COUNTER_EASE = "power2.inOut";
export const EXPLORE_INTRO_LINE_DURATION = 0.35;
export const EXPLORE_INTRO_LINE_PAUSE = 0.15;
export const EXPLORE_INTRO_EXIT_DURATION = 0.8;
export const EXPLORE_INTRO_ROLL_DURATION = 0.12;
export const EXPLORE_INTRO_SESSION_KEY = "edwins:explore-intro";

const DIGITS = "0123456789";
const SESSION_VALUE = "1";

export default function ExploreIntro() {
  const [showing, setShowing] = useState(true);
  const panelRef = useRef(null);
  const lineRef = useRef(null);
  const hundredsRef = useRef(null);
  const hundredsStripRef = useRef(null);
  const tensRef = useRef(null);
  const tensStripRef = useRef(null);
  const onesRef = useRef(null);
  const onesStripRef = useRef(null);
  const proxyRef = useRef(null);
  const timelineRef = useRef(null);
  const exitTweenRef = useRef(null);
  const displayedRef = useRef({ ones: -1, tens: -1, hundreds: -1 });
  const lockedRef = useRef(false);
  const previousOverflowRef = useRef("");

  const restoreScroll = useCallback(() => {
    if (!lockedRef.current) return;
    document.body.style.overflow = previousOverflowRef.current;
    lockedRef.current = false;
  }, []);

  const finishExit = useCallback(() => {
    restoreScroll();
    exitTweenRef.current = null;
    if (EXPLORE_INTRO_ONCE_PER_SESSION) {
      sessionStorage.setItem(EXPLORE_INTRO_SESSION_KEY, SESSION_VALUE);
    }
    setShowing(false);
    window.dispatchEvent(new Event(EXPLORE_INTRO_DONE_EVENT));
  }, [restoreScroll]);

  const rollDigit = useCallback((stripRef, digit) => {
    const strip = stripRef.current;
    if (!strip) return;
    gsap.killTweensOf(strip);
    gsap.to(strip, {
      yPercent: -digit * 10,
      duration: EXPLORE_INTRO_ROLL_DURATION,
      ease: "power2.out",
      overwrite: true,
    });
  }, []);

  const updateCounter = useCallback(() => {
    const proxy = proxyRef.current;
    if (!proxy) return;
    const value = Math.max(0, Math.min(100, proxy.value));
    const ones = Math.floor(value) % 10;
    const tens = Math.floor(value / 10) % 10;
    const hundreds = Math.floor(value / 100) % 10;

    if (ones !== displayedRef.current.ones) {
      rollDigit(onesStripRef, ones);
      displayedRef.current.ones = ones;
    }
    if (tens !== displayedRef.current.tens) {
      rollDigit(tensStripRef, tens);
      displayedRef.current.tens = tens;
    }
    if (value >= 100) {
      if (hundredsRef.current.style.display !== "") {
        hundredsRef.current.style.display = "";
      }
      if (hundreds !== displayedRef.current.hundreds) {
        rollDigit(hundredsStripRef, hundreds);
        displayedRef.current.hundreds = hundreds;
      }
    }
  }, [rollDigit]);

  const startExit = useCallback(() => {
    if (exitTweenRef.current) return;
    const panel = panelRef.current;
    if (!panel) return;
    timelineRef.current?.kill();
    exitTweenRef.current = gsap.to(panel, {
      y: "-100%",
      borderBottomLeftRadius: 0,
      borderBottomRightRadius: 0,
      duration: EXPLORE_INTRO_EXIT_DURATION,
      ease: EXPLORE_INTRO_COUNTER_EASE,
      onComplete: finishExit,
    });
  }, [finishExit]);

  useEffect(() => {
    const panel = panelRef.current;
    const line = lineRef.current;
    if (!panel || !line) return undefined;

    proxyRef.current = { value: 0 };
    displayedRef.current = { ones: -1, tens: -1, hundreds: -1 };
    hundredsRef.current.style.display = "none";

    gsap.set([onesStripRef.current, tensStripRef.current], { yPercent: 0 });
    gsap.set(line, { width: "0%" });

    previousOverflowRef.current = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    lockedRef.current = true;

    const intro = gsap.timeline();
    intro
      .to(proxyRef.current, {
        value: 100,
        duration: EXPLORE_INTRO_COUNTER_DURATION,
        ease: EXPLORE_INTRO_COUNTER_EASE,
        onUpdate: updateCounter,
      })
      .to(line, {
        width: "100%",
        duration: EXPLORE_INTRO_LINE_DURATION,
        ease: "power2.out",
      })
      .to({}, { duration: EXPLORE_INTRO_LINE_PAUSE })
      .to(panel, {
        y: "-100%",
        borderBottomLeftRadius: 0,
        borderBottomRightRadius: 0,
        duration: EXPLORE_INTRO_EXIT_DURATION,
        ease: EXPLORE_INTRO_COUNTER_EASE,
        onComplete: finishExit,
      });
    timelineRef.current = intro;

    const onClick = () => startExit();
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        startExit();
      }
    };

    panel.addEventListener("click", onClick);
    document.addEventListener("keydown", onKeyDown);

    return () => {
      panel.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKeyDown);
      timelineRef.current?.kill();
      exitTweenRef.current?.kill();
      restoreScroll();
    };
  }, [updateCounter, finishExit, startExit, restoreScroll]);

  if (prefersReducedMotion()) return null;
  if (
    EXPLORE_INTRO_ONCE_PER_SESSION &&
    sessionStorage.getItem(EXPLORE_INTRO_SESSION_KEY) === SESSION_VALUE
  ) {
    return null;
  }

  if (!showing) return null;

  return createPortal(
    <div
      ref={panelRef}
      className="explore-intro"
      role="status"
      aria-label="Loading the explore page"
    >
      <span className="explore-intro__sr">Loading the explore page</span>
      <div className="explore-intro__plaque">
        <span className="explore-intro__label" aria-hidden="true">
          LOADING
        </span>
        <div className="explore-intro__counter" aria-hidden="true">
          <div
            ref={hundredsRef}
            className="explore-intro__column explore-intro__column--hundreds"
            style={{ display: "none" }}
          >
            <div ref={hundredsStripRef} className="explore-intro__strip">
              {DIGITS.split("").map((digit) => (
                <span key={digit} className="explore-intro__digit">
                  {digit}
                </span>
              ))}
            </div>
          </div>
          <div ref={tensRef} className="explore-intro__column">
            <div ref={tensStripRef} className="explore-intro__strip">
              {DIGITS.split("").map((digit) => (
                <span key={digit} className="explore-intro__digit">
                  {digit}
                </span>
              ))}
            </div>
          </div>
          <div ref={onesRef} className="explore-intro__column">
            <div ref={onesStripRef} className="explore-intro__strip">
              {DIGITS.split("").map((digit) => (
                <span key={digit} className="explore-intro__digit">
                  {digit}
                </span>
              ))}
            </div>
          </div>
          <span className="explore-intro__percent">%</span>
          <div ref={lineRef} className="explore-intro__line" aria-hidden="true" />
        </div>
      </div>
    </div>,
    document.body,
  );
}
