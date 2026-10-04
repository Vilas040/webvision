import { useEffect, useState } from "react";
import LandingPage from "./pages/LandingPage.jsx";
import AppView from "./components/AppView.jsx";
import { useDelayedUnmount } from "./utils/useDelayedUnmount.js";
import "./styles/transition.css";

// Reads which page we should be on straight from the URL hash, so a
// direct link/refresh into #app skips the landing page entirely, and the
// browser Back/Forward buttons work with no router library.
function routeFromHash() {
  return window.location.hash === "#app" ? "app" : "landing";
}

// The whole app is just this one switch: show the landing page or the
// monitoring app view, with a short crossfade between them. All the real
// work (detection, calibration, scoring, alerts, sessions, storage) lives
// inside AppView, completely unchanged by this restructuring - this file
// only decides WHICH page is showing and how it transitions.
export default function App() {
  const [route, setRoute] = useState(routeFromHash);

  // Keeps `route` in sync when the hash changes some way OTHER than the
  // goToApp/goToLanding calls below - the browser's Back/Forward buttons
  // are exactly that case.
  useEffect(() => {
    function handleHashChange() {
      setRoute(routeFromHash());
    }
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  // Navigates to the app view: updates the URL hash (so Back can return
  // here) AND the state directly (so the transition starts immediately,
  // without waiting on the hashchange event to round-trip).
  function goToApp() {
    setRoute("app");
    if (window.location.hash !== "#app") {
      window.location.hash = "#app";
    }
  }

  // Returns to the landing page - called by AppView's logo button. Clears
  // the hash without leaving a new entry in browser history (pushState
  // with the current path), so Back from the landing page doesn't just
  // bounce straight back into the app.
  function goToLanding() {
    setRoute("landing");
    if (window.location.hash) {
      window.history.replaceState("", document.title, window.location.pathname + window.location.search);
    }
  }

  // Keeps each page mounted a little longer than it's actually "current",
  // so its fade-out animation has time to play before it's removed from
  // the page (see useDelayedUnmount's own comment for why a plain
  // conditional render can't do this by itself). Only one of these two
  // is ever true+true at once in the interesting sense - during the
  // ~500ms transition window, both are still mounted, one fading in and
  // the other fading out.
  const landingMounted = useDelayedUnmount(route === "landing", 500);
  const appMounted = useDelayedUnmount(route === "app", 500);

  return (
    <>
      {landingMounted && (
        <div className={route === "landing" ? "page-enter" : "page-leave"}>
          <LandingPage onLaunch={goToApp} appOpen={route === "app"} />
        </div>
      )}
      {appMounted && (
        <div className={route === "app" ? "page-enter" : "page-leave"}>
          <AppView onExit={goToLanding} />
        </div>
      )}
    </>
  );
}
