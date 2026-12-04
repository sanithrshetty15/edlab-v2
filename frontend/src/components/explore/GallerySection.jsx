import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Container } from "../common";
import { ArrowRight } from "../common/Icons";
import { labGallery } from "../../content/exploreGallery";
import { exploreGallery as copy } from "../../content/exploreContent";
import { magneticSmear } from "../ui/magnetic-smear/magnetic-smear.js";
import { useReducedMotion } from "../../hooks/useMediaQuery";
import { useReveal } from "../../hooks/useReveal";
import LabImage from "./LabImage";
import "../ui/magnetic-smear/magnetic-smear.css";

const label = (index) => String(index + 1).padStart(2, "0");
const TOTAL = labGallery.length;
const mod = (value) => ((value % TOTAL) + TOTAL) % TOTAL;

const FONT_FACES = [
  {
    family: "Orbitron",
    src: "https://fonts.gstatic.com/s/orbitron/v35/yMJMMIlzdpvBhQQL_SC3X9yhF25-T1nyKS6xpg.ttf",
    weight: "500",
    style: "normal",
  },
  {
    family: "Orbitron",
    src: "https://fonts.gstatic.com/s/orbitron/v35/yMJMMIlzdpvBhQQL_SC3X9yhF25-T1nyxSmxpg.ttf",
    weight: "600",
    style: "normal",
  },
  {
    family: "Poppins",
    src: "https://fonts.gstatic.com/s/poppins/v24/pxiEyp8kv8JHgFVrFJA.ttf",
    weight: "400",
    style: "normal",
  },
  {
    family: "Poppins",
    src: "https://fonts.gstatic.com/s/poppins/v24/pxiByp8kv8JHgFVrLGT9V1s.ttf",
    weight: "500",
    style: "normal",
  },
];

function GalleryHeading() {
  return (
    <div className="explore-gallery__header" data-gallery-head>
      <div>
        <p className="explore-eyebrow" data-reveal>
          {copy.eyebrow}
        </p>
        <h2 id="gallery-title" className="explore-display mt-6" data-reveal>
          {copy.title}
        </h2>
      </div>
      <p className="explore-gallery__note" data-reveal>
        {copy.note}
      </p>
    </div>
  );
}

function GalleryMeta({ activeIndex }) {
  const current = labGallery[activeIndex] ?? labGallery[0];
  const progress = TOTAL > 1 ? activeIndex / (TOTAL - 1) : 1;

  return (
    <>
      <div className="explore-gallery__caption-row">
        <div className="explore-gallery__caption">
          <div className="explore-gallery__caption-inner" key={current?.id}>
            <span className="explore-gallery__caption-index">
              Frame {label(activeIndex)} / {label(TOTAL - 1)}
            </span>
            <h3>{current?.title}</h3>
            <p>{current?.caption}</p>
          </div>
        </div>

        <div className="explore-gallery__aside">
          <span className="explore-gallery__hint">
            Use arrows or keys
            <ArrowRight className="h-3.5 w-3.5" />
          </span>
          <span className="explore-gallery__counter">
            <strong>{label(activeIndex)}</strong>
            <span aria-hidden="true">/</span>
            {label(TOTAL - 1)}
          </span>
        </div>
      </div>

      <div className="explore-gallery__progress" aria-hidden="true">
        <span style={{ transform: `scaleX(${progress})` }} />
      </div>
    </>
  );
}

function GalleryCard({ item, index, slot, onSelect, priority }) {
  const interactive = slot !== "front";
  return (
    <div className="ui-mag" data-slot={slot} aria-hidden={interactive ? "true" : undefined}>
      <div className="ui-mag__card explore-mag__card">
        <img
          src={item.src}
          alt={item.alt}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          draggable="false"
          style={{
            objectFit: item.fit || "cover",
            objectPosition: item.position || "center",
            background: item.surface === "light" ? "#f5f5f2" : "#101214",
          }}
        />
        <div className="ui-mag__text explore-mag__text">
          <div className="explore-mag__index">{label(index)}</div>
          <div className="ui-mag__title explore-mag__title">{item.title}</div>
          <div className="ui-mag__place explore-mag__place">{item.caption}</div>
        </div>
      </div>
      {interactive && (
        <button
          type="button"
          className="explore-mag__hit"
          aria-label={`Show frame ${label(index)}: ${item.title}`}
          tabIndex={-1}
          onClick={onSelect}
        />
      )}
    </div>
  );
}

function DesktopGallery() {
  const rootRef = useRef(null);
  const effectsRef = useRef([]);
  const busyRef = useRef(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const cards = [...root.querySelectorAll(".ui-mag__card")];
    effectsRef.current = cards
      .map((card) => magneticSmear(card, { fonts: FONT_FACES }))
      .filter(Boolean);
    Promise.all(
      effectsRef.current.map((effect) => effect.capture().then(() => effect.watch(50))),
    ).catch(() => {});
    return () => {
      effectsRef.current.forEach((effect) => effect.stop());
      effectsRef.current = [];
    };
  }, []);

  useEffect(() => {
    Promise.all(
      effectsRef.current.map((effect) => effect.capture().then(() => effect.watch(50))),
    ).catch(() => {});
  }, [activeIndex]);

  const go = async (direction) => {
    if (busyRef.current || TOTAL < 2) return;
    busyRef.current = true;
    const root = rootRef.current;
    const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const slots = [...root.querySelectorAll(".ui-mag")];
    const map = {
      next: { left: "right", front: "left", right: "front" },
      prev: { left: "front", front: "right", right: "left" },
    };

    effectsRef.current.forEach((effect) => effect.watch(1000));
    for (const slot of slots) {
      const next = map[direction][slot.dataset.slot];
      slot.toggleAttribute("data-wrap", slot.dataset.slot !== "front" && next !== "front");
      slot.dataset.slot = next;
    }

    const front = slots.find((slot) => slot.dataset.slot === "front");
    if (!prefersReduced && front) {
      await new Promise((resolve) => {
        const timeout = window.setTimeout(resolve, 800);
        front.addEventListener(
          "transitionend",
          (event) => {
            if (event.target === front) {
              window.clearTimeout(timeout);
              resolve();
            }
          },
          { once: true },
        );
      });
    }
    slots.forEach((slot) => slot.removeAttribute("data-wrap"));

    setActiveIndex((current) => mod(current + (direction === "next" ? 1 : -1)));
    busyRef.current = false;
  };

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "ArrowRight") go("next");
      if (event.key === "ArrowLeft") go("prev");
    };
    root.addEventListener("keydown", onKeyDown);
    return () => root.removeEventListener("keydown", onKeyDown);
  }, []);

  const leftIndex = mod(activeIndex - 1);
  const rightIndex = mod(activeIndex + 1);
  const slots = [
    { slot: "left", index: leftIndex, item: labGallery[leftIndex] },
    { slot: "front", index: activeIndex, item: labGallery[activeIndex] ?? labGallery[0] },
    { slot: "right", index: rightIndex, item: labGallery[rightIndex] },
  ];

  return (
    <section id="gallery" className="explore-gallery explore-gallery--pinned" aria-labelledby="gallery-title">
      <div className="explore-gallery__ambient" aria-hidden="true" />
      <Container className="explore-gallery__body">
        <GalleryHeading />
        <div className="explore-gallery__stage explore-gallery__stage--mag">
          <div className="explore-gallery__stage-glow" aria-hidden="true" />
          <div
            ref={rootRef}
            className="ui-mag-gallery explore-mag-gallery"
            data-theme="dark"
            data-view="gallery"
            tabIndex={0}
            aria-label="Lab gallery. Use arrow keys or the arrows to move between frames."
          >
            <button type="button" className="ui-mag__arrow" data-prev aria-label="Previous frame" onClick={() => go("prev")}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M5 12h14m-6-5 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>

            {slots.map(({ slot, index, item }) => (
              <GalleryCard
                key={slot}
                item={item}
                index={index}
                slot={slot}
                priority={slot === "front" || index === 0}
                onSelect={() => go(slot === "left" ? "prev" : "next")}
              />
            ))}

            <button type="button" className="ui-mag__arrow" data-next aria-label="Next frame" onClick={() => go("next")}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M5 12h14m-6-5 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
          <div className="explore-gallery__floor" aria-hidden="true" />
        </div>
        <GalleryMeta activeIndex={activeIndex} />
      </Container>
    </section>
  );
}

function MobileGallery() {
  const revealRef = useReveal({ start: "top 86%", y: 26 });
  return (
    <section ref={revealRef} id="gallery" className="explore-gallery explore-gallery--flow" aria-labelledby="gallery-title">
      <div className="explore-gallery__ambient" aria-hidden="true" />
      <Container>
        <GalleryHeading />
        <p className="explore-gallery__mobile-hint" data-reveal>
          <span aria-hidden="true">/</span>
          {copy.mobileHint}
        </p>
      </Container>
      <div className="explore-mobile-track" role="list" aria-label="Edwins Lab gallery">
        {labGallery.map((item, index) => (
          <article key={item.id} role="listitem" className="explore-mobile-card" data-reveal>
            <div className="explore-mobile-card__media">
              <LabImage
                src={item.src}
                alt={item.alt}
                index={index}
                slotLabel={item.filename}
                priority={index === 0}
                fit={item.fit || "cover"}
                position={item.position}
                surface={item.surface}
              />
              <span className="explore-mobile-card__number">{label(index)}</span>
            </div>
            <div className="explore-mobile-card__copy">
              <h3>{item.title}</h3>
              <p>{item.caption}</p>
            </div>
          </article>
        ))}
      </div>
      <Container>
        <p className="explore-gallery__image-note">{copy.imageNote}</p>
      </Container>
    </section>
  );
}

function StaticGallery() {
  const [activeIndex, setActiveIndex] = useState(0);
  const current = labGallery[activeIndex] ?? labGallery[0];

  useEffect(() => {
    if (TOTAL < 2) return undefined;
    const id = window.setInterval(() => {
      setActiveIndex((value) => mod(value + 1));
    }, 3200);
    return () => window.clearInterval(id);
  }, []);

  return (
    <section id="gallery" className="explore-gallery explore-gallery--flow" aria-labelledby="gallery-title">
      <div className="explore-gallery__ambient" aria-hidden="true" />
      <Container>
        <GalleryHeading />
        <div className="explore-static-grid" style={{ gridTemplateColumns: "1fr" }}>
          <figure className="explore-static-card">
            <div className="explore-static-card__media" style={{ aspectRatio: "16 / 10" }}>
              <LabImage
                src={current.src}
                alt={current.alt}
                index={activeIndex}
                slotLabel={current.filename}
                priority
                fit={current.fit || "cover"}
                position={current.position}
                surface={current.surface}
              />
              <span className="explore-mobile-card__number">{label(activeIndex)}</span>
            </div>
            <figcaption>
              <h3>{current.title}</h3>
              <p>{current.caption}</p>
            </figcaption>
          </figure>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", marginTop: "1rem", flexWrap: "wrap" }}>
          {labGallery.map((item, index) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveIndex(index)}
              aria-label={`Show frame ${label(index)}`}
              aria-pressed={index === activeIndex}
              style={{
                width: "2rem",
                height: "2rem",
                borderRadius: "999px",
                border: "1px solid rgba(255,255,255,0.18)",
                background: index === activeIndex ? "rgba(197,255,65,0.9)" : "transparent",
                color: index === activeIndex ? "#1c1c1c" : "rgba(244,245,240,0.72)",
                font: "600 0.55rem/1 Orbitron, sans-serif",
                cursor: "pointer",
              }}
            >
              {label(index)}
            </button>
          ))}
        </div>
        <p className="explore-gallery__image-note">{copy.imageNote}</p>
      </Container>
    </section>
  );
}

export default function GallerySection() {
  const reducedMotion = useReducedMotion();
  const isDesktop = typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches;
  const [desktop, setDesktop] = useState(isDesktop);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  if (labGallery.length < 2) return <StaticGallery />;

  if (reducedMotion) {
    return <StaticGallery />;
  }

  return desktop ? <DesktopGallery /> : <MobileGallery />;
}
