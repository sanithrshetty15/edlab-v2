import "./TextHoverEffect.css";
import { useRef, useEffect } from "react";

export function TextHoverEffect() {
  const svgRef = useRef(null);

  const prefersReducedMotion = typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => {
    const text = svgRef.current?.querySelector("text");
    if (!text) return;

    // Ensure text element is ready
    if (!text.getTotalLength) {
      // Retry after next render cycle
      const retry = () => {
        const t = svgRef.current?.querySelector("text");
        if (t && t.getTotalLength) {
          const totalLength = t.getTotalLength();
          t.style.strokeDasharray = `${totalLength} ${totalLength}`;
          if (!prefersReducedMotion) {
            t.style.transition = `stroke-dashoffset 1s cubic-bezier(0.4, 0, 0.2, 1)`;
            t.style.strokeDashoffset = 0;
          }
        } else {
          setTimeout(retry, 100);
        }
      };
      retry();
      return;
    }

    const totalLength = text.getTotalLength();
    text.style.strokeDasharray = `${totalLength} ${totalLength}`;

    if (!prefersReducedMotion) {
      text.style.transition = `stroke-dashoffset 1s cubic-bezier(0.4, 0, 0.2, 1)`;
      text.style.strokeDashoffset = 0;
    }
  }, [prefersReducedMotion]);

  useEffect(() => {
    if (!svgRef.current) return;
    const svg = svgRef.current;

    const updateMaskPosition = (e) => {
      const rect = svg.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      svg.style.setProperty("--mx", `${x}px`);
      svg.style.setProperty("--my", `${y}px`);
    };

    svg.addEventListener("mousemove", updateMaskPosition);
    return () => svg.removeEventListener("mousemove", updateMaskPosition);
  }, []);

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 400 100"
      aria-label="Edwin's Lab"
      role="img"
      style={{
        width: "100%",
      }}
    >
      <defs>
        <linearGradient id="txtGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#f97316" />
          <stop offset="100%" stopColor="#ec4899" />
        </linearGradient>
      </defs>

      <text
        className="text-hover-text"
        aria-hidden="true"
        x="50%"
        y="50%"
        textAnchor="middle"
        dominantBaseline="middle"
        fontFamily="'Orbitron', sans-serif"
        fontSize="calc(5vw + 40px)"
        stroke="url(#txtGrad)"
        strokeWidth="3"
        strokeDasharray="100% 100%"
        strokeDashoffset="100%"
        fill="none"
      >
        EDWIN'S LAB
      </text>
    </svg>
  );
}