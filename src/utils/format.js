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

// Derives average/peak fatigue score directly from the same `samples` array
// a line chart plots (each a { score, ... } object), instead of trusting a
// separately-tracked running accumulator - guarantees the two numbers can
// never disagree with what's actually drawn on the chart, and that peak
// never gets stuck at 0 just because a separate accumulator hasn't been
// flushed into state yet.
export function computeScoreStats(samples) {
  if (!samples || samples.length === 0) return { avg: 0, peak: 0 };
  let sum = 0;
  let peak = 0;
  for (const s of samples) {
    sum += s.score;
    if (s.score > peak) peak = s.score;
  }
  return { avg: sum / samples.length, peak };
}

// Peak score display: a tiny nonzero peak (e.g. 0.4) would otherwise round
// down to a misleading "0" - show one decimal place below 1, nearest whole
// number (same as Average) otherwise.
export function formatPeakScore(value) {
  if (value > 0 && value < 1) return value.toFixed(1);
  return String(Math.round(value));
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

// Forecast early-warning accuracy, as a display string: hits / (hits +
// misses), rounded to a whole percent. "Pending" warnings (no outcome yet)
// never factor in - see session.js's own comment on why. "—" (not "0%")
// once there's nothing resolved yet, since 0% would misleadingly read as
// "every warning missed" rather than "no warnings resolved yet".
export function computeForecastAccuracy(hits, misses) {
  const totalResolved = (hits ?? 0) + (misses ?? 0);
  if (totalResolved === 0) return "—";
  return `${Math.round(((hits ?? 0) / totalResolved) * 100)}%`;
}
