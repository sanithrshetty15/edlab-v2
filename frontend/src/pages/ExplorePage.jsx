import { useEffect, useLayoutEffect } from "react";
import Lenis from "lenis";
import "lenis/dist/lenis.css";
import "../explore.css";
import ExploreHeader from "../components/explore/ExploreHeader";
import ExploreHero from "../components/explore/ExploreHero";
import ExploreIntro from "../components/explore/ExploreIntro";
import ScrollStory from "../components/explore/ScrollStory";
import ExploreFooter from "../components/explore/ExploreFooter";
import { ScrollTrigger, gsap } from "../utils/animations";
import { prefersReducedMotion } from "../utils/reducedMotion";
import { resolveSceneAnchor } from "../utils/exploreScroll";

export default function ExplorePage() {
  useEffect(() => {
    document.body.classList.add("explore-mode");
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });

    return () => document.body.classList.remove("explore-mode");
  }, []);

  useLayoutEffect(() => {
    if (prefersReducedMotion()) return undefined;

    const lenis = new Lenis({
      duration: 1.15,
      smoothWheel: true,
      syncTouch: false,
      autoRaf: false,
    });

    lenis.on("scroll", ScrollTrigger.update);

    const raf = (time) => {
      lenis.raf(time * 1000);
    };

    const handleAnchorClick = (event) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const link =
        event.target instanceof Element
          ? event.target.closest("a[href]")
          : null;
      if (!link) return;

      const url = new URL(link.getAttribute("href"), window.location.href);
      if (
        url.pathname !== window.location.pathname ||
        url.search !== window.location.search ||
        !url.hash
      ) {
        return;
      }

      const resolved = resolveSceneAnchor(url.hash);
      let top = typeof resolved === "number" ? resolved : null;

      if (top === null) {
        if (url.hash === "#explore-top" || url.hash === "#top") {
          top = 0;
        } else {
          const id = decodeURIComponent(url.hash.slice(1));
          const element = document.getElementById(id);
          if (element) {
            top = element.getBoundingClientRect().top + window.scrollY;
          }
        }
      }

      if (top === null) return;

      event.preventDefault();
      lenis.scrollTo(top, { duration: 1.15 });
    };

    document.addEventListener("click", handleAnchorClick);
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);

    return () => {
      document.removeEventListener("click", handleAnchorClick);
      gsap.ticker.remove(raf);
      gsap.ticker.lagSmoothing(500, 33);
      lenis.off("scroll", ScrollTrigger.update);
      lenis.destroy();
    };
  }, []);

  return (
    <div id="explore-top" className="explore-page">
      <ExploreIntro />

      <a href="#explore-main" className="skip-link">
        Skip to content
      </a>

      <ExploreHeader />

      <main id="explore-main" tabIndex={-1}>
        <ExploreHero />
        <ScrollStory />
      </main>

      <ExploreFooter />
    </div>
  );
}
