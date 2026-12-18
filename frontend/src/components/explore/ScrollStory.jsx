import { useLayoutEffect, useRef } from "react";
import {
  exploreExperience,
  exploreGallery,
  exploreLab,
} from "../../content/exploreContent";
import { labGallery } from "../../content/exploreGallery";
import {
  EXPLORE_INTRO_DONE_EVENT,
  ScrollTrigger,
  gsap,
} from "../../utils/animations";
import {
  clearSceneAnchorResolver,
  setSceneAnchorResolver,
} from "../../utils/exploreScroll";
import LabImage from "./LabImage";
import "./ScrollStory.css";

const RIBBON_PATH =
  "M -160 780 C 80 760 180 650 240 500 C 300 350 180 200 380 140 C 560 86 670 240 850 240 C 1030 240 1080 110 1240 150 C 1400 190 1480 360 1380 520 C 1280 680 1080 720 900 620 C 760 544 680 660 520 740 C 400 800 260 800 120 780";

const CARD_OFFSETS = {
  tl: { x: -36, y: -24 },
  tr: { x: 36, y: -24 },
  br: { x: 36, y: 24 },
  bl: { x: -36, y: 24 },
};

const MOBILE_APPEND_LIMIT = 115;

function splitSentence(text) {
  const match = text.match(/^(.+?[.!?])\s+(.+)$/);
  if (!match) return [text, ""];
  return [match[1], match[2]];
}

function buildScenes() {
  const scenes = [];
  const labPrincipal = exploreLab.principles[0];
  const labImage = labGallery[1] ?? labGallery[0];

  scenes.push({
    key: "lab",
    section: "lab",
    anchorId: "lab",
    image: labImage,
    imageIndex: 1,
    cardA: {
      eyebrow: exploreLab.eyebrow,
      title: exploreLab.title,
      text: exploreLab.lead,
    },
    cardB: {
      title: labPrincipal?.title ?? exploreLab.note,
      text: labPrincipal?.description ?? exploreLab.note,
    },
  });

  labGallery.forEach((item, index) => {
    scenes.push({
      key: `gallery-${item.id}`,
      section: "gallery",
      anchorId: index === 0 ? "gallery" : undefined,
      image: item,
      imageIndex: index,
      cardA: {
        eyebrow: exploreGallery.eyebrow,
        title: item.title,
        text: item.caption,
      },
      cardB: {
        title: exploreGallery.title,
        text: index === 0 ? exploreGallery.note : exploreGallery.imageNote,
      },
    });
  });

  exploreExperience.items.forEach((item, index) => {
    const [first, rest] = splitSentence(item.description);
    scenes.push({
      key: `experience-${item.index}`,
      section: "experience",
      anchorId: index === 0 ? "experience" : undefined,
      image: labGallery[item.imageIndex % labGallery.length],
      imageIndex: item.imageIndex,
      cardA: {
        eyebrow: exploreExperience.eyebrow,
        title: item.title,
        text: first,
      },
      cardB: {
        title: exploreExperience.title,
        text:
          rest ||
          (index === 0 ? exploreExperience.intro : exploreExperience.closing),
      },
    });
  });

  return scenes;
}

const SCENES = buildScenes();

const SECTION_INDEX = SCENES.reduce((acc, scene, index) => {
  if (scene.anchorId) acc[`#${scene.anchorId}`] = index;
  return acc;
}, {});

const TRANSITIONS = SCENES.slice(1).map((scene) => ({
  eyebrow: scene.cardA.eyebrow,
  title: scene.cardA.title,
}));

export default function ScrollStory() {
  const rootRef = useRef(null);
  const stageRef = useRef(null);
  const ribbonRef = useRef(null);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const stage = stageRef.current;
    if (!root || !stage) return undefined;

    let cancelled = false;
    let refreshed = false;
    let introDone = !document.querySelector(".explore-intro");
    const images = [...stage.querySelectorAll("img")];
    const pending = images.filter((image) => !image.complete);
    let imagesDone = pending.length === 0;

    const maybeRefresh = () => {
      if (cancelled || refreshed || !introDone || !imagesDone) return;
      refreshed = true;
      requestAnimationFrame(() => {
        if (!cancelled) ScrollTrigger.refresh();
      });
    };

    const handleIntroDone = () => {
      introDone = true;
      maybeRefresh();
    };

    const handleImageDone = () => {
      if (pending.every((image) => image.complete)) {
        imagesDone = true;
        maybeRefresh();
      }
    };

    if (!introDone) {
      window.addEventListener(EXPLORE_INTRO_DONE_EVENT, handleIntroDone, {
        once: true,
      });
    }

    pending.forEach((image) => {
      image.addEventListener("load", handleImageDone, { once: true });
      image.addEventListener("error", handleImageDone, { once: true });
    });

    maybeRefresh();

    return () => {
      cancelled = true;
      window.removeEventListener(EXPLORE_INTRO_DONE_EVENT, handleIntroDone);
      pending.forEach((image) => {
        image.removeEventListener("load", handleImageDone);
        image.removeEventListener("error", handleImageDone);
      });
    };
  }, []);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const stage = stageRef.current;
    const ribbon = ribbonRef.current;
    if (!root || !stage || !ribbon) return undefined;

    const mm = gsap.matchMedia();

    const setup = ({ pixelFactor, mobileCards }) => {
      const sceneEls = [...root.querySelectorAll("[data-story-scene]")];
      const mediaEls = [...root.querySelectorAll("[data-story-media]")];
      const wipe = root.querySelector("[data-story-wipe]");
      const copyEls = [...root.querySelectorAll("[data-story-wipe-copy]")];
      if (
        sceneEls.length === 0 ||
        mediaEls.length !== sceneEls.length ||
        !wipe ||
        copyEls.length !== sceneEls.length - 1
      ) {
        return undefined;
      }

      const totalDuration = sceneEls.length;

      root.classList.add("scroll-story--enhanced");

      gsap.set(sceneEls.slice(1), { autoAlpha: 0 });
      gsap.set(sceneEls[0], { autoAlpha: 1 });
      gsap.set(mediaEls.slice(1), { scale: 1.08, yPercent: 0 });
      gsap.set(mediaEls[0], { scale: 1, yPercent: 0 });

      sceneEls.forEach((scene, sceneIndex) => {
        const cards = [...scene.querySelectorAll("[data-story-card]")];
        cards.forEach((card) => {
          if (sceneIndex === 0) {
            gsap.set(card, { autoAlpha: 1, x: 0, y: 0 });
            return;
          }
          const offset = CARD_OFFSETS[card.dataset.corner] ?? CARD_OFFSETS.tl;
          gsap.set(card, {
            autoAlpha: 0,
            x: mobileCards ? 0 : offset.x,
            y: mobileCards ? 28 : offset.y,
          });
        });
      });

      gsap.set(wipe, { yPercent: 100 });
      gsap.set(copyEls, { autoAlpha: 0, y: 20 });

      const ribbonLength = ribbon.getTotalLength();
      gsap.set(ribbon, {
        strokeDasharray: ribbonLength,
        strokeDashoffset: ribbonLength,
      });

      const timeline = gsap.timeline({
        defaults: { ease: "none" },
        scrollTrigger: {
          trigger: root,
          start: "top top",
          end: () =>
            `+=${window.innerHeight * totalDuration * pixelFactor}`,
          pin: stage,
          scrub: 1,
          anticipatePin: 1,
          pinSpacing: true,
          invalidateOnRefresh: true,
          refreshPriority: 1,
        },
      });

      timeline.to(
        ribbon,
        { strokeDashoffset: 0, duration: totalDuration, ease: "none" },
        0,
      );

      for (let index = 0; index < sceneEls.length - 1; index += 1) {
        const boundary = index + 1;
        const outgoing = sceneEls[index];
        const incoming = sceneEls[index + 1];
        const outMedia = outgoing.querySelector("[data-story-media]");
        const inMedia = incoming.querySelector("[data-story-media]");
        const inCards = [...incoming.querySelectorAll("[data-story-card]")];
        const copy = copyEls[index];

        timeline.fromTo(
          outMedia,
          { scale: 1, yPercent: 0 },
          {
            scale: 0.94,
            yPercent: -6,
            duration: 0.36,
            ease: "power2.in",
            immediateRender: false,
          },
          boundary - 0.36,
        );

        timeline.fromTo(
          wipe,
          { yPercent: 100 },
          {
            yPercent: 0,
            duration: 0.32,
            ease: "power2.inOut",
            immediateRender: false,
          },
          boundary - 0.32,
        );

        timeline.fromTo(
          copy,
          { autoAlpha: 0, y: 20 },
          {
            autoAlpha: 1,
            y: 0,
            duration: 0.18,
            ease: "power2.out",
            immediateRender: false,
          },
          boundary - 0.18,
        );

        timeline.set(outgoing, { autoAlpha: 0 }, boundary);
        timeline.set(incoming, { autoAlpha: 1 }, boundary);

        timeline.to(
          wipe,
          { yPercent: -100, duration: 0.32, ease: "power2.inOut" },
          boundary + 0.06,
        );

        timeline.to(
          copy,
          { autoAlpha: 0, duration: 0.1, ease: "none" },
          boundary + 0.4,
        );

        timeline.fromTo(
          inMedia,
          { scale: 1.08, yPercent: 0 },
          {
            scale: 1,
            yPercent: 0,
            duration: 0.4,
            ease: "power2.out",
            immediateRender: false,
          },
          boundary + 0.06,
        );

        inCards.forEach((card, cardIndex) => {
          const offset = CARD_OFFSETS[card.dataset.corner] ?? CARD_OFFSETS.tl;
          timeline.fromTo(
            card,
            {
              x: mobileCards ? 0 : offset.x,
              y: mobileCards ? 28 : offset.y,
              autoAlpha: 0,
            },
            {
              x: 0,
              y: 0,
              autoAlpha: 1,
              duration: 0.3,
              ease: "power2.out",
              immediateRender: false,
            },
            boundary + 0.12 + cardIndex * 0.08,
          );
        });
      }

      const resolveAnchor = (hash) => {
        if (!(hash in SECTION_INDEX)) return null;
        const trigger = timeline.scrollTrigger;
        if (!trigger) return null;
        const sceneIndex = SECTION_INDEX[hash];
        const time = sceneIndex === 0 ? 0.15 : sceneIndex + 0.6;
        const distance = trigger.end - trigger.start;
        return trigger.start + (time / totalDuration) * distance;
      };

      setSceneAnchorResolver(resolveAnchor);

      return () => {
        clearSceneAnchorResolver(resolveAnchor);
        root.classList.remove("scroll-story--enhanced");
        timeline.scrollTrigger?.kill();
        timeline.kill();
      };
    };

    mm.add(
      "(prefers-reduced-motion: no-preference) and (min-width: 1024px) and (min-height: 521px)",
      () => setup({ pixelFactor: 1, mobileCards: false }),
    );

    mm.add(
      "(prefers-reduced-motion: no-preference) and (min-width: 768px) and (max-width: 1023px) and (min-height: 521px)",
      () => setup({ pixelFactor: 1, mobileCards: false }),
    );

    mm.add(
      "(prefers-reduced-motion: no-preference) and (max-width: 767px) and (orientation: portrait) and (min-height: 521px)",
      () => setup({ pixelFactor: 0.75, mobileCards: true }),
    );

    return () => {
      mm.revert();
    };
  }, []);

  return (
    <section
      ref={rootRef}
      className="scroll-story"
      aria-label="Inside Edwins Lab"
    >
      <div ref={stageRef} className="scroll-story__stage">
        <div className="scroll-story__backdrop" aria-hidden="true">
          <div className="scroll-story__grid" />
        </div>

        <svg
          className="scroll-story__ribbon"
          viewBox="0 0 1440 900"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path ref={ribbonRef} d={RIBBON_PATH} />
        </svg>

        {SCENES.map((scene, index) => {
          const side = index % 2 === 0 ? "left" : "right";
          const cardACorner = index % 2 === 0 ? "tl" : "tr";
          const cardBCorner = index % 2 === 0 ? "br" : "bl";
          const appendSecond =
            scene.cardB.title.length + scene.cardB.text.length <=
            MOBILE_APPEND_LIMIT;

          return (
            <article
              key={scene.key}
              id={scene.anchorId}
              className="scroll-story__scene"
              data-story-scene
              data-section={scene.section}
              data-side={side}
              aria-labelledby={`story-title-${index}`}
            >
              <div className="scroll-story__scene-inner">
                <figure className="scroll-story__figure">
                  <div className="scroll-story__media" data-story-media>
                    <LabImage
                      src={scene.image?.src}
                      alt={scene.image?.alt ?? ""}
                      index={scene.imageIndex}
                      slotLabel={scene.image?.filename}
                      priority
                      width={scene.image?.width}
                      height={scene.image?.height}
                      fit="cover"
                      position={scene.image?.position}
                      surface={scene.image?.surface}
                    />
                  </div>
                </figure>

                <div
                  className="scroll-story__card scroll-story__card--a"
                  data-story-card
                  data-corner={cardACorner}
                >
                  {scene.cardA.eyebrow ? (
                    <p className="scroll-story__eyebrow">
                      {scene.cardA.eyebrow}
                    </p>
                  ) : null}
                  <h2
                    id={`story-title-${index}`}
                    className="scroll-story__card-title"
                  >
                    {scene.cardA.title}
                  </h2>
                  <p className="scroll-story__card-text">{scene.cardA.text}</p>
                  {appendSecond ? (
                    <div className="scroll-story__card-more">
                      <p className="scroll-story__card-more-title">
                        {scene.cardB.title}
                      </p>
                      <p className="scroll-story__card-text">
                        {scene.cardB.text}
                      </p>
                    </div>
                  ) : null}
                </div>

                <div
                  className="scroll-story__card scroll-story__card--b"
                  data-story-card
                  data-corner={cardBCorner}
                >
                  <p className="scroll-story__card-title scroll-story__card-title--secondary">
                    {scene.cardB.title}
                  </p>
                  <p className="scroll-story__card-text">{scene.cardB.text}</p>
                </div>
              </div>
            </article>
          );
        })}

        <div className="scroll-story__wipe" data-story-wipe aria-hidden="true">
          {TRANSITIONS.map((copy) => (
            <div
              key={`${copy.eyebrow}-${copy.title}`}
              className="scroll-story__wipe-copy"
              data-story-wipe-copy
            >
              <span>{copy.eyebrow}</span>
              <p>{copy.title}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
