// Small helpers for making the app behave well on phones: choosing a sane
// camera resolution, turning getUserMedia errors into messages a normal
// person (not a developer) can understand, and managing the Screen Wake
// Lock. Kept separate from fatigue/session logic so App.jsx doesn't get
// cluttered with device-detection details.

// True on phone-sized screens. Matches the "phone" breakpoint already used
// in styles/dashboard.css (max-width: 600px), so the JS and CSS agree on
// what counts as "a phone".
export function isSmallScreen() {
  return window.matchMedia("(max-width: 600px)").matches;
}

// True if this device has a touch screen. Used only by the optional
// Performance debug panel to show "is this a touch device?" - checked once
// on load (not something that changes while the page is open), so there's
// no need to re-check this on resize the way isSmallScreen() does.
export function isTouchDevice() {
  return "ontouchstart" in window || navigator.maxTouchPoints > 0;
}

// The video constraints to pass to getUserMedia(). We ask for the FRONT
// camera ("user" facing, i.e. selfie camera) with simple constraints.
export function getCameraConstraints() {
  return {
    video: { facingMode: "user" },
    audio: false,
  };
}

// Fallback constraints if the device or browser cannot satisfy facingMode: "user"
export function getFallbackCameraConstraints() {
  return {
    video: true,
  };
}

// True specifically for "the user (or the browser) refused camera
// permission" errors - separate from getCameraErrorMessage below so the
// CameraStage component can show the EXTRA "how to re-enable it" steps
// only for this specific case, not for every kind of camera failure.
export function isPermissionDeniedError(err) {
  return err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError");
}

// Turns a getUserMedia() failure into a friendly, specific message instead
// of a raw browser error string:
//   1. Insecure context (HTTP instead of HTTPS/localhost or missing getUserMedia API)
//   2. NotAllowedError (permission denied)
//   3. NotFoundError (no camera hardware)
//   4. NotReadableError (hardware in use by another app or tab)
//   5. OverconstrainedError (constraints cannot be satisfied)
//   6. Fallback with message/name
export function getCameraErrorMessage(err) {
  if (err && (err.name === "insecure" || err.name === "SecurityError")) {
    return "Camera access requires a secure HTTPS connection (or localhost). Please ensure the site is loaded over HTTPS.";
  }
  if (isPermissionDeniedError(err)) {
    return "Camera access was denied. Please allow camera permission for this site in your browser settings, then click Retry below.";
  }
  switch (err && err.name) {
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "No camera was found on this device. Please connect a camera and try again.";
    case "NotReadableError":
    case "TrackStartError":
      return "The camera is already in use by another app or browser tab. Close it and try again.";
    case "OverconstrainedError":
    case "ConstraintNotSatisfiedError":
      return "The requested camera constraints cannot be satisfied by your device's camera.";
    default:
      return "Could not access camera: " + (err && err.message ? err.message : (err && err.name ? err.name : "unknown error"));
  }
}

// Asks the browser to keep the screen from turning off/locking while we
// hold the returned "wake lock" object. Not every browser supports this
// (it's a newer API), and even where it's supported the browser can refuse
// the request (e.g. low battery) - either way we just return null instead
// of throwing, since staying awake is a nice-to-have, not something the
// app should break over.
export async function requestWakeLock() {
  if (!("wakeLock" in navigator)) return null;
  try {
    return await navigator.wakeLock.request("screen");
  } catch {
    return null;
  }
}

// Driver mode's full-screen request. Not every browser supports the
// Fullscreen API (notably iOS Safari), and even where it's supported the
// browser can refuse (no recent-enough user gesture, etc.) - either way
// this just resolves to false instead of throwing, since Driver mode's own
// CSS already gives it a fixed full-viewport look regardless (see
// driver-mode.css), so real fullscreen is a nice-to-have on top of that,
// never something it depends on.
export async function requestFullscreen(element) {
  if (!element || typeof element.requestFullscreen !== "function") return false;
  try {
    await element.requestFullscreen();
    return true;
  } catch {
    return false;
  }
}

// Exits fullscreen if currently in it. Safe to call even when not (or when
// the API doesn't exist at all) - callers don't need to check first.
export async function exitFullscreen() {
  if (!document.fullscreenElement || typeof document.exitFullscreen !== "function") return;
  try {
    await document.exitFullscreen();
  } catch {
    // Nothing to do - already out of fullscreen, or the browser refused.
  }
}

// Best-effort landscape lock for phones entering Driver mode. Several
// browsers don't implement the Screen Orientation lock API at all, and
// even where it exists it commonly rejects unless the page is actually in
// fullscreen - errors are swallowed either way, since this is a nicety,
// not something Driver mode depends on to work correctly in portrait too.
export function lockLandscapeOrientation() {
  const orientation = screen.orientation;
  if (!orientation || typeof orientation.lock !== "function") return;
  orientation.lock("landscape").catch(() => {});
}

export function unlockOrientation() {
  const orientation = screen.orientation;
  if (!orientation || typeof orientation.unlock !== "function") return;
  try {
    orientation.unlock();
  } catch {
    // Nothing to do.
  }
}
