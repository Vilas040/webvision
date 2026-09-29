// Small display-formatting helpers shared by more than one component.
// Kept in their own file (rather than exported alongside a component) so
// Vite's Fast Refresh can still treat each component file as "only exports
// a component", which is what makes hot-reloading during development fast
// and reliable.

// Turns a number of seconds into "1h 04m" / "4m 30s" / "12s" for display.
export function formatDuration(totalSeconds) {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;

  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  if (minutes > 0) return `${minutes}m ${String(secs).padStart(2, "0")}s`;
  return `${secs}s`;
}

// Turns a number of milliseconds into a short clock-style label:
// "mm:ss" normally, or "h:mm:ss" once it passes an hour. Used for chart
// x-axis labels, which need to be short and always the same width (no
// rotating/wrapping) - "1:04:30" instead of a full wall-clock timestamp.
export function formatElapsedClock(totalMs) {
  const totalSeconds = Math.max(0, Math.round(totalMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}
