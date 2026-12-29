import { lazy, Suspense, useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import "./App.css";
import Intro from "./components/intro/Intro";
import Navbar from "./components/layout/Navbar";
import PwaUpdateBanner from "./components/pwa/PwaUpdateBanner";
import AppUpdateGate from "./components/native/AppUpdateGate";
import ExplorePage from "./pages/ExplorePage";
import PrivacyPolicyPage from "./pages/PrivacyPolicy";
import { Hero, About, Linux, Testimonials, Footer } from "./sections";
import { refreshScrollTriggers } from "./utils/animations";
import { navigate, usePathname } from "./utils/router";

const AppPortal = lazy(() => import("./app/AppPortal"));

const HOME_TITLE = "Edwins Lab — College Open Source Technology Lab";
const EXPLORE_TITLE = "Explore the Lab — Edwins Lab";
const PRIVACY_TITLE = "Privacy Policy — Edwins Lab";

function PortalLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-edwins-dark px-6 text-white">
      <p className="font-orbitron text-[0.6875rem] font-semibold uppercase tracking-[0.2em] text-white/55">
        Opening Edwins Lab portal…
      </p>
    </div>
  );
}

function NativeApp() {
  const [introFinished, setIntroFinished] = useState(false);

  return (
    <>
      <Intro onFinished={() => setIntroFinished(true)}>
        <Suspense fallback={<PortalLoading />}>
          <AppPortal />
        </Suspense>
      </Intro>
      {introFinished && <AppUpdateGate />}
    </>
  );
}

export default function App() {
  const pathname = usePathname();
  const isNativeApp = Capacitor.isNativePlatform();
  const isExplore = pathname === "/explore";
  const isPrivacy = pathname === "/privacy";
  const isPortalPath =
    pathname === "/login" ||
    pathname === "/forgot-password" ||
    pathname === "/app" ||
    pathname.startsWith("/app/");
  const isRemovedPublicRoute = pathname === "/register";

  useEffect(() => refreshScrollTriggers(), [pathname]);

  useEffect(() => {
    if (isNativeApp) {
      if (!isPortalPath) navigate("/login", { replace: true });
      return;
    }

    if (isRemovedPublicRoute) {
      navigate("/", { replace: true });
    }
  }, [isNativeApp, isPortalPath, isRemovedPublicRoute]);

  useEffect(() => {
    if (isNativeApp) return;

    if (isExplore) {
      document.title = EXPLORE_TITLE;
    } else if (isPrivacy) {
      document.title = PRIVACY_TITLE;
    } else if (!isPortalPath) {
      document.title = HOME_TITLE;
    }
  }, [isExplore, isPrivacy, isNativeApp, isPortalPath]);

  let content;

  if (isNativeApp) {
    content = <NativeApp />;
  } else if (isPortalPath) {
    content = (
      <Suspense fallback={<PortalLoading />}>
        <AppPortal />
      </Suspense>
    );
  } else if (isExplore) {
    content = <ExplorePage />;
  } else if (isPrivacy) {
    content = <PrivacyPolicyPage />;
  } else {
    content = (
      <Intro>
        <div id="top" className="app bg-edwins-neutral">
          <a href="#main" className="skip-link">
            Skip to content
          </a>
          <Navbar />
          <main id="main" tabIndex={-1}>
            <Hero />
            <About />
            <Linux />
            <Testimonials />
          </main>
          <Footer />
        </div>
      </Intro>
    );
  }

  return (
    <>
      <PwaUpdateBanner />
      {content}
    </>
  );
}
