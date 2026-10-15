import { useEffect, useState } from "react";
import LandingPage from "./pages/LandingPage.jsx";
import AppView from "./components/AppView.jsx";
import { useDelayedUnmount } from "./utils/useDelayedUnmount.js";
import "./styles/transition.css";

// Reads which page we should be on straight from the URL hash, so a
// direct link/refresh into #app or #drive skips the landing page
// entirely, and the browser Back/Forward buttons work with no router
// library.
function routeFromHash() {
  if (window.location.hash === "#app") return "app";
  if (window.location.hash === "#drive") return "drive";
  return "landing";
}

// The whole app is just this one switch: show the landing page or the
// monitoring app view, with a short crossfade between them. All the real
// work (detection, calibration, scoring, alerts, sessions, storage) lives
// inside AppView, completely unchanged by this restructuring - this file
// only decides WHICH page is showing and how it transitions.
//
// "app" and "drive" are two different hash values but share ONE mounted
// AppView instance (see appGroupMounted below) - AppView owns the camera
// stream/detection loop/calibration/session recorder, none of which can
// be duplicated or torn down just because Driver mode was entered from
// the home page instead of from inside the running app. `driverEntry`
// only tells AppView whether IT was just born straight into Driver mode
// (a fresh session, camera-permission-first flow) - entering Driver mode
// from the sidebar/control-bar on an already-mounted AppView never touches
// this prop at all.
export default function App() {
  const [route, setRoute] = useState(routeFromHash);

  // Keeps `route` in sync when the hash changes some way OTHER than the
  // goToApp/goToDrive/goToLanding calls below - the browser's Back/Forward
  // buttons are exactly that case.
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

  // Same idea, straight into Driver mode's own dedicated flow (the home
  // page's "Driver mode" pill) - a fresh session, not a continuation.
  function goToDrive() {
    setRoute("drive");
    if (window.location.hash !== "#drive") {
      window.location.hash = "#drive";
    }
  }

  // Returns to the landing page - called by AppView's logo button (and
  // Driver mode's own "Back home" once a drive ends). Clears the hash
  // without leaving a new entry in browser history (pushState with the
  // current path), so Back from the landing page doesn't just bounce
  // straight back into the app.
  function goToLanding() {
    setRoute("landing");
    if (window.location.hash) {
      window.history.replaceState("", document.title, window.location.pathname + window.location.search);
    }
  }

  // Keeps the URL hash in agreement with whether Driver mode is actually
  // active inside the already-mounted AppView (entered/exited via the
  // sidebar/control-bar, not a fresh #drive visit) - purely so the back
  // button/refresh behave sanely. Never touches `route` itself (both
  // "#app" and "#drive" map to the same mounted group below), so this
  // can't cause a remount.
  function syncDriveHash(active) {
    const next = active ? "#drive" : "#app";
    if (window.location.hash !== next) window.location.hash = next;
  }

  // Keeps each page mounted a little longer than it's actually "current",
  // so its fade-out animation has time to play before it's removed from
  // the page (see useDelayedUnmount's own comment for why a plain
  // conditional render can't do this by itself). "app" and "drive" share
  // one mount group - switching between them (Driver mode on/off inside
  // the running app) never unmounts/remounts AppView, only the plain
  // landing<->app-or-drive transition does.
  const landingMounted = useDelayedUnmount(route === "landing", 500);
  const appGroupMounted = useDelayedUnmount(route === "app" || route === "drive", 500);

  return (
    <>
      {landingMounted && (
        <div className={route === "landing" ? "page-enter" : "page-leave"}>
          <LandingPage onLaunch={goToApp} onLaunchDriverMode={goToDrive} appOpen={route === "app" || route === "drive"} />
        </div>
      )}
      {appGroupMounted && (
        <div className={route === "landing" ? "page-leave" : "page-enter"}>
          <AppView onExit={goToLanding} driverEntry={route === "drive"} onDriverModeHashSync={syncDriveHash} />
        </div>
      )}
    </>
  );
}
