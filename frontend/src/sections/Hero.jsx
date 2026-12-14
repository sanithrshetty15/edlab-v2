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
const MAX_PIXEL_RATIO = 1.5;
const INK_RADIUS = 44; // thickness of the head
const INK_LIFE_MS = 850; // higher = longer tail
const INK_FOLLOW_MS = 55; // higher = lazier, more fluid head
const INK_SPACING_PX = 3; // distance between blobs along the trail
const INK_WOBBLE = 0.22; // raggedness of the edges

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

    const pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    const head = { x: 0, y: 0 };
    const target = { x: 0, y: 0 };
    let stamps = [];
    let width = 1;
    let height = 1;
    let tracking = false;
    let inView = true;
    let frameId = 0;
    let lastFrame = 0;
    let travelled = 0;

    // Black is invisible and white inverts, thanks to mix-blend-mode: difference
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
      cancelAnimationFrame(frameId);
      frameId = 0;
      stamps = [];
      paintBlank();
    };

    // Smooth, repeatable noise, so bumps stay where they were painted
    const noise = (distance, seed) =>
      Math.sin(distance * 0.085 + seed) * 0.6 +
      Math.sin(distance * 0.23 + seed * 2.7) * 0.4;

    const advanceHead = (now, elapsed) => {
      const ease = 1 - Math.exp(-elapsed / INK_FOLLOW_MS);
      const dx = (target.x - head.x) * ease;
      const dy = (target.y - head.y) * ease;
      const distance = Math.hypot(dx, dy);
      if (distance < 0.4) return;

      const steps = Math.ceil(distance / INK_SPACING_PX);
      for (let step = 1; step <= steps; step += 1) {
        const t = step / steps;
        travelled += distance / steps;
        stamps.push({
          x: head.x + dx * t,
          y: head.y + dy * t,
          nx: -dy / distance,
          ny: dx / distance,
          distance: travelled,
          born: now - elapsed * (1 - t),
        });
      }
      head.x += dx;
      head.y += dy;
    };

    const drawHighlight = (x, y, alpha) => {
      context.save();
      context.translate(x, y);
      context.scale(1.6, 1);
      const gradient = context.createRadialGradient(0, 0, 0, 0, 0, 8);
      gradient.addColorStop(0, `rgba(0, 0, 0, ${0.7 * alpha})`);
      gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
      context.fillStyle = gradient;
      context.beginPath();
      context.arc(0, 0, 8, 0, Math.PI * 2);
      context.fill();
      context.restore();
    };

    const render = (now) => {
      const elapsed = Math.max(0, Math.min(now - lastFrame, 50));
      lastFrame = now;

      advanceHead(now, elapsed);
      stamps = stamps.filter((stamp) => now - stamp.born < INK_LIFE_MS);
      paintBlank();

      if (stamps.length === 0) {
        // Keep running while the head is still catching up with the pointer
        const settled = Math.hypot(target.x - head.x, target.y - head.y) < 1;
        frameId = settled ? 0 : requestAnimationFrame(render);
        return;
      }

      context.fillStyle = "#ffffff";
      context.beginPath();

      stamps.forEach((stamp) => {
        const age = Math.max(0, (now - stamp.born) / INK_LIFE_MS);
        const radius = INK_RADIUS * Math.pow(1 - age, 0.85);
        const wobble = INK_WOBBLE * (0.3 + age);
        const left = radius * (1 + wobble * noise(stamp.distance, 1.3));
        const right = radius * (1 + wobble * noise(stamp.distance, 4.1));
        const size = (left + right) / 2;
        if (size < 1) return;

        const shift = (left - right) / 2;
        const x = stamp.x + stamp.nx * shift;
        const y = stamp.y + stamp.ny * shift;
        context.moveTo(x + size, y);
        context.arc(x, y, size, 0, Math.PI * 2);
      });

      context.fill();

      const newest = stamps[stamps.length - 1];
      const freshness = 1 - (now - newest.born) / INK_LIFE_MS;
      drawHighlight(newest.x, newest.y, Math.max(0, Math.min(1, freshness)));

      frameId = requestAnimationFrame(render);
    };

    const start = () => {
      if (frameId || !inView) return;
      lastFrame = performance.now();
      frameId = requestAnimationFrame(render);
    };

    const moveTo = (clientX, clientY) => {
      const rect = section.getBoundingClientRect();
      target.x = clientX - rect.left;
      target.y = clientY - rect.top;
      // On first entry, begin at the pointer instead of streaking across
      if (!tracking) {
        head.x = target.x;
        head.y = target.y;
        tracking = true;
      }
      start();
    };

    const endTracking = () => {
      tracking = false;
    };

    const onPointerMove = (event) => {
      if (event.pointerType === "touch") return;
      moveTo(event.clientX, event.clientY);
    };

    const onTouchMove = (event) => {
      const touch = event.touches[0];
      if (touch) moveTo(touch.clientX, touch.clientY);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        inView = entries[0]?.isIntersecting ?? false;
        if (!inView) {
          endTracking();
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
    section.addEventListener("pointerleave", endTracking);
    section.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", endTracking);
    window.addEventListener("touchcancel", endTracking);

    return () => {
      cancelAnimationFrame(frameId);
      observer.disconnect();
      resizeObserver.disconnect();
      section.removeEventListener("pointermove", onPointerMove);
      section.removeEventListener("pointerleave", endTracking);
      section.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", endTracking);
      window.removeEventListener("touchcancel", endTracking);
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