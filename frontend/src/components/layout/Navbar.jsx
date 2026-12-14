import { useCallback, useEffect, useRef, useState } from "react";
import wordmark from "../../assets/images/edwins-lab-wordmark.png";
import { navigation, site, socialLinks } from "../../content/labContent";
import { Menu } from "../common/Icons";
import MenuOverlay from "./MenuOverlay";
import { navigate } from "../../utils/router";
import { prefersReducedMotion } from "../../utils/reducedMotion";

// A dark circle grows from the button, the login page loads behind it,
// then the circle fades away. It lives on <body>, so it keeps playing
// even if the navbar unmounts on the login route.
function openLoginWithReveal(button) {
  if (prefersReducedMotion()) {
    navigate("/login");
    return;
  }

  const rect = button.getBoundingClientRect();
  const origin = `${rect.left + rect.width / 2}px ${rect.top + rect.height / 2}px`;
  const circle = document.createElement("div");
  circle.setAttribute("aria-hidden", "true");
  circle.style.cssText =
    "position:fixed;inset:0;z-index:300;background:var(--color-edwins-dark)";
  document.body.appendChild(circle);

  const grow = circle.animate(
    [
      { clipPath: `circle(0px at ${origin})` },
      { clipPath: `circle(150vmax at ${origin})` },
    ],
    { duration: 750, easing: "cubic-bezier(.76,0,.24,1)", fill: "forwards" },
  );

  grow.onfinish = () => {
    navigate("/login");
    const fade = circle.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 450,
      delay: 150,
      easing: "ease",
      fill: "forwards",
    });
    fade.onfinish = () => circle.remove();
  };
}

export default function Navbar() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [activeSection, setActiveSection] = useState("");
  const menuButtonRef = useRef(null);
  const leavingRef = useRef(false);

  const closeMenu = useCallback(() => setOpen(false), []);

  const onSignInClick = (event) => {
    // Let "open in new tab" clicks behave normally
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (leavingRef.current) return;
    leavingRef.current = true;
    openLoginWithReveal(event.currentTarget);
    window.setTimeout(() => {
      leavingRef.current = false;
    }, 1400);
  };

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 12);
      if (window.scrollY < 180) setActiveSection("");
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const sections = navigation
      .map((item) => document.getElementById(item.href.slice(1)))
      .filter(Boolean);

    if (!sections.length) return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);

        if (visible[0]) setActiveSection(visible[0].target.id);
      },
      { rootMargin: "-38% 0px -52% 0px", threshold: [0, 0.2, 0.5] },
    );

    sections.forEach((section) => observer.observe(section));

    return () => observer.disconnect();
  }, []);

  return (
    <>
      <header className="fixed inset-x-0 top-0 z-50 px-3 pt-3 sm:px-5 sm:pt-4">
        <nav
          aria-label="Primary"
          className={`nav-pill relative mx-auto flex max-w-[1240px] items-center justify-between gap-2 rounded-full border px-3 py-2.5 pl-5 transition-[background-color,border-color,box-shadow] duration-500 sm:px-3 sm:pl-5 ${
            scrolled
              ? "nav-pill--scrolled border-edwins-dark/10 bg-white/92 shadow-[0_12px_40px_rgba(28,28,28,0.09)] backdrop-blur-xl"
              : "border-transparent bg-white/80 shadow-[0_8px_30px_rgba(28,28,28,0.05)] backdrop-blur-md"
          }`}
        >
          <a
            href="#top"
            className="flex shrink-0 items-center"
            aria-label="Edwins Lab, back to top"
          >
            <img
              src={wordmark}
              alt="Edwins Lab"
              className="h-9 w-auto transition-opacity duration-300 hover:opacity-70 sm:h-10 lg:h-11"
            />
          </a>

          <div className="hidden lg:absolute lg:left-1/2 lg:top-1/2 lg:flex lg:-translate-x-1/2 lg:-translate-y-1/2 lg:items-center lg:gap-0.5">
            {navigation.map((item) => {
              const isActive = activeSection === item.href.slice(1);
              return (
                <a
                  key={item.label}
                  href={item.href}
                  aria-current={isActive ? "location" : undefined}
                  className={`nav-link relative rounded-full px-3 py-2 text-sm font-medium transition-colors duration-300 ${
                    isActive
                      ? "text-edwins-dark"
                      : "text-edwins-dark/65 hover:text-edwins-dark"
                  }`}
                >
                  {item.label}
                  <span
                    className={`absolute bottom-0.5 left-1/2 h-0.5 w-0.5 -translate-x-1/2 rounded-full bg-maze-lime transition-opacity duration-300 ${
                      isActive ? "opacity-100" : "opacity-0"
                    }`}
                    aria-hidden="true"
                  />
                </a>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <a
              href="/login"
              onClick={onSignInClick}
              className="group relative isolate inline-flex items-center overflow-hidden rounded-full border border-edwins-dark/15 bg-white/70 px-3 py-2 text-[0.75rem] font-semibold text-edwins-dark transition-[border-color,box-shadow,transform] duration-300 hover:-translate-y-0.5 hover:border-maze-lime hover:shadow-[0_10px_24px_rgba(197,255,65,0.4)] active:scale-95 sm:px-4 sm:py-2.5 sm:text-[0.8125rem]"
            >
              <span
                className="absolute inset-0 -z-10 translate-y-[102%] rounded-full bg-maze-lime transition-transform duration-500 group-hover:translate-y-0 group-focus-visible:translate-y-0"
                aria-hidden="true"
              />
              Sign in
            </a>
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setOpen(true)}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-edwins-dark/15 bg-edwins-dark text-maze-lime transition-[background-color,color,transform] duration-300 hover:bg-maze-lime hover:text-edwins-dark active:scale-95"
              aria-label="Open menu"
              aria-expanded={open}
              aria-controls="site-menu"
            >
              <Menu className="h-[1.125rem] w-[1.125rem]" />
            </button>
          </div>
        </nav>
      </header>

      <MenuOverlay
        open={open}
        onClose={closeMenu}
        links={navigation}
        socialLinks={socialLinks}
        email={site.email}
        menuButtonRef={menuButtonRef}
      />
    </>
  );
}