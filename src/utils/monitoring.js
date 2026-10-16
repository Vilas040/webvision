// Single source of truth for "is calibration actually done yet" - every
// place in AppView.jsx/DriverMode.jsx that can compute or display a fatigue
// score/state/PERCLOS/microsleep, or fire an alert (banner, sound, voice,
// notification, alarm), must gate on this instead of repeating the
// `calibrationStatus === "done"` string comparison inline. One predicate to
// test and one to grep for, instead of scattered comparisons that are easy
// to miss adding to a new call site.

export function isMonitoringActive(calibrationStatus) {
  return calibrationStatus === "done";
}

// The alert banner specifically needs a second check beyond "is monitoring
// active": `fatigueState` can be null/undefined before the first real frame
// is scored, and must never read as "show the banner" just because it isn't
// literally the string "Alert".
export function shouldShowAlertBanner({ calibrationStatus, fatigueState }) {
  return isMonitoringActive(calibrationStatus) && !!fatigueState && fatigueState !== "Alert";
}
