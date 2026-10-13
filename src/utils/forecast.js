// Fatigue trend forecasting: fits a least-squares line to the recent
// smoothed fatigue score and, if the trend is genuinely rising (not just
// noise), estimates how many minutes until the Mild/High thresholds. Pure
// logic only - no DOM/React - same factory-function-holding-private-state
// pattern as attention.js/blinkQuality.js, so it's easy to test on its own.

import { FATIGUE_ALERT_MAX, FATIGUE_MILD_MAX } from "./fatigueScore.js";

// How far back the regression looks when fitting the trend line.
export const FORECAST_WINDOW_MS = 3 * 60 * 1000; // 3 minutes

// Minimum span of data required before a forecast is attempted at all - a
// regression over less than this is too easily skewed by one noisy moment.
export const FORECAST_MIN_DATA_MS = 2 * 60 * 1000; // 2 minutes

// How often a new sample is accepted into the window - matches "sampled
// about once per second" for the caller's smoothed score.
export const FORECAST_SAMPLE_INTERVAL_MS = 1_000;

// How often the regression is actually refit. Refitting every single
// accepted sample would be wasted work - the trend doesn't meaningfully
// change within a few seconds anyway.
export const FORECAST_REFIT_INTERVAL_MS = 5_000;

// A slope below this (points per minute) is too shallow to call "rising" -
// treated as stable/noise instead of worth forecasting.
export const FORECAST_MIN_SLOPE_PER_MIN = 1.5;

// How well the line has to fit the points (0-1, R-squared) before the trend
// is trusted enough to forecast from, rather than dismissed as noise (e.g. a
// single spike can produce a steep but poorly-fit slope).
export const FORECAST_MIN_R2 = 0.4;

// Forecasts further out than this are considered too speculative to show.
export const FORECAST_MAX_HORIZON_MIN = 30;

// Smoothing factor for the minutes-to-threshold estimate, so a borderline
// slope/intercept wobble between refits doesn't make the displayed "~N min"
// number jump around - same idea as fatigueScore.js's own EMA.
export const FORECAST_MINUTES_EMA_ALPHA = 0.3;

// Ordinary least squares over `{ t, score }` points. `x` is expressed in
// minutes since the window's first point (not raw epoch ms) purely to keep
// the numbers small and numerically stable - the resulting slope is
// therefore already in points-per-minute.
function fitLine(points) {
  const n = points.length;
  const t0 = points[0].t;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (const p of points) {
    const x = (p.t - t0) / 60_000;
    sumX += x;
    sumY += p.score;
    sumXY += x * p.score;
    sumXX += x * x;
  }
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) return null; // all points at the same x (shouldn't happen with real timestamps)

  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;

  const meanY = sumY / n;
  let ssTot = 0;
  let ssRes = 0;
  for (const p of points) {
    const x = (p.t - t0) / 60_000;
    const predicted = slope * x + intercept;
    ssRes += (p.score - predicted) ** 2;
    ssTot += (p.score - meanY) ** 2;
  }
  const r2 = ssTot === 0 ? 0 : Math.max(0, 1 - ssRes / ssTot);

  return { slope, r2 };
}

// Blends a new value into a running EMA. Resets cleanly to `next` once the
// previous value is null (nothing to blend with yet), and passes `null`
// straight through (nothing to smooth) so a trend that stops qualifying
// doesn't leave a stale smoothed number behind.
function smoothTowards(previous, next, alpha) {
  if (next === null) return null;
  if (previous === null) return next;
  return alpha * next + (1 - alpha) * previous;
}

// Stateful factory. Call `update(score, nowMs)` roughly once per frame (it
// internally no-ops almost every call - see FORECAST_SAMPLE_INTERVAL_MS/
// FORECAST_REFIT_INTERVAL_MS) with the same smoothed fatigue score shown in
// the UI. Returns the latest { trend, slopePerMin, r2, minutesToMild,
// minutesToHigh } on every call (not just on a refit tick).
export function createFatigueForecaster({
  windowMs = FORECAST_WINDOW_MS,
  minDataMs = FORECAST_MIN_DATA_MS,
  sampleIntervalMs = FORECAST_SAMPLE_INTERVAL_MS,
  refitIntervalMs = FORECAST_REFIT_INTERVAL_MS,
  minSlopePerMin = FORECAST_MIN_SLOPE_PER_MIN,
  minR2 = FORECAST_MIN_R2,
  maxHorizonMin = FORECAST_MAX_HORIZON_MIN,
  minutesEmaAlpha = FORECAST_MINUTES_EMA_ALPHA,
  mildThreshold = FATIGUE_ALERT_MAX,
  highThreshold = FATIGUE_MILD_MAX,
} = {}) {
  let samples = []; // { t, score }, pruned to the trailing windowMs
  let lastSampleAtMs = null;
  let lastFitAtMs = null;
  let smoothedMinutesToMild = null;
  let smoothedMinutesToHigh = null;
  let latest = { trend: "stable", slopePerMin: 0, r2: 0, minutesToMild: null, minutesToHigh: null };

  function prune(nowMs) {
    while (samples.length > 0 && nowMs - samples[0].t > windowMs) {
      samples.shift();
    }
  }

  return {
    update(score, nowMs) {
      if (lastSampleAtMs !== null && nowMs - lastSampleAtMs < sampleIntervalMs) {
        return latest;
      }
      lastSampleAtMs = nowMs;
      samples.push({ t: nowMs, score });
      prune(nowMs);

      if (lastFitAtMs !== null && nowMs - lastFitAtMs < refitIntervalMs) {
        return latest;
      }
      lastFitAtMs = nowMs;

      const dataSpanMs = samples.length > 0 ? nowMs - samples[0].t : 0;
      if (dataSpanMs < minDataMs) {
        latest = { trend: "stable", slopePerMin: 0, r2: 0, minutesToMild: null, minutesToHigh: null };
        return latest;
      }

      const fit = fitLine(samples);
      if (!fit) return latest;

      const { slope, r2 } = fit;
      const isRising = slope >= minSlopePerMin && r2 >= minR2 && score < highThreshold;
      const trend = isRising ? "rising" : slope <= -minSlopePerMin ? "falling" : "stable";

      let minutesToMild = null;
      let minutesToHigh = null;
      if (isRising) {
        if (score < mildThreshold) {
          const m = (mildThreshold - score) / slope;
          if (m > 0 && m <= maxHorizonMin) minutesToMild = m;
        }
        const m = (highThreshold - score) / slope;
        if (m > 0 && m <= maxHorizonMin) minutesToHigh = m;
      }

      smoothedMinutesToMild = smoothTowards(smoothedMinutesToMild, minutesToMild, minutesEmaAlpha);
      smoothedMinutesToHigh = smoothTowards(smoothedMinutesToHigh, minutesToHigh, minutesEmaAlpha);

      latest = {
        trend,
        slopePerMin: slope,
        r2,
        minutesToMild: minutesToMild === null ? null : smoothedMinutesToMild,
        minutesToHigh: minutesToHigh === null ? null : smoothedMinutesToHigh,
      };
      return latest;
    },

    // True once at least minDataMs of samples have been collected - the UI
    // uses this to show "Gathering data..." instead of trusting `trend`
    // during the first couple of minutes, when a fit would be unreliable.
    isReady(nowMs) {
      return samples.length > 0 && nowMs - samples[0].t >= minDataMs;
    },

    getLatest() {
      return latest;
    },
  };
}
