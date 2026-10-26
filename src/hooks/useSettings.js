import { useState, useCallback } from "react";
import { playTestSound, setMasterVolume } from "../utils/alerts.js";
import { deleteSessionsByOwner } from "../utils/storage.js";

export const SOUND_ENABLED_STORAGE_KEY = "webvision.soundEnabled";
export const NOTIFICATIONS_ENABLED_STORAGE_KEY = "webvision.notificationsEnabled";
export const ALERT_VOLUME_STORAGE_KEY = "webvision.alertVolume";
export const DEFAULT_ALERT_VOLUME = 0.7;
export const VOICE_ALERTS_ENABLED_STORAGE_KEY = "webvision.voiceAlertsEnabled";
export const EYE_BREAK_ENABLED_STORAGE_KEY = "webvision.eyeBreakRemindersEnabled";
export const EYE_BREAK_INTERVAL_MINUTES_STORAGE_KEY = "webvision.eyeBreakIntervalMinutes";
export const DEFAULT_EYE_BREAK_INTERVAL_MINUTES = 20;
export const AUTO_END_MINUTES_STORAGE_KEY = "webvision.autoEndSessionMinutes";
export const DEFAULT_AUTO_END_MINUTES = 10;

function readStoredBooleanSafe(key, defaultValue) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? defaultValue : raw === "true";
  } catch {
    return defaultValue;
  }
}

function writeStoredBooleanSafe(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Ignore - storage disabled
  }
}

function readStoredNumberSafe(key, defaultValue) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw === null ? NaN : parseFloat(raw);
    return Number.isNaN(parsed) ? defaultValue : parsed;
  } catch {
    return defaultValue;
  }
}

function writeStoredNumberSafe(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Ignore
  }
}

// Reusable hook to manage user settings stored in localStorage.
// Provides all props required by SettingsDrawer.
export function useSettings(currentUserId = null) {
  const [soundEnabled, setSoundEnabled] = useState(() =>
    readStoredBooleanSafe(SOUND_ENABLED_STORAGE_KEY, true)
  );
  const [notificationsEnabled, setNotificationsEnabled] = useState(() =>
    readStoredBooleanSafe(NOTIFICATIONS_ENABLED_STORAGE_KEY, true)
  );
  const [notificationPermission, setNotificationPermission] = useState(() =>
    typeof Notification !== "undefined" ? Notification.permission : "unsupported"
  );
  const [alertVolume, setAlertVolume] = useState(() =>
    readStoredNumberSafe(ALERT_VOLUME_STORAGE_KEY, DEFAULT_ALERT_VOLUME)
  );
  const [voiceAlertsUserChoice, setVoiceAlertsUserChoice] = useState(() => {
    try {
      const raw = localStorage.getItem(VOICE_ALERTS_ENABLED_STORAGE_KEY);
      return raw === null ? null : raw === "true";
    } catch {
      return null;
    }
  });
  const [eyeBreakRemindersEnabled, setEyeBreakRemindersEnabled] = useState(() =>
    readStoredBooleanSafe(EYE_BREAK_ENABLED_STORAGE_KEY, true)
  );
  const [eyeBreakIntervalMinutes, setEyeBreakIntervalMinutes] = useState(() =>
    readStoredNumberSafe(EYE_BREAK_INTERVAL_MINUTES_STORAGE_KEY, DEFAULT_EYE_BREAK_INTERVAL_MINUTES)
  );
  const [autoEndSessionMinutes, setAutoEndSessionMinutes] = useState(() =>
    readStoredNumberSafe(AUTO_END_MINUTES_STORAGE_KEY, DEFAULT_AUTO_END_MINUTES)
  );

  const handleToggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      writeStoredBooleanSafe(SOUND_ENABLED_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const handleToggleNotifications = useCallback(() => {
    setNotificationsEnabled((prev) => {
      const next = !prev;
      writeStoredBooleanSafe(NOTIFICATIONS_ENABLED_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const handleEnableNotifications = useCallback(async () => {
    if (typeof Notification === "undefined") return;
    try {
      const perm = await Notification.requestPermission();
      setNotificationPermission(perm);
      if (perm === "granted") {
        setNotificationsEnabled(true);
        writeStoredBooleanSafe(NOTIFICATIONS_ENABLED_STORAGE_KEY, true);
      }
    } catch {
      // Permission request rejected or blocked
    }
  }, []);

  const handleVolumeChange = useCallback((newVolume) => {
    setAlertVolume(newVolume);
    setMasterVolume(newVolume);
    writeStoredNumberSafe(ALERT_VOLUME_STORAGE_KEY, newVolume);
  }, []);

  const handleTestSound = useCallback(() => {
    playTestSound();
  }, []);

  const handleToggleVoiceAlerts = useCallback(() => {
    setVoiceAlertsUserChoice((prev) => {
      const next = !(prev ?? false);
      writeStoredBooleanSafe(VOICE_ALERTS_ENABLED_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const handleToggleEyeBreakReminders = useCallback(() => {
    setEyeBreakRemindersEnabled((prev) => {
      const next = !prev;
      writeStoredBooleanSafe(EYE_BREAK_ENABLED_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const handleEyeBreakIntervalChange = useCallback((minutes) => {
    setEyeBreakIntervalMinutes(minutes);
    writeStoredNumberSafe(EYE_BREAK_INTERVAL_MINUTES_STORAGE_KEY, minutes);
  }, []);

  const handleAutoEndSessionMinutesChange = useCallback((minutes) => {
    setAutoEndSessionMinutes(minutes);
    writeStoredNumberSafe(AUTO_END_MINUTES_STORAGE_KEY, minutes);
  }, []);

  const handleClearHistory = useCallback(async () => {
    try {
      await deleteSessionsByOwner(currentUserId ?? "guest");
    } catch {
      // ignore
    }
  }, [currentUserId]);

  const settingsProps = {
    soundEnabled,
    onToggleSound: handleToggleSound,
    notificationsEnabled,
    onToggleNotifications: handleToggleNotifications,
    notificationPermission,
    onEnableNotifications: handleEnableNotifications,
    alertVolume,
    onVolumeChange: handleVolumeChange,
    onTestSound: handleTestSound,
    voiceAlertsEnabled: voiceAlertsUserChoice ?? false,
    onToggleVoiceAlerts: handleToggleVoiceAlerts,
    eyeBreakRemindersEnabled,
    onToggleEyeBreakReminders: handleToggleEyeBreakReminders,
    eyeBreakIntervalMinutes,
    onEyeBreakIntervalChange: handleEyeBreakIntervalChange,
    autoEndSessionMinutes,
    onAutoEndSessionMinutesChange: handleAutoEndSessionMinutesChange,
    showPerformancePanel: false,
    onToggleShowPerformancePanel: () => {},
    onRecalibrate: () => {},
    canRecalibrate: false,
    onClearHistory: handleClearHistory,
  };

  return {
    settingsProps,
    soundEnabled,
    alertVolume,
    voiceAlertsUserChoice,
    eyeBreakRemindersEnabled,
  };
}
