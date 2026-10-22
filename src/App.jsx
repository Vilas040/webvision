import { useCallback, useEffect, useState } from "react";
import LandingPage from "./pages/LandingPage.jsx";
import AppView from "./components/AppView.jsx";
import AuthScreen from "./components/auth/AuthScreen.jsx";
import LegacyImportPrompt from "./components/auth/LegacyImportPrompt.jsx";
import { AuthProvider } from "./context/AuthContext.jsx";
import { useAuth } from "./hooks/useAuth.js";
import { useDelayedUnmount } from "./utils/useDelayedUnmount.js";
import "./styles/transition.css";

// Reads which page we should be on straight from the URL hash, so a
// direct link/refresh into #app or #drive skips the landing page
// entirely, and the browser Back/Forward buttons work with no router
// library. "#auth" is never written to the hash itself (it's always a
// short-lived detour on the way to #app/#drive) so a refresh while on it
// just lands back on the landing page, which is fine.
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
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}

function AppRoutes() {
  const [route, setRoute] = useState(routeFromHash);
  // Where goToApp/goToDrive were headed when the auth gate intercepted
  // them - resumed once AuthScreen reports success. null means "nowhere
  // in particular" (e.g. the landing header's own Sign in button), in
  // which case success just stays on the landing page.
  const [pendingRoute, setPendingRoute] = useState(null);
  const [authInitialTab, setAuthInitialTab] = useState("signin");
  const [driverDetails, setDriverDetails] = useState(null);
  const { isSignedInOrGuest, loading, continueAsGuest, legacyImportCandidate, resolveLegacyImport } = useAuth();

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

  // Updates the URL hash (so Back can return here) AND the state directly
  // (so the transition starts immediately, without waiting on the
  // hashchange event to round-trip).
  function navigateToApp() {
    setRoute("app");
    if (window.location.hash !== "#app") {
      window.location.hash = "#app";
    }
  }

  // Same idea, straight into Driver mode's own dedicated flow (the home
  // page's "Driver mode" pill) - a fresh session, not a continuation.
  function navigateToDrive() {
    setRoute("drive");
    if (window.location.hash !== "#drive") {
      window.location.hash = "#drive";
    }
  }

  // The auth gate: Slide-to-enter goes through here first. Nobody signed in
  // (and no guest choice made this tab session) -> detour to the auth screen,
  // remembering where we were headed so AuthScreen can resume it on success.
  function goToApp() {
    if (loading) return;
    if (!isSignedInOrGuest) {
      setPendingRoute("app");
      setAuthInitialTab("signin");
      setRoute("auth");
      return;
    }
    navigateToApp();
  }

  // Driver mode entry: receives optional { driverName, tripType } from the
  // in-page setup modal. Zero-friction: if not signed in, automatically
  // continues as a guest and marks the driver disclaimer as acknowledged
  // so the user launches right into monitoring without an auth detour.
  function goToDrive(details) {
    if (loading) return;
    if (details) {
      setDriverDetails(details);
    }
    if (!isSignedInOrGuest) {
      continueAsGuest();
    }
    try {
      localStorage.setItem("webvision_driver_mode_ack_v1", "true");
    } catch {
      // Storage unavailable, ignore
    }
    navigateToDrive();
  }

  // The landing header's own "Sign in" button (already signed in or a
  // guest, or not) and a guest's "Create account" link both land here
  // directly, with no app/drive destination in mind - tab defaults to
  // "signin" unless the caller asks for "signup" (the guest upgrade path).
  function goToAuth(tab = "signin") {
    setPendingRoute(null);
    setAuthInitialTab(tab);
    setRoute("auth");
  }

  // Called by AuthScreen once sign-in/sign-up/guest succeeds - continues
  // on to whichever of goToApp/goToDrive the user originally triggered,
  // or just settles back on the landing page if there was no pending
  // destination (the header's direct Sign in/Create account entry).
  function resumePendingRoute() {
    const target = pendingRoute;
    setPendingRoute(null);
    if (target === "drive") navigateToDrive();
    else if (target === "app") navigateToApp();
    else setRoute("landing");
  }

  // Backing out of the auth screen (its own back button) just returns
  // home - nothing was entered yet, so there's no pending route to clean
  // up beyond clearing it.
  function cancelAuth() {
    setPendingRoute(null);
    setRoute("landing");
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
  //
  // useCallback with an empty dep array is load-bearing, not an
  // optimization: AppView.jsx passes this to an effect keyed on
  // [isDriverMode, onDriverModeHashSync]. Without a stable identity here,
  // EVERY AppRoutes re-render (for any reason at all, e.g. leaving the app
  // right after sign-out) hands AppView a "new" callback, re-firing that
  // effect with the still-current isDriverMode (false outside Driver
  // mode) - which reasserts hash "#app" a tick after goToLanding just
  // cleared it, firing a real hashchange and bouncing `route` straight
  // back to "app". Keeping this reference stable means the effect only
  // re-fires when isDriverMode itself actually changes, as intended.
  const syncDriveHash = useCallback((active) => {
    const next = active ? "#drive" : "#app";
    if (window.location.hash !== next) window.location.hash = next;
  }, []);

  // Keeps each page mounted a little longer than it's actually "current",
  // so its fade-out animation has time to play before it's removed from
  // the page (see useDelayedUnmount's own comment for why a plain
  // conditional render can't do this by itself). "app" and "drive" share
  // one mount group - switching between them (Driver mode on/off inside
  // the running app) never unmounts/remounts AppView, only the plain
  // landing<->app-or-drive transition does.
  const landingMounted = useDelayedUnmount(route === "landing", 500);
  const appGroupMounted = useDelayedUnmount(route === "app" || route === "drive", 500);
  const authMounted = useDelayedUnmount(route === "auth", 500);

  return (
    <>
      {landingMounted && (
        <div className={route === "landing" ? "page-enter" : "page-leave"}>
          <LandingPage
            onLaunch={goToApp}
            onLaunchDriverMode={goToDrive}
            onOpenAuth={goToAuth}
            appOpen={route === "app" || route === "drive"}
          />
        </div>
      )}
      {authMounted && (
        <div className={route === "auth" ? "page-enter" : "page-leave"}>
          <AuthScreen initialTab={authInitialTab} onSuccess={resumePendingRoute} onCancel={cancelAuth} />
        </div>
      )}
      {appGroupMounted && (
        <div className={route === "landing" ? "page-leave" : "page-enter"}>
          <AppView
            onExit={goToLanding}
            driverEntry={route === "drive"}
            driverDetails={driverDetails}
            onDriverModeHashSync={syncDriveHash}
            onOpenAuth={() => goToAuth("signup")}
          />
        </div>
      )}
      {/* Global, independent of `route` - a freshly-created account can
          surface this right before resumePendingRoute lands anywhere
          (landing, app, or drive), so it's rendered here rather than
          inside AuthScreen itself. */}
      {legacyImportCandidate && (
        <LegacyImportPrompt
          count={legacyImportCandidate.count}
          onImport={() => resolveLegacyImport("account")}
          onKeepAsGuest={() => resolveLegacyImport("guest")}
        />
      )}
    </>
  );
}
