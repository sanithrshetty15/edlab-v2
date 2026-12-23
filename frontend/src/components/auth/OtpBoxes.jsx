import { useEffect, useRef } from "react";

export default function OtpBoxes({
  value,
  onChange,
  length = 4,
  status = "idle",
  disabled = false,
  label = "Verification code",
}) {
  const refs = useRef([]);
  const active = Math.min(value.length, length - 1);

  useEffect(() => {
    if (disabled || status !== "idle") return;
    const node = refs.current[active];
    if (node) node.focus();
  }, [active, disabled, status]);

  const handleChange = (index, raw) => {
    const clean = raw.replace(/\D/g, "");
    if (!clean) return;
    onChange((value.slice(0, index) + clean).slice(0, length));
  };

  const handleKeyDown = (event) => {
    if (event.key === "Backspace") {
      event.preventDefault();
      if (value.length) onChange(value.slice(0, -1));
    }
  };

  return (
    <div className="ax-otp" data-status={status} role="group" aria-label={label}>
      {Array.from({ length }, (_, index) => (
        <input
          key={index}
          ref={(node) => {
            refs.current[index] = node;
          }}
          className="ax-otp__box"
          data-filled={value[index] ? "true" : "false"}
          data-active={index === active && status === "idle" ? "true" : "false"}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          aria-label={`Digit ${index + 1} of ${length}`}
          value={value[index] || ""}
          disabled={disabled}
          onChange={(event) => handleChange(index, event.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            const node = refs.current[active];
            if (node && node !== refs.current[index]) node.focus();
          }}
        />
      ))}
    </div>
  );
}