import { useEffect, useRef } from "react";
import { Container, Button } from "../components/common";
import { Mail } from "../components/common/Icons";
import { InstagramIcon, LinkedInIcon, XIcon } from "../components/common/SocialIcons";
import { useReveal } from "../hooks/useReveal";
import { navigation, site, footer, socialLinks } from "../content/labContent";
import wordmarkLight from "../assets/images/edwins-lab-wordmark-light.png";
import { prefersReducedMotion } from "../utils/reducedMotion";

const socialIcons = {
  linkedin: LinkedInIcon,
  instagram: InstagramIcon,
  x: XIcon,
  email: Mail,
};

const LINE_GAP = 40; // space between lines
const LINE_ANGLE = -0.6; // slope of the lines, in radians
const POINT_GAP = 14; // smaller = smoother but heavier
const REACH = 220; // size of the area the cursor affects
const PUSH = 55; // how far the lines bend away
const STIFFNESS = 0.06; // higher = snaps back faster
const DAMPING = 0.88; // closer to 1 = wobbles longer
const WAVE = 9; // height of the idle waving

function ReactiveLines() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    const context = canvas?.getContext("2d");
    if (!host || !context) return undefined;

    const still = prefersReducedMotion();
    const cos = Math.cos(LINE_ANGLE);
    const sin = Math.sin(LINE_ANGLE);
    const pointer = { x: 0, y: 0, active: false, speed: 0 };
    let width = 1;
    let height = 1;
    let lines = [];
    let frameId = 0;

    const draw = (now) => {
      context.clearRect(0, 0, width, height);
      context.beginPath();

      lines.forEach((line, lineIndex) => {
        line.points.forEach((point, index) => {
          const wave = still
            ? 0
            : Math.sin(point.u * 0.011 + lineIndex * 0.45 + now * 0.0011) * WAVE;
          const baseX = width / 2 + point.u * cos - line.v * sin - wave * sin;
          const baseY = height / 2 + point.u * sin + line.v * cos + wave * cos;

          let goal = 0;
          if (pointer.active) {
            const dx = baseX - pointer.x;
            const dy = baseY - pointer.y;
            const distance = Math.hypot(dx, dy);
            if (distance < REACH) {
              const falloff = (1 - distance / REACH) ** 2;
              const side = Math.tanh((-dx * sin + dy * cos) / 24);
              goal = side * falloff * (PUSH + pointer.speed);
            }
          }

          point.velocity += (goal - point.offset) * STIFFNESS;
          point.velocity *= DAMPING;
          point.offset += point.velocity;

          const x = baseX - point.offset * sin;
          const y = baseY + point.offset * cos;
          if (index === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        });
      });

      context.lineWidth = 1;
      context.strokeStyle = "rgba(255, 255, 255, 0.09)";
      context.stroke();

      // Lime glow on the parts of the lines near the cursor
      if (pointer.active) {
        const glow = context.createRadialGradient(
          pointer.x, pointer.y, 0,
          pointer.x, pointer.y, REACH,
        );
        glow.addColorStop(0, "rgba(197, 255, 65, 0.9)");
        glow.addColorStop(1, "rgba(197, 255, 65, 0)");
        context.lineWidth = 1.6;
        context.strokeStyle = glow;
        context.stroke();
      }

      pointer.speed *= 0.92;
    };

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = host.clientWidth;
      height = host.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);

      const half = Math.ceil(Math.hypot(width, height) / 2) + 40;
      lines = [];
      for (let v = -half; v <= half; v += LINE_GAP) {
        const points = [];
        for (let u = -half; u <= half; u += POINT_GAP) {
          points.push({ u, offset: 0, velocity: 0 });
        }
        lines.push({ v, points });
      }
      if (still) draw(0);
    };

    const loop = (now) => {
      draw(now);
      frameId = requestAnimationFrame(loop);
    };

    const onMove = (event) => {
      const rect = host.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      if (pointer.active) {
        const moved = Math.hypot(x - pointer.x, y - pointer.y);
        pointer.speed = Math.min(45, Math.max(pointer.speed, moved));
      }
      pointer.x = x;
      pointer.y = y;
      pointer.active = true;
    };

    const onLeave = () => {
      pointer.active = false;
    };

    // Only animate while the footer is on screen
    const observer = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frameId);
      if (entry.isIntersecting && !still) frameId = requestAnimationFrame(loop);
    });
    const resizeObserver = new ResizeObserver(resize);

    resize();
    observer.observe(host);
    resizeObserver.observe(host);
    if (!still) {
      host.addEventListener("pointermove", onMove, { passive: true });
      host.addEventListener("pointerleave", onLeave);
      host.addEventListener("pointercancel", onLeave);
    }

    return () => {
      cancelAnimationFrame(frameId);
      observer.disconnect();
      resizeObserver.disconnect();
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
      host.removeEventListener("pointercancel", onLeave);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
      }}
    />
  );
}

export default function Footer() {
  const revealRef = useReveal({ start: "top 90%" });
  const footerLinks = navigation.filter((item) => item.href !== "#contact");

  return (
    <footer
      ref={revealRef}
      id="contact"
      className="overflow-hidden bg-edwins-dark text-white"
      style={{ position: "relative" }}
    >
      <ReactiveLines />
      <Container className="relative z-10 pb-9 pt-20 sm:pt-24 lg:pt-28">
        <div className="grid gap-12 border-b border-white/12 pb-14 sm:pb-20 lg:grid-cols-[1.18fr_0.82fr] lg:gap-16">
          <div data-reveal>
            <p className="mb-6 inline-flex items-center gap-3 font-orbitron text-[0.625rem] font-semibold uppercase tracking-[0.22em] text-white/55">
              <span className="h-1.5 w-1.5 rounded-full bg-maze-lime" />
              Contact / The lab
            </p>
            <h2 className="max-w-[14ch] text-balance font-orbitron text-[clamp(2.5rem,5.2vw,4.75rem)] font-semibold leading-[1.02] tracking-[-0.04em]">
              {footer.ctaTitle}
            </h2>
            <p className="mt-6 max-w-[46ch] text-[0.9375rem] leading-7 text-white/60 sm:text-base">
              {footer.ctaBody}
            </p>
            <Button
              href={`mailto:${site.email}`}
              variant="primary"
              size="lg"
              className="mt-9"
            >
              <Mail className="h-4 w-4" />
              Write to the lab
            </Button>
          </div>

          <div
            data-reveal
            className="flex flex-col justify-between gap-10"
          >
            <div className="flex justify-start items-start gap-3 lg:justify-end">
              <img
                src={wordmarkLight}
                alt="Edwins Lab"
                width="554"
                height="252"
                loading="lazy"
                className="h-auto w-36 sm:w-44"
              />
              <span className="mt-1 flex h-2 w-2 shrink-0 rounded-full bg-maze-lime" />
            </div>

            <div className="grid grid-cols-1 gap-8 min-[480px]:grid-cols-2">
              <nav aria-label="Footer">
                <p className="font-orbitron text-[0.5625rem] font-semibold uppercase tracking-[0.2em] text-white/55">
                  Explore
                </p>
                <ul className="mt-4 space-y-3">
                  {footerLinks.map((item) => (
                    <li key={item.label}>
                      <a
                        href={item.href}
                        className="footer-link text-sm text-white/70 transition-colors duration-300 hover:text-maze-lime"
                      >
                        {item.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>

              <div id="contact-details">
                <p className="font-orbitron text-[0.5625rem] font-semibold uppercase tracking-[0.2em] text-white/55">
                  Elsewhere
                </p>
                <ul className="footer-social mt-4" aria-label="Edwins Lab social links">
                  {socialLinks.map((link) => {
                    const SocialIcon = socialIcons[link.id] || Mail;
                    const opensNewTab = link.external;
                    return (
                      <li key={link.id}>
                        <a
                          href={link.href}
                          target={opensNewTab ? "_blank" : undefined}
                          rel={opensNewTab ? "noopener noreferrer" : undefined}
                          aria-label={
                            opensNewTab
                              ? `${link.label} (opens in a new tab)`
                              : `Email Edwins Lab at ${site.email}`
                          }
                          title={link.label}
                          className={`footer-social__link footer-social__link--${link.id}`}
                          style={{
                            "--footer-social-brand":
                              link.brandColorOnDark || link.brandColor,
                          }}
                        >
                          <SocialIcon className="h-4 w-4" />
                        </a>
                      </li>
                    );
                  })}
                </ul>
                <ul className="mt-5 space-y-3">
                  <li>
                    <a
                      href={`mailto:${site.email}`}
                      className="footer-link text-sm text-white/70 transition-colors duration-300 hover:text-maze-lime"
                    >
                      {site.email}
                    </a>
                  </li>
                  <li>
                    <a
                      href="#top"
                      className="footer-link text-sm text-white/70 transition-colors duration-300 hover:text-maze-lime"
                    >
                      Back to top
                    </a>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      </Container>
    </footer>
  );
}