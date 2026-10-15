import { AlertTriangleIcon } from "../../icons/Icons.jsx";

// The Driver HUD's own wide warning banner - shown only while a fatigue
// alert is open (alertBannerOpen, exactly as AlertToast.jsx already
// computes it in the normal view). Title wording mirrors AlertToast's own
// High/Microsleep/Mild derivation so the two stay consistent, but this is
// read-only/glanceable - no Snooze/Silence controls, deliberately, since
// Driver mode's whole point is nothing to interact with while driving.
// The edge-glow pulse itself lives on DriverMode.jsx's outer wrapper, not
// here - this only renders the banner's text.
export default function DriverAlertBanner({ lastAlertContent, currentBreakTip }) {
  const isHigh = lastAlertContent.state === "High fatigue";
  const isMicrosleep = isHigh && lastAlertContent.microsleep;

  const title = isMicrosleep ? "Microsleep detected" : isHigh ? "High fatigue detected" : "Mild fatigue detected";

  return (
    <div className={`driver-alert-banner${isHigh ? " driver-alert-banner-high" : " driver-alert-banner-mild"}`} role="alert">
      <AlertTriangleIcon className="driver-alert-banner-icon" />
      <p className="driver-alert-banner-text">
        <span className="driver-alert-banner-title">{title}.</span> Take a break: {currentBreakTip}
      </p>
    </div>
  );
}
