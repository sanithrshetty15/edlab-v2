import { gsap } from "gsap";

export const VB_W = 400;
export const VB_H = 800;

const STEPS = 32;
const KEYS = ["y", "amp", "freq", "phase", "tilt", "amp2", "freq2", "phase2"];

const band = (color, y, amp, freq, phase, tilt, amp2 = 0, freq2 = 2, phase2 = 0) => ({
  color,
  y,
  amp,
  freq,
  phase,
  tilt,
  amp2,
  freq2,
  phase2,
});

export const LAYOUTS = {
  splash: {
    sheet: band("#ffffff", 930, 8, 1, 0.8, 0),
    bands: [
      band("#161616", -20, 0, 1, 0, 0),
      band("#1c2210", 120, 24, 1, 0.5, -380, 6, 2.2, 1),
      band("#252f0f", 330, 28, 1.1, 1.2, -380, 8, 2, 2),
      band("#33480f", 520, 30, 1, 2, -380, 8, 2.3, 0.5),
      band("#1f2810", 700, 26, 1.2, 0.3, -380, 6, 2, 1.5),
      band("#161616", 840, 10, 1, 0, 0),
    ],
  },
  login: {
    sheet: band("#ffffff", 292, 9, 1, 0.8, 0),
    bands: [
      band("#161616", -20, 0, 1, 0, 0),
      band("#232d0e", 150, 16, 1, 0.3, -30, 5, 2.3, 0),
      band("#3f6212", 186, 18, 1.3, 1.4, 40, 5, 2, 1),
      band("#b3ef31", 224, 16, 1.1, 2.4, -30, 4, 2.5, 0.5),
      band("#dff7a0", 252, 14, 1.5, 0.8, 24, 4, 2, 2),
      band("#f5f5f1", 274, 12, 1.2, 3.1, -18, 3, 2.2, 1),
    ],
  },
  admin: {
    sheet: band("#ffffff", 292, 9, 1, 2.2, 0),
    bands: [
      band("#161616", -20, 0, 1, 0, 0),
      band("#1d2a0b", 150, 20, 0.9, 1, 70, 6, 2.6, 0.4),
      band("#2e4a0c", 188, 20, 1.1, 2.2, -60, 6, 2.1, 1.2),
      band("#8fd61f", 222, 18, 1.3, 0.6, 50, 5, 2.4, 0.2),
      band("#b3ef31", 248, 16, 1, 3, -44, 5, 2.2, 1),
      band("#e4f9ad", 272, 12, 1.4, 1.5, 30, 4, 2, 2),
    ],
  },
  alt: {
    sheet: band("#ffffff", 352, 9, 1, 2.1, 0),
    bands: [
      band("#e8f9b8", -20, 0, 1, 0, 0),
      band("#b3ef31", 214, 12, 1, 0.5, -200, 4, 2, 0),
      band("#161616", 250, 12, 1, 1, -200, 4, 2.2, 1),
      band("#3f6212", 282, 12, 1.1, 1.8, -200, 4, 2, 2),
      band("#dff7a0", 308, 10, 1, 2.4, -200, 3, 2.3, 0.5),
      band("#f5f5f1", 326, 8, 1.2, 0.2, -200, 3, 2, 1),
    ],
  },
  plain: {
    sheet: band("#ffffff", -90, 6, 1, 0.8, 0),
    bands: [
      band("#161616", -400, 0, 1, 0, 0),
      band("#232d0e", -330, 10, 1, 0.3, -30, 3, 2.3, 0),
      band("#3f6212", -290, 10, 1.3, 1.4, 40, 3, 2, 1),
      band("#b3ef31", -250, 10, 1.1, 2.4, -30, 3, 2.5, 0.5),
      band("#dff7a0", -210, 8, 1.5, 0.8, 24, 3, 2, 2),
      band("#f5f5f1", -170, 8, 1.2, 3.1, -18, 3, 2.2, 1),
    ],
  },
};

export function layoutForView(view) {
  if (view === "login") return "login";
  if (view === "forgot") return "alt";
  return "plain";
}

export function artLayoutFor(view, mode) {
  if (view === "login") return mode === "admin" ? "admin" : "login";
  return layoutForView(view);
}

function waveY(p, t, drift, k, boost) {
  const a = t * Math.PI * 2;
  const gain = 1 + boost * 1.1;
  return (
    p.y +
    p.tilt * (t - 0.5) +
    p.amp * gain * Math.sin(a * p.freq + p.phase + drift * (0.6 + k * 0.13)) +
    p.amp2 * gain * Math.sin(a * p.freq2 + p.phase2 - drift * (0.4 + k * 0.09))
  );
}

function pathFor(p, drift, k, boost) {
  let d = "";
  for (let i = 0; i <= STEPS; i += 1) {
    const t = i / STEPS;
    d += `${i ? "L" : "M"}${(t * VB_W).toFixed(1)} ${waveY(p, t, drift, k, boost).toFixed(1)} `;
  }
  return `${d}L${VB_W} ${VB_H} L0 ${VB_H} Z`;
}

function copyParams(target, source) {
  KEYS.forEach((key) => {
    target[key] = source[key];
  });
}

function pickParams(source) {
  const out = {};
  KEYS.forEach((key) => {
    out[key] = source[key];
  });
  return out;
}

export function createArt(svg, { animateIdle = true } = {}) {
  const bandEls = Array.from(svg.querySelectorAll("[data-band]"));
  const sheetEl = svg.querySelector("[data-sheet]");
  const state = {
    bands: bandEls.map((_, i) => ({ ...LAYOUTS.login.bands[i] })),
    sheet: { ...LAYOUTS.login.sheet },
    drift: 0,
    boost: 0,
  };
  let active = null;
  let busyTween = null;
  let name = "login";

  const render = () => {
    if (animateIdle) state.drift += 0.014 * (1 + state.boost * 5);
    bandEls.forEach((el, i) => {
      el.setAttribute("d", pathFor(state.bands[i], state.drift, i, state.boost));
    });
    sheetEl.setAttribute("d", pathFor(state.sheet, state.drift * 0.5, 7, state.boost * 0.4));
  };

  const set = (layoutName) => {
    const layout = LAYOUTS[layoutName];
    if (active) active.kill();
    active = null;
    name = layoutName;
    layout.bands.forEach((target, i) => {
      copyParams(state.bands[i], target);
      gsap.set(bandEls[i], { fill: target.color });
    });
    copyParams(state.sheet, layout.sheet);
    gsap.set(sheetEl, { fill: layout.sheet.color });
    render();
  };

  const to = (layoutName, { duration = 1, ease = "power3.inOut", delay = 0 } = {}) => {
    const layout = LAYOUTS[layoutName];
    if (active) active.kill();
    name = layoutName;
    const tl = gsap.timeline({ delay });
    layout.bands.forEach((target, i) => {
      tl.to(state.bands[i], { ...pickParams(target), duration, ease }, 0);
      tl.to(bandEls[i], { fill: target.color, duration, ease }, 0);
    });
    tl.to(state.sheet, { ...pickParams(layout.sheet), duration, ease }, 0);
    active = tl;
    return tl;
  };

  const setBusy = (on) => {
    if (busyTween) busyTween.kill();
    busyTween = gsap.to(state, {
      boost: on ? 1 : 0,
      duration: on ? 0.5 : 1.1,
      ease: "power2.inOut",
    });
  };

  return {
    set,
    to,
    setBusy,
    start() {
      gsap.ticker.add(render);
    },
    destroy() {
      gsap.ticker.remove(render);
      if (active) active.kill();
      if (busyTween) busyTween.kill();
      active = null;
    },
    get name() {
      return name;
    },
  };
}