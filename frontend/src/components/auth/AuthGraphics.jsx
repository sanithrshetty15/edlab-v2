export function EnvelopeGraphic({ className = "" }) {
  return (
    <svg className={className} viewBox="0 0 72 54" width="72" height="54" aria-hidden="true" focusable="false">
      <rect width="72" height="54" rx="9" fill="#161616" />
      <path d="M3 7 Q3 3 7 3 H65 Q69 3 69 7 L36 32 Z" fill="#b3ef31" />
      <circle cx="36" cy="30" r="9" fill="#f5f5f1" />
      <circle cx="36" cy="30" r="4.2" fill="#161616" />
    </svg>
  );
}

export function EyeIcon({ off = false, className = "" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="M4 4l16 16" />}
    </svg>
  );
}

const BADGE_BUMPS = Array.from({ length: 12 }, (_, i) => {
  const angle = (i / 12) * Math.PI * 2;
  return { x: 50 + Math.cos(angle) * 33, y: 50 + Math.sin(angle) * 33 };
});

export function CheckBadge({ className = "" }) {
  return (
    <svg className={`ax-badge ${className}`} viewBox="0 0 100 100" width="132" height="132" aria-hidden="true" focusable="false">
      <g fill="#b3ef31">
        <circle cx="50" cy="50" r="34" />
        {BADGE_BUMPS.map((bump) => (
          <circle key={`${bump.x}-${bump.y}`} cx={bump.x} cy={bump.y} r="11" />
        ))}
      </g>
      <path className="ax-badge__check" d="M33 51 L45 63 L68 38" fill="none" stroke="#161616" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" pathLength="1" />
    </svg>
  );
}

export function PetalSpinner({ className = "" }) {
  return (
    <svg className={`ax-petals ${className}`} viewBox="0 0 100 100" width="88" height="88" role="status" aria-label="Checking" focusable="false">
      <g className="ax-petals__ring">
        {Array.from({ length: 8 }, (_, i) => (
          <g key={i} transform={`rotate(${i * 45} 50 50)`}>
            <ellipse className="ax-petals__petal" style={{ animationDelay: `${i * 0.12}s` }} cx="50" cy="21" rx="8" ry="14" fill={i % 2 ? "#161616" : "#b3ef31"} />
          </g>
        ))}
      </g>
    </svg>
  );
}