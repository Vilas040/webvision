import { AlertTriangleIcon, ChartIcon, EyeIcon } from "../../icons/Icons.jsx";
import {
  DRIVER_ATTENTION_MESSAGES,
  DRIVER_MILD_SUGGESTIONS,
  DRIVER_HIGH_SUGGESTIONS,
  DRIVER_MICROSLEEP_MESSAGE,
  DRIVER_MICROSLEEP_RECOVERY,
} from "../../../utils/alerts.js";

// The Driver HUD's own wide warning banner - reuses `.driver-alert-banner`
// to surface driving-specific fatigue, microsleep, road-attention,
// post-recovery confirmation ("You were distracted.", "You fell asleep."),
// and early-warning alerts with concise roadside copy.
export default function DriverAlertBanner({
  alertBannerOpen = true,
  lastAlertContent,
  alertRecovered = false,
  currentBreakTip,
  driverHighTip,
  attentionAlertType = null,
  attentionRecovered = false,
  forecastWarning = null,
}) {
  let isHigh = false;
  let isRecovered = false;
  let title;
  let message;
  let Icon = AlertTriangleIcon;
  let role = "status";

  if (alertBannerOpen && lastAlertContent) {
    if (alertRecovered) {
      isRecovered = true;
      title = DRIVER_MICROSLEEP_RECOVERY.title;
      message = DRIVER_MICROSLEEP_RECOVERY.message;
    } else {
      isHigh = lastAlertContent.state === "High fatigue";
      const isMicrosleep = isHigh && lastAlertContent.microsleep;
      role = "alert";

      if (isMicrosleep) {
        title = "Microsleep detected.";
        message = DRIVER_MICROSLEEP_MESSAGE;
      } else if (isHigh) {
        title = "High fatigue detected.";
        message = driverHighTip || DRIVER_HIGH_SUGGESTIONS[0];
      } else {
        title = "Mild fatigue detected.";
        message = currentBreakTip || DRIVER_MILD_SUGGESTIONS[0];
      }
    }
  } else if (attentionAlertType === "distracted" || attentionAlertType === "away") {
    Icon = EyeIcon;
    isRecovered = Boolean(attentionRecovered);
    const copy = DRIVER_ATTENTION_MESSAGES[attentionAlertType];
    title = isRecovered ? copy.recoveredTitle : copy.activeTitle;
    message = isRecovered ? copy.recoveredMessage : copy.activeMessage;
  } else if (forecastWarning) {
    Icon = ChartIcon;
    title = "Fatigue rising.";
    message = `High fatigue ${
      forecastWarning.minutes > 0 ? `in ~${forecastWarning.minutes} min` : "imminent"
    } — plan a stop soon.`;
  } else {
    return null;
  }

  const variantClass = isRecovered
    ? " driver-alert-banner-recovered"
    : isHigh
    ? " driver-alert-banner-high"
    : " driver-alert-banner-mild";

  return (
    <div className={`driver-alert-banner${variantClass}`} role={role}>
      <Icon className="driver-alert-banner-icon" />
      <p className="driver-alert-banner-text">
        <span className="driver-alert-banner-title">{title}</span> {message}
      </p>
    </div>
  );
}
