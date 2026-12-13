import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Container, Button } from "../components/common";
import { ArrowDown, ArrowRight, ArrowUpRight } from "../components/common/Icons";
import { hero } from "../content/labContent";
import { gsap, SITE_REVEAL_EVENT } from "../utils/animations";
import { prefersReducedMotion } from "../utils/reducedMotion";
import { navigate } from "../utils/router";

const HERO_PHRASES = [
  "Build. Explore. Contribute.",
  "Where curiosity meets open source.",
  "A student space to explore technology.",
  "Test ideas. Build together.",
  "Linux. Open source. Hands-on.",
  "Contribute what you learn.",
];

const TYPE_INTERVAL = 55;
const HOLD_INTERVAL = 2200;
const DELETE_INTERVAL = 22;
const POINTER_POINTS = 36;
const MAX_PIXEL_RATIO = 1.5;
const INK_FADE_MS = 500;
const INK_IDLE_MS = 120;
const INK_GROW_MS = 80;
const INK_MOVE_THRESHOLD_SQ = 9;
const INK_BASE_RADIUS = 2;
const INK_EXTRA_RADIUS = 46;

function TypedHeadline({ phrases }) {
  const [reducedMotion] = useState(prefersReducedMotion);
  const [phraseIndex, setPhraseIndex] = useState(0);
  const [text, setText] = useState(() => (reducedMotion ? phrases[0] : ""));
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (reducedMotion) return undefined;

    const phrase = phrases[phraseIndex] ?? "";

    if (!deleting) {
      if (text.length < phrase.length) {
        const timeout = window.setTimeout(() => {
          setText(phrase.slice(0, text.length + 1));
        }, TYPE_INTERVAL);
        return () => window.clearTimeout(timeout);
      }

      const timeout = window.setTimeout(() => setDeleting(true), HOLD_INTERVAL);
      return () => window.clearTimeout(timeout);
    }

    if (text.length > 0) {
      const timeout = window.setTimeout(() => {
        setText(phrase.slice(0, text.length - 1));
      }, DELETE_INTERVAL);
      return () => window.clearTimeout(timeout);
    }

    const timeout = window.setTimeout(() => {
      setPhraseIndex((index) => (index + 1) % phrases.length);
      setDeleting(false);
    }, 220);
    return () => window.clearTimeout(timeout);
  }, [deleting, phraseIndex, phrases, reducedMotion, text]);

  return (
    <h1 id="hero-title" className="hero__headline" data-hero-headline>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {phrases[phraseIndex]}
      </span>
      <span className="hero__headline-text" aria-hidden="true">
        {text}
        <span className="hero__caret" aria-hidden="true" />
      </span>
    </h1>
  );
}

function InkCursor({ sectionRef }) {
  const canvasRef = useRef(null);
  const [reducedMotion] = useState(prefersReducedMotion);

  useEffect(() => {
    if (reducedMotion) return undefined;

    const section = sectionRef.current;
    const canvas = canvasRef.current;
    if (!section || !canvas) return undefined;

    const context = canvas.getContext("2d");
    if (!context) return undefined;

    const interactiveSelector =
      "a, button, input, textarea, select, label, [role='button']";
    const pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    const points = Array.from({ length: POINTER_POINTS }, () => ({ x: 0, y: 0 }));
    const target = { x: 0, y: 0 };
    const press = { x: 0, y: 0 };
    let width = 1;
    let height = 1;
    let pressed = false;
    let moved = false;
    let inView = true;
    let running = false;
    let frameId = 0;
    let strength = 0;
    let lastMove = 0;
    let lastFrame = 0;

    const paintBlank = () => {
      context.fillStyle = "#000000";
      context.fillRect(0, 0, width, height);
    };

    const resize = () => {
      const rect = section.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      paintBlank();
    };

    const stop = () => {
      running = false;
      cancelAnimationFrame(frameId);
      frameId = 0;
      strength = 0;
      paintBlank();
    };

    const render = (now) => {
      if (!running) return;
      frameId = requestAnimationFrame(render);
      const elapsed = Math.max(0, Math.min(now - lastFrame, 100));
      lastFrame = now;
      if (document.hidden) return;

      const dragging = pressed && moved && now - lastMove < INK_IDLE_MS;
      strength = dragging
        ? Math.min(1, strength + elapsed / INK_GROW_MS)
        : Math.max(0, strength - elapsed / INK_FADE_MS);

      if (strength <= 0.02 && !dragging) {
        stop();
        return;
      }

      const newest = points[0];
      newest.x += (target.x - newest.x) * 0.24;
      newest.y += (target.y - newest.y) * 0.24;

      for (let index = 1; index < points.length; index += 1) {
        const previous = points[index - 1];
        const point = points[index];
        point.x += (previous.x - point.x) * 0.34;
        point.y += (previous.y - point.y) * 0.34;
      }

      paintBlank();
      context.fillStyle = "#ffffff";
      points.forEach((point, index) => {
        const freshness = 1 - index / points.length;
        const radius =
          (INK_BASE_RADIUS + INK_EXTRA_RADIUS * freshness * freshness) * strength;
        if (radius < 0.5) return;
        context.beginPath();
        context.arc(point.x, point.y, radius, 0, Math.PI * 2);
        context.fill();
      });
    };

    const start = () => {
      if (running || !inView) return;
      running = true;
      lastFrame = performance.now();
      frameId = requestAnimationFrame(render);
    };

    const isInteractive = (element) => {
      if (!(element instanceof Element)) return false;
      const match = element.closest(interactiveSelector);
      return Boolean(match && section.contains(match));
    };

    const beginPress = (clientX, clientY) => {
      const rect = section.getBoundingClientRect();
      press.x = clientX - rect.left;
      press.y = clientY - rect.top;
      pressed = true;
      moved = false;
    };

    const movePress = (clientX, clientY) => {
      if (!pressed) return;
      const rect = section.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;

      if (!moved) {
        const dx = x - press.x;
        const dy = y - press.y;
        if (dx * dx + dy * dy <= INK_MOVE_THRESHOLD_SQ) return;
        moved = true;
        points.forEach((point) => {
          point.x = press.x;
          point.y = press.y;
        });
        strength = 0;
      }

      target.x = x;
      target.y = y;
      lastMove = performance.now();
      start();
    };

    const endPress = () => {
      pressed = false;
      moved = false;
    };

    const onPointerMove = (event) => {
      if (event.pointerType === "touch") return;
      if (!pressed) beginPress(event.clientX, event.clientY);
      movePress(event.clientX, event.clientY);
    };

    const onPointerLeave = (event) => {
      if (event.pointerType === "touch") return;
      endPress();
    };

    const onTouchStart = (event) => {
      const touch = event.touches[0];
      if (!touch || isInteractive(event.target)) return;
      beginPress(touch.clientX, touch.clientY);
    };

    const onTouchMove = (event) => {
      const touch = event.touches[0];
      if (touch) movePress(touch.clientX, touch.clientY);
    };

    const onNativeDrag = (event) => {
      event.preventDefault();
    };

    const observer = new IntersectionObserver(
      (entries) => {
        inView = entries[0]?.isIntersecting ?? false;
        if (!inView) {
          endPress();
          stop();
        }
      },
      { threshold: 0 },
    );

    const resizeObserver = new ResizeObserver(resize);

    resize();
    observer.observe(section);
    resizeObserver.observe(section);
    section.addEventListener("pointermove", onPointerMove, { passive: true });
    section.addEventListener("pointerleave", onPointerLeave);
    section.addEventListener("touchstart", onTouchStart, { passive: true });
    section.addEventListener("touchmove", onTouchMove, { passive: true });
    section.addEventListener("dragstart", onNativeDrag);
    section.addEventListener("selectstart", onNativeDrag);
    window.addEventListener("touchend", endPress);
    window.addEventListener("touchcancel", endPress);

    return () => {
      cancelAnimationFrame(frameId);
      observer.disconnect();
      resizeObserver.disconnect();
      section.removeEventListener("pointermove", onPointerMove);
      section.removeEventListener("pointerleave", onPointerLeave);
      section.removeEventListener("touchstart", onTouchStart);
      section.removeEventListener("touchmove", onTouchMove);
      section.removeEventListener("dragstart", onNativeDrag);
      section.removeEventListener("selectstart", onNativeDrag);
      window.removeEventListener("touchend", endPress);
      window.removeEventListener("touchcancel", endPress);
    };
  }, [reducedMotion, sectionRef]);

  if (reducedMotion) return null;

  return <canvas ref={canvasRef} className="hero__ink" aria-hidden="true" />;
}

export default function Hero() {
  const sectionRef = useRef(null);

  useLayoutEffect(() => {
    if (prefersReducedMotion()) {
      const section = sectionRef.current;
      if (section) {
        const select = gsap.utils.selector(section);
        const targets = [
          select("[data-hero-headline]"),
          select("[data-hero-actions] > *"),
          select("[data-hero-chip]"),
          select("[data-hero-foot]"),
        ];
        targets.forEach(
          (t) =>
            t &&
            gsap.set(t, {
              autoAlpha: 1,
              y: 0,
              clearProps: "opacity,visibility,transform",
            }),
        );
      }
      return undefined;
    }

    const section = sectionRef.current;
    if (!section) return undefined;

    const select = gsap.utils.selector(section);
    const headline = select("[data-hero-headline]");
    const actions = select("[data-hero-actions] > *");
    const chips = select("[data-hero-chip]");
    const foot = select("[data-hero-foot]");
    const layoutParts = select("[data-hero-layout] > *");
    const grid = select(".hero__grid");

    const hiddenTargets = [headline, actions, chips, foot];
    gsap.set(hiddenTargets, { autoAlpha: 1 });

    gsap.set(headline, { y: 26 });
    gsap.set(actions, { y: 16 });
    gsap.set(chips, { y: 12 });
    gsap.set(foot, { y: 10 });

    let timeline;
    let scrollTimeline;
    let fallbackTimer;
    let started = false;

    const start = () => {
      if (started) return;
      started = true;

      window.clearTimeout(fallbackTimer);
      window.removeEventListener(SITE_REVEAL_EVENT, start);

      timeline = gsap.timeline({
        defaults: { ease: "power3.out" },
        onComplete: () => {
          scrollTimeline = gsap.timeline({
            defaults: { ease: "none" },
            scrollTrigger: {
              trigger: section,
              start: "top top",
              end: "bottom top",
              scrub: 0.7,
            },
          });

          scrollTimeline
            .to(layoutParts, { yPercent: -6, autoAlpha: 0.55 }, 0)
            .to(grid, { autoAlpha: 0.45 }, 0);
        },
      });

      timeline
        .to(headline, { autoAlpha: 1, y: 0, duration: 0.9 }, 0)
        .to(actions, { autoAlpha: 1, y: 0, duration: 0.6, stagger: 0.07 }, 0.3)
        .to(chips, { autoAlpha: 1, y: 0, duration: 0.5, stagger: 0.05 }, 0.48)
        .to(foot, { autoAlpha: 1, y: 0, duration: 0.55 }, 0.6);
    };

    const introActive = Boolean(
      document.querySelector('#root > [role="presentation"]'),
    );

    if (introActive) {
      window.addEventListener(SITE_REVEAL_EVENT, start, { once: true });
      fallbackTimer = window.setTimeout(start, 4600);
    } else {
      start();
    }

    return () => {
      window.clearTimeout(fallbackTimer);
      window.removeEventListener(SITE_REVEAL_EVENT, start);
      timeline?.kill();
      scrollTimeline?.scrollTrigger?.kill();
      scrollTimeline?.kill();
      gsap.set(hiddenTargets, {
        clearProps: "opacity,visibility,transform",
        autoAlpha: 1,
      });
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      className="hero relative overflow-hidden"
      aria-labelledby="hero-title"
    >
      <div className="hero__grid" aria-hidden="true" />
      <InkCursor sectionRef={sectionRef} />

      <Container className="hero__inner relative z-10">
        <div className="hero__layout" data-hero-layout>
          <div className="hero__lead">
            <TypedHeadline phrases={HERO_PHRASES} />
          </div>

          <div className="hero__rest">
            <div className="hero__actions" data-hero-actions>
              <Button
                href={hero.primaryCta.href}
                variant="primary"
                size="lg"
                className="hero__cta hero__cta--primary"
                onClick={(event) => {
                  if (
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                  ) {
                    return;
                  }
                  event.preventDefault();
                  navigate(hero.primaryCta.href);
                }}
              >
                <span className="hero__play" aria-hidden="true">
                  <ArrowRight className="hero__play-icon" />
                </span>
                {hero.primaryCta.label}
              </Button>
              <Button
                href={hero.secondaryCta.href}
                variant="outline"
                size="lg"
                className="hero__cta hero__cta--secondary"
              >
                {hero.secondaryCta.label}
                <ArrowUpRight className="hero__cta-arrow" />
              </Button>
            </div>

            <ul className="hero__chips">
              {hero.chips.map((chip) => (
                <li key={chip} className="hero__chip" data-hero-chip>
                  <span className="hero__chip-dot" aria-hidden="true" />
                  {chip}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="hero__footer" data-hero-foot>
          <a href="#about" className="hero__scroll group">
            <span className="hero__scroll-line" aria-hidden="true">
              <span />
            </span>
            <span>Scroll to explore</span>
            <ArrowDown className="hero__scroll-arrow" />
          </a>
        </div>
      </Container>
    </section>
  );
}