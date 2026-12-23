import { useEffect, useRef, useState, useCallback } from "react";
import { gsap } from "gsap";

const SPLASH_STORAGE_KEY = "auth_splash_session_shown";

function useReducedMotion() {
  const [reduced, setReduced] = useState(
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );
  useEffect(() => {
    if (!typeof window !== "undefined") return;
    const listener = (e) => setReduced(e.matches);
    window.matchMedia("(prefers-reduced-motion: reduce)").addEventListener(
      "change",
      listener,
    );
    return () =>
      window.matchMedia("(prefers-reduced-motion: reduce)").removeEventListener(
        "change",
        listener,
      );
  }, []);
  return reduced;
}

function useSplashSkipped() {
  const { reduced } = useReducedMotion();
  const [skipped, setSkipped] = useState(false);
  useEffect(() => {
    if (skipped) return;
    if (reduced) {
      setSkipped(true);
      return;
    }
    const beenShown = sessionStorage.getItem(SPLASH_STORAGE_KEY);
    if (beenShown) {
      setSkipped(true);
      return;
    }
    setSkipped(false);
  }, [reduced]);
  return skipped;
}

function useMarkSplashShown() {
  useEffect(() => {
    sessionStorage.setItem(SPLASH_STORAGE_KEY, "true");
  }, []);
}

function generatePath({ amplitude, wavelength, phase, slope, yOffset, width, height }) {
  const points = 12;
  const arr = [];
  for (let i = 0; i <= points; i++) {
    const x = (i / points) * width;
    const y =
      height / 2 +
      amplitude *
        Math.sin(
          (i / points) * (Math.PI * 2) / wavelength + phase,
        ) * slope;
    arr.push(`${x} ${y}`);
  }
  // Close the path
  arr.push(`0 ${height / 2 + yOffset}`);
  arr.push(`0 ${height / 2 + yOffset}`);
  return `M0 ${height / 2 + yOffset} ${arr.join(" ")}`;
}

function Band({ amplitude, wavelength, phase, slope, yOffset }) {
  const [d, setD] = useState(() =>
    generatePath({ amplitude, wavelength, phase, slope, yOffset, width: 600, height: 200 })
  );

  useEffect(() => {
    const t = gsap.to(
      { amplitude, wavelength, phase, slope, yOffset },
      {
        amplitude: amplitude + (Math.random() - 0.5) * 4,
        wavelength: wavelength + (Math.random() - 0.5) * 30,
        phase: phase + 0.01,
        slope: slope + (Math.random() - 0.5) * 0.05,
        yOffset: yOffset + (Math.random() - 0.5) * 2,
        duration: 2 + Math.random() * 2,
        repeat: -1,
        ease: "power1.inOut",
        onUpdate: (ctx) => {
          const a = ctx.amplitude;
          const w = ctx.wavelength;
          const p = ctx.phase;
          const s = ctx.slope;
          const y = ctx.yOffset;
          setD(
            generatePath({ amplitude: a, wavelength: w, phase: p, slope: s, yOffset: y, width: 600, height: 200 })
          );
        },
      },
    );
    return () => t.kill();
  }, [amplitude, wavelength, phase, slope, yOffset]);

  return <path d={d} className="band" fill="none" stroke="currentColor" strokeWidth="1" />;
}

export default function AuthShell({
  initialStep = "splash",
  layout = "login",
  onLayoutChange,
  onStepChange,
  children,
}) {
  const reduced = useReducedMotion();
  const splashSkipped = useSplashSkipped();
  useMarkSplashShown();

  const [step, setStep] = useState(initialStep);
  const [splashDone, setSplashDone] = useState(false);
  const [internalLayout, setInternalLayout] = useState(layout);
  const sheetRef = useRef(null);

  useEffect(() => {
    if (step === "splash") {
      setSplashDone(true);
      sessionStorage.removeItem(SPLASH_STORAGE_KEY);
    }
  }, [step]);

  // Morph between login and signup layouts
  const morphRef = useRef(null);

  const loginBands = {
    amplitude: 12,
    wavelength: 520,
    phase: 0,
    slope: 1,
    yOffset: -10,
  };

  const signupBands = {
    amplitude: 20,
    wavelength: 340,
    phase: 0.1,
    slope: 0.8,
    yOffset: -25,
  };

  // Layout morph functions are handled by the parent component
  // morphTo is called when morphing between login and signup layouts

  /* eslint-disable no-unused-vars */
  const morphTo = (nextLayout) => {
  /* eslint-enable no-unused-vars */
    setInternalLayout(nextLayout);

    const tl = gsap.timeline({
      onComplete: () => {
        if (morphRef.current) morphRef.current.kill();
        morphRef.current = null;
      },
    });

    const duration = 0.9;

    if (internalLayout === "login" && nextLayout === "signup") {
      // 1. Wave art tween LOGIN → SIGNUP
      gsap.to(loginBands, {
        amplitude: signupBands.amplitude,
        wavelength: signupBands.wavelength,
        phase: signupBands.phase,
        slope: signupBands.slope,
        yOffset: signupBands.yOffset,
        duration,
        ease: "power3.inOut",
      });

      // 2. Title cross-fades
      tl.to(".auth-title-welcome", { opacity: 0, y: -24, duration: 0 });
      tl.from(".auth-title-create", {
        opacity: 0,
        y: 24,
        duration: 0.9,
        ease: "power3.inOut",
      });

      // 3. Logo group fades out, "← Back" fades in
      tl.to(".auth-logo-group", { opacity: 0, duration: 0.9 });
      tl.from(".auth-back-link", { opacity: 1, duration: 0.9 });

      // 4. Form fields cross-fade
      tl.to(".auth-field-email, .auth-field-password", {
        opacity: 0,
        y: -32,
        duration: 0.5,
        ease: "power3.inOut",
      });

      tl.from(".auth-field-fullname", {
        opacity: 0,
        y: 24,
        duration: 0.5,
        ease: "power3.inOut",
      });

      tl.from(".auth-field-email", {
        opacity: 0,
        duration: 0.5,
        ease: "power3.inOut",
      });

      tl.from(".auth-field-password", {
        opacity: 0,
        duration: 0.5,
        ease: "power3.inOut",
      });

      tl.from(".auth-field-confirmpassword", {
        opacity: 0,
        duration: 0.5,
        ease: "power3.inOut",
      });

      // Sheet height grows
      tl.to(".auth-sheet", {
        height: "auto",
        duration: 0.9,
        ease: "power3.inOut",
      });

      // 5. Button label morphs "Log in" → "Create account"
      tl.to(".auth-button-label", { opacity: 0, duration: 0.2 });
      tl.from(".auth-button-label-create", {
        opacity: 1,
        duration: 0.3,
      });

      // Footer text swaps
      tl.to(".auth-footer-old", { opacity: 0, duration: 0.2 });
      tl.from(".auth-footer-new", { opacity: 1, duration: 0.3 });
    } else if (internalLayout === "signup" && nextLayout === "login") {
      // Reverse: SIGNUP → LOGIN
      gsap.to(signupBands, {
        amplitude: loginBands.amplitude,
        wavelength: loginBands.wavelength,
        phase: loginBands.phase,
        slope: loginBands.slope,
        yOffset: loginBands.yOffset,
        duration,
        ease: "power3.inOut",
      });

      tl.to(".auth-title-create", {
        opacity: 0,
        y: -24,
        duration: 0.9,
        ease: "power3.inOut",
      });
      tl.from(".auth-title-welcome", {
        opacity: 0,
        y: 24,
        duration: 0.9,
        ease: "power3.inOut",
      });

      tl.to(".auth-back-link", { opacity: 0, duration: 0.9 });
      tl.from(".auth-logo-group", { opacity: 1, duration: 0.9 });

      // Form fields cross-fade back
      tl.to(
        ".auth-field-fullname, .auth-field-email, .auth-field-password, .auth-field-confirmpassword",
        {
          opacity: 0,
          y: 24,
          duration: 0.5,
          ease: "power3.inOut",
        },
      );

      tl.from(".auth-field-email, .auth-field-password", {
        opacity: 1,
        y: 0,
        duration: 0.5,
        ease: "power3.inOut",
      });

      tl.to(".auth-sheet", {
        height: "",
        duration: 0.9,
        ease: "power3.inOut",
      });

      tl.to(".auth-button-label-create", { opacity: 0, duration: 0.2 });
      tl.from(".auth-button-label", { opacity: 1, duration: 0.3 });

      tl.to(".auth-footer-new", { opacity: 0, duration: 0.2 });
      tl.from(".auth-footer-old", { opacity: 1, duration: 0.3 });
    }

    morphRef.current = tl;
    tl.play();

    if (onLayoutChange) {
      onLayoutChange(nextLayout);
    }
  };

  useEffect(() => {
    if (onLayoutChange) {
      onLayoutChange(internalLayout);
    }
  }, [internalLayout, onLayoutChange]);

  return (
    <div className="auth-shell">
      <style>{`
        .auth-shell {
          position: relative;
          min-height: 100vh;
          overflow-x: hidden;
          font-family: "Poppins", sans-serif;
        }

        .auth-content {
          position: relative;
          z-index: 1;
        }

        .auth-wave-art {
          position: absolute;
          inset: 0;
          pointer-events: none;
          z-index: 0;
          overflow: hidden;
        }

        .auth-wave-art g {
          fill: none;
        }

        .auth-splash {
          position: fixed;
          inset: 0;
          background: #161616;
          z-index: 1000;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .auth-splash-bg {
          position: absolute;
          inset: 0;
          background: #161616;
        }

        .auth-shape {
          position: absolute;
          background: #b3ef31;
          border-radius: 50%;
          z-index: 1;
        }

        .auth-shape-1 { width: 40; height: 60; left: 20; top: 40; }
        .auth-shape-2 { width: 40; height: 60; right: 20; top: 40; }

        .auth-logo-group {
          position: absolute;
          display: flex;
          align-items: center;
          gap: 8px;
          z-index: 2;
          transition: opacity 0.3s ease;
        }

        .auth-wordmark {
          font-family: "Orbitron", sans-serif;
          color: #f5f5f1;
          font-size: 18px;
        }

        .auth-title {
          font-family: "Orbitron", sans-serif;
          font-size: 32px;
          color: #161616;
          transition: opacity 0.3s ease, transform 0.3s ease;
        }

        .auth-title-welcome { display: block; }
        .auth-title-create {
          display: none;
          font-family: "Orbitron", sans-serif;
          font-size: 28px;
          font-weight: 300;
          color: #161616;
          line-height: 1.2;
        }

        .auth-back-link {
          position: absolute;
          left: 24px;
          top: 24px;
          font-family: "Orbitron", sans-serif;
          font-size: 16px;
          color: #b3ef31;
          text-decoration: none;
          opacity: 0;
          transition: opacity 0.3s ease;
        }

        .auth-sheet {
          position: relative;
          background: #ffffff;
          margin: 0 auto;
          border-radius: 24px;
          overflow: hidden;
          margin-top: 24px;
          width: 360px;
          max-width: 440px;
          min-height: 760px;
          transition: height 0.9s ease;
        }

        .auth-shell-mobile .auth-sheet {
          min-height: 100vh;
          width: 100%;
          max-width: none;
        }

        .auth-field-row {
          display: flex;
          flex-direction: column;
          margin-bottom: 24px;
        }

        .auth-input-wrap {
          display: flex;
          align-items: center;
        }

        .lab-input-icon {
          position: absolute;
          left: 14px;
          top: 50%;
          transform: translateY(-50%);
          color: #5f5f58;
          width: 20px;
          height: 20px;
          pointer-events: none;
        }

        .lab-input {
          width: 100%;
          padding: 12px 14px 12px 42px;
          background: transparent;
          border: none;
          border-bottom: 1px solid rgba(22, 22, 22, 0.11);
          font-family: "Poppins", sans-serif;
          font-size: 16px;
          color: #161616;
          outline: none;
          transition: border-color 0.2s ease;
        }

        .lab-input::placeholder {
          color: #5f5f58;
        }

        .lab-input:focus {
          border-bottom-color: #b3ef31;
        }

        .lab-input.lab-input--invalid {
          border-bottom-color: #991b1b;
        }

        .lab-input--password {
          padding-right: 44px;
        }

        .lab-password-toggle {
          position: absolute;
          right: 10px;
          top: 50%;
          transform: translateY(-50%);
          background: transparent;
          border: none;
          padding: 4px;
          color: #5f5f58;
          cursor: pointer;
        }

        .lab-password-toggle:hover {
          color: #b3ef31;
        }

        .auth-button {
          width: 100%;
          padding: 12px;
          background: #161616;
          border: none;
          border-radius: 12px;
          font-family: "Poppins", sans-serif;
          font-size: 16px;
          font-weight: 500;
          color: #f5f5f1;
          cursor: pointer;
          transition: transform 0.1s ease, background 0.2s ease;
        }

        .auth-button:hover {
          background: #b3ef31;
          color: #161616;
        }

        .auth-button:active {
          transform: scale(0.98);
        }

        .auth-divider {
          display: flex;
          align-items: center;
          margin: 16px 0;
        }

        .auth-divider-line {
          flex: 1;
          height: 1px;
          background: rgba(22, 22, 22, 0.11);
        }

        .auth-divider-text {
          padding: 0 8px;
          font-size: 14px;
          color: #5f5f58;
          white-space: nowrap;
        }

        .auth-social-row {
          display: flex;
          gap: 12px;
          margin: 16px 0;
        }

        .auth-social-button {
          width: 44px;
          height: 44px;
          border-radius: 50%;
          border: 1px solid rgba(22, 22, 22, 0.11);
          background: transparent;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 0;
        }

        .auth-social-button.google {
          border-color: #1e40af;
        }

        .auth-social-button.google svg {
          width: 20px;
          height: 20px;
        }

        .auth-footer {
          padding: 0 24px 24px;
          display: flex;
          justify-content: space-between;
          align-items: center;
        }

        .auth-footer-old {
          font-size: 14px;
          color: #5f5f58;
        }

        .auth-footer-new {
          font-size: 14px;
          color: #3f6212;
          display: none;
        }

        .auth-resend {
          text-align: center;
          font-size: 12px;
          color: #5f5f58;
          margin-top: 8px;
        }

        .auth-footer-text {
          font-size: 14px;
          color: #5f5f58;
        }

        .auth-footer-text span {
          color: #3f6212;
          text-decoration: underline;
        }
      `}</style>

      {/* Splash screen */}
      {step === "splash" && !reduced && !splashSkipped && (
        <div
          className="auth-splash"
          style={{
            position: "fixed",
            inset: 0,
            background: "#161616",
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <div className="auth-splash-bg" />
          <div
            className="auth-shape auth-shape-1"
            style={{ width: 40, height: 60, left: 20, top: 40 }}
          />
          <div
            className="auth-shape auth-shape-2"
            style={{ width: 40, height: 60, right: 20, top: 40 }}
          />
          <div
            className="auth-logo-group"
            style={{
              position: "absolute",
              display: "flex",
              alignItems: "center",
              gap: 8,
              left: 50,
              top: 50,
              transform: "translate(-50%, -50%)",
            }}
          >
            <svg
              width="40"
              height="40"
              viewBox="0 0 24 24"
              style={{ fill: "#b3ef31" }}
            >
              <path d="M12 2L15 8h-4v4h4V8h-3.5l-1.4 4H9.5l-1.4-4H7v4h3.4l1.3 3.8L12 15l3.8 1.4v4h-4v-3.9l-1.3-3.8L12 12z" />
            </svg>
            <span className="auth-wordmark" style={{ fontFamily: "Orbitron, sans-serif", fontSize: "20px", color: "#f5f5f1" }}>
              EDWINS LAB
            </span>
          </div>
        </div>
      )}

      {/* Main auth content */}
      <div className="auth-content" style={{ position: "relative", zIndex: 1 }}>
        {/* Header wave art SVG */}
        <svg
          className="auth-wave-art"
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            zIndex: 0,
            overflow: "hidden",
          }}
        >
          <g>
            {internalLayout === "login" && (
              <g>
                <Band
                  amplitude={loginBands.amplitude}
                  wavelength={loginBands.wavelength}
                  phase={loginBands.phase}
                  slope={loginBands.slope}
                  yOffset={loginBands.yOffset}
                />
                <Band
                  amplitude={loginBands.amplitude + 4}
                  wavelength={loginBands.wavelength + 60}
                  phase={loginBands.phase + 0.1}
                  slope={loginBands.slope}
                  yOffset={loginBands.yOffset + 8}
                />
                <Band
                  amplitude={loginBands.amplitude}
                  wavelength={loginBands.wavelength + 90}
                  phase={loginBands.phase + 0.2}
                  slope={loginBands.slope}
                  yOffset={loginBands.yOffset + 5}
                />
                <Band
                  amplitude={loginBands.amplitude + 2}
                  wavelength={loginBands.wavelength + 40}
                  phase={loginBands.phase - 0.1}
                  slope={loginBands.slope}
                  yOffset={loginBands.yOffset + 15}
                />
              </g>
            )}

            {internalLayout === "signup" && (
              <g>
                <Band
                  amplitude={signupBands.amplitude}
                  wavelength={signupBands.wavelength}
                  phase={signupBands.phase}
                  slope={signupBands.slope}
                  yOffset={signupBands.yOffset}
                />
                <Band
                  amplitude={signupBands.amplitude + 5}
                  wavelength={signupBands.wavelength - 50}
                  phase={signupBands.phase + 0.1}
                  slope={signupBands.slope + 0.1}
                  yOffset={signupBands.yOffset - 8}
                />
                <Band
                  amplitude={signupBands.amplitude}
                  wavelength={signupBands.wavelength - 80}
                  phase={signupBands.phase + 0.2}
                  slope={signupBands.slope}
                  yOffset={signupBands.yOffset + 5}
                />
                <Band
                  amplitude={signupBands.amplitude + 2}
                  wavelength={signupBands.wavelength + 30}
                  phase={signupBands.phase - 0.1}
                  slope={signupBands.slope}
                  yOffset={signupBands.yOffset + 12}
                />
              </g>
            )}
          </g>
        </svg>

        {/* White form sheet */}
        <div
          className={`auth-sheet ${reduced ? "auth-shell-mobile" : ""}`}
          ref={sheetRef}
        >
          {children}
        </div>
      </div>
    </div>
  );
}