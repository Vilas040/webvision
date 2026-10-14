// Session recording: turns the live detection loop's numbers into a
// storable "session" record (samples over time, notable events, and a
// summary). Pure logic only - no DOM/IndexedDB here, same style as
// fatigueScore.js's trackers - so it's easy to read and unit test on its
// own. storage.js is what actually saves the objects this file produces.

import { SLOW_BLINK_MS } from "./blinkQuality.js";

// ---------------------------------------------------------------------------
// Named constants - tune timing/limits here, nowhere else.
// ---------------------------------------------------------------------------

// How often one data point is recorded, for both the live chart and the
// saved session - NOT every single video frame, which would be far too much
// data and would also make the chart re-render 30x/second for no reason.
export const SAMPLE_INTERVAL_MS = 5_000;

// How often the in-progress session is written to IndexedDB. Page-close
// events (tab close, browser crash) aren't reliable, so this periodic
// autosave is the real safety net.
export const AUTOSAVE_INTERVAL_MS = 30_000;

// The Live tab's rolling chart only shows the trailing N minutes, so it
// stays readable during a long session.
export const LIVE_CHART_WINDOW_MS = 5 * 60 * 1000;

// The most that a single frame-to-frame gap is allowed to count towards
// "seconds spent in this fatigue state". Without this cap, a backgrounded
// browser tab (which pauses requestAnimationFrame) could resume after
// minutes away and have that entire gap wrongly added to one state.
export const MAX_FRAME_DELTA_MS = 2_000;

// A session shorter than this (or with zero samples) is almost certainly
// someone opening the page for a moment, a page reload, or a dev-mode
// double-mount - not a real monitoring session worth cluttering History
// with. Sessions this short (or shorter) are silently discarded instead of
// saved.
export const MIN_SESSION_DURATION_MS = 10_000;

// The three fatigue-state strings getFatigueState() (fatigueScore.js) can
// return - used as the keys for the "seconds spent in each state" tally.
const FATIGUE_STATES = ["Alert", "Mild fatigue", "High fatigue"];

// ---------------------------------------------------------------------------
// Session recorder
// ---------------------------------------------------------------------------

// Stateful factory (same pattern as createPerclosTracker/createMicrosleepTracker
// in fatigueScore.js) that accumulates one session's worth of data.
//
// Typical use from App.jsx's detection loop:
//   sessionRecorder.start(Date.now())                 // once, when monitoring begins
//   sessionRecorder.recordFrame({ ... })               // every frame a face is detected
//   sessionRecorder.recordEvent("yawn", Date.now())    // whenever a notable event happens
//   sessionRecorder.getSnapshot(id)                    // to read the current state (for autosave)
//   sessionRecorder.stop(Date.now())                   // once, when the user stops the session
export function createSessionRecorder() {
  let startTime = null;
  let endTime = null;
  let samples = [];
  let events = [];
  let distractionEpisodes = [];
  let openDistractionEpisode = null; // { start, type } | null

  // Running accumulators used to build the summary cheaply, instead of
  // re-scanning the whole `samples`/`events` arrays every time.
  let peakScore = 0;
  let scoreSum = 0;
  let scoreCount = 0;
  let lastFrameAtMs = null; // for computing the frame-to-frame delta below
  let lastSampleAtMs = null; // for the "has 5s passed?" check below
  let msSpentInState = { Alert: 0, "Mild fatigue": 0, "High fatigue": 0 };
  // Cumulative time spent with attentionStatus "focused" - independent of
  // the eye-break scheduler's own interval-resetting focused-time count
  // (see utils/eyeBreak.js), this one only resets with the session itself,
  // same lifecycle as msSpentInState above.
  let msFocused = 0;

  return {
    // Resets everything and starts a new session at `nowMs` (pass Date.now()
    // - sessions need a real calendar time to display, unlike the
    // performance.now() clock the detection math elsewhere uses).
    start(nowMs) {
      startTime = nowMs;
      endTime = null;
      samples = [];
      events = [];
      distractionEpisodes = [];
      openDistractionEpisode = null;
      peakScore = 0;
      scoreSum = 0;
      scoreCount = 0;
      lastFrameAtMs = null;
      lastSampleAtMs = null;
      msSpentInState = { Alert: 0, "Mild fatigue": 0, "High fatigue": 0 };
      msFocused = 0;
    },

    // Call once per detected frame. Cheap (a handful of number operations,
    // no allocation) except once every SAMPLE_INTERVAL_MS, when it appends
    // one small object to `samples` - returns that new sample so the caller
    // can also feed it straight into the live chart, or `null` if this
    // frame didn't land on a sample tick.
    //
    // `faceDetected` should always be true today (App.jsx only ever calls
    // this from inside its "a face was found this frame" branch), but it's
    // a required argument anyway so that can never silently change: if it's
    // ever false, this call becomes a full no-op for every statistic (peak,
    // average, seconds-per-state, and the samples array itself) - a "no
    // face" frame must never look like a genuine score of 0. Only the
    // frame-delta timer still updates, so the very next real frame's delta
    // stays accurate instead of looking like a huge gap.
    recordFrame({ nowMs, score, perclos, ear, bpm, avgBlinkMs, fatigueState, faceDetected, attentionStatus }) {
      if (!faceDetected) {
        lastFrameAtMs = nowMs;
        return null;
      }

      peakScore = Math.max(peakScore, score);
      scoreSum += score;
      scoreCount += 1;

      if (lastFrameAtMs !== null) {
        const delta = Math.min(nowMs - lastFrameAtMs, MAX_FRAME_DELTA_MS);
        if (delta > 0 && msSpentInState[fatigueState] !== undefined) {
          msSpentInState[fatigueState] += delta;
        }
        if (delta > 0 && attentionStatus === "focused") {
          msFocused += delta;
        }
      }
      lastFrameAtMs = nowMs;

      const dueForSample = lastSampleAtMs === null || nowMs - lastSampleAtMs >= SAMPLE_INTERVAL_MS;
      if (!dueForSample) return null;

      lastSampleAtMs = nowMs;
      const sample = { t: nowMs, score, perclos, ear, bpm, avgBlinkMs, faceDetected };
      samples.push(sample);
      return sample;
    },

    // Records a notable, timestamped moment. `type` is one of
    // "yawn" | "nod" | "microsleep" | "blink" | "alert" | "forecastWarning".
    // `extra` carries any per-event data beyond the timestamp/type (e.g. a
    // blink's `durationMs`). Returns the stored event object so a caller
    // (forecastWarning's hit/miss tracking) can mutate it later - e.g. add
    // an `outcome` field once it's known - without a second lookup.
    recordEvent(type, nowMs, extra = {}) {
      const event = { t: nowMs, type, ...extra };
      events.push(event);
      return event;
    },

    // Distraction/away episodes have a start AND end (unlike the instant
    // events above), so they're tracked separately. `type` is "distracted"
    // or "away". Guarded against double-start/end so a stray extra call
    // can never corrupt the episode list.
    startDistractionEpisode(nowMs, type) {
      if (openDistractionEpisode) return;
      openDistractionEpisode = { start: nowMs, type };
    },
    endDistractionEpisode(nowMs) {
      if (!openDistractionEpisode) return;
      distractionEpisodes.push({
        start: openDistractionEpisode.start,
        end: nowMs,
        type: openDistractionEpisode.type,
      });
      openDistractionEpisode = null;
    },

    // Just the samples from the trailing LIVE_CHART_WINDOW_MS, for the Live
    // tab's rolling chart.
    getLiveWindow(nowMs) {
      return samples.filter((s) => nowMs - s.t <= LIVE_CHART_WINDOW_MS);
    },

    // The full storable record for this session so far. Safe to call while
    // still active (endTime will be null) or after stop() (endTime is set).
    getSnapshot(id) {
      const avgScore = scoreCount > 0 ? scoreSum / scoreCount : 0;
      const countEventsOfType = (type) => events.filter((e) => e.type === type).length;

      const secondsDistracted =
        distractionEpisodes.reduce((sum, e) => sum + (e.end - e.start), 0) / 1000;

      // Every stored "blink" event already satisfies fatigue.js's
      // MAX_BLINK_DURATION_MS cutoff by construction (the detector no longer
      // completes a blink otherwise) - no extra filtering needed here. Old
      // sessions saved before durationMs existed simply have none, so this
      // filters to an empty set and the fields below default to 0.
      const qualifyingBlinks = events.filter(
        (e) => e.type === "blink" && typeof e.durationMs === "number"
      );
      const slowBlinks = qualifyingBlinks.filter((e) => e.durationMs >= SLOW_BLINK_MS).length;
      const avgBlinkDurationMs = qualifyingBlinks.length
        ? qualifyingBlinks.reduce((sum, e) => sum + e.durationMs, 0) / qualifyingBlinks.length
        : 0;
      // Same "active time" concept already used for secondsAlert/Mild/High and the
      // Live tab's Duration card, reused here instead of inventing a second one.
      const activeMinutes =
        (msSpentInState.Alert + msSpentInState["Mild fatigue"] + msSpentInState["High fatigue"]) /
        60_000;
      const avgBlinkRate = activeMinutes > 0 ? qualifyingBlinks.length / activeMinutes : 0;

      return {
        id,
        startTime,
        endTime,
        samples: [...samples],
        events: [...events],
        distractionEpisodes: [...distractionEpisodes],
        summary: {
          avgScore,
          peakScore,
          totalBlinks: countEventsOfType("blink"),
          totalYawns: countEventsOfType("yawn"),
          totalNods: countEventsOfType("nod"),
          totalMicrosleeps: countEventsOfType("microsleep"),
          totalAlerts: countEventsOfType("alert"),
          secondsAlert: msSpentInState.Alert / 1000,
          secondsMild: msSpentInState["Mild fatigue"] / 1000,
          secondsHigh: msSpentInState["High fatigue"] / 1000,
          totalDistractions: distractionEpisodes.length,
          secondsDistracted,
          avgBlinkDurationMs,
          slowBlinks,
          avgBlinkRate,
          // A forecastWarning event's `outcome` is set later, once it's
          // known whether the state actually reached High in time (see
          // AppView.jsx) - "pending" ones (no outcome yet, e.g. the session
          // ended before the window elapsed) are deliberately excluded from
          // both hits and misses.
          earlyWarnings: countEventsOfType("forecastWarning"),
          forecastHits: events.filter((e) => e.type === "forecastWarning" && e.outcome === "hit").length,
          forecastMisses: events.filter((e) => e.type === "forecastWarning" && e.outcome === "miss").length,
          eyeBreaksPrompted: countEventsOfType("eyeBreakPrompt"),
          eyeBreaksTaken: countEventsOfType("eyeBreakDone"),
          eyeBreaksSkipped: countEventsOfType("eyeBreakSkipped"),
          secondsFocused: msFocused / 1000,
        },
      };
    },

    // Marks the session finished at `nowMs`. Call getSnapshot(id) afterwards
    // to get the final record to save.
    stop(nowMs) {
      endTime = nowMs;
    },
  };
}

// Decides whether a session is worth writing to IndexedDB. Called before
// every save (autosave tick, Stop session, and the best-effort
// visibility/beforeunload save) so a session that never really got going -
// too short, or never had a single sample - doesn't clutter History.
// `nowMs` is only used while the session is still active (endTime is
// null); a finished session already has a real endTime to measure against.
export function isSessionWorthSaving(session, nowMs) {
  if (session.samples.length === 0) return false;
  const endTime = session.endTime ?? nowMs;
  return endTime - session.startTime >= MIN_SESSION_DURATION_MS;
}

// ---------------------------------------------------------------------------
// CSV export (pure string-building - the actual file download happens in
// HistoryTab.jsx, since that's a DOM/browser concern, not a data one)
// ---------------------------------------------------------------------------

// Turns one saved session record into a CSV string: sample rows, then event
// rows, then a summary - three small tables in one file, separated by a
// blank line, which every spreadsheet app handles fine.
export function buildSessionCsv(session) {
  const lines = [];

  lines.push("Session start", new Date(session.startTime).toISOString());
  lines.push("Session end", session.endTime ? new Date(session.endTime).toISOString() : "In progress");
  lines.push("");

  lines.push("Samples");
  lines.push("time,score,perclos,ear,blinksPerMinute");
  for (const s of session.samples) {
    lines.push(`${new Date(s.t).toISOString()},${s.score},${s.perclos},${s.ear},${s.bpm}`);
  }
  lines.push("");

  lines.push("Events");
  lines.push("time,type,durationMs");
  for (const e of session.events) {
    lines.push(`${new Date(e.t).toISOString()},${e.type},${e.durationMs ?? ""}`);
  }
  lines.push("");

  lines.push("Distraction episodes");
  lines.push("start,end,type");
  for (const ep of session.distractionEpisodes ?? []) {
    lines.push(`${new Date(ep.start).toISOString()},${new Date(ep.end).toISOString()},${ep.type}`);
  }
  lines.push("");

  lines.push("Summary");
  lines.push("metric,value");
  const { summary } = session;
  lines.push(`Average score,${summary.avgScore}`);
  lines.push(`Peak score,${summary.peakScore}`);
  lines.push(`Total blinks,${summary.totalBlinks}`);
  lines.push(`Total yawns,${summary.totalYawns}`);
  lines.push(`Total nods,${summary.totalNods}`);
  lines.push(`Total microsleeps,${summary.totalMicrosleeps}`);
  lines.push(`Total alerts,${summary.totalAlerts}`);
  lines.push(`Seconds in Alert,${summary.secondsAlert}`);
  lines.push(`Seconds in Mild fatigue,${summary.secondsMild}`);
  lines.push(`Seconds in High fatigue,${summary.secondsHigh}`);
  lines.push(`Total distractions,${summary.totalDistractions ?? 0}`);
  lines.push(`Seconds distracted,${summary.secondsDistracted ?? 0}`);
  lines.push(`Avg blink rate,${summary.avgBlinkRate ?? 0}`);
  lines.push(`Avg blink duration,${summary.avgBlinkDurationMs ?? 0}`);
  lines.push(`Slow blinks,${summary.slowBlinks ?? 0}`);
  lines.push(`Early warnings,${summary.earlyWarnings ?? 0}`);
  lines.push(`Forecast hits,${summary.forecastHits ?? 0}`);
  lines.push(`Forecast misses,${summary.forecastMisses ?? 0}`);
  lines.push(`Eye breaks prompted,${summary.eyeBreaksPrompted ?? 0}`);
  lines.push(`Eye breaks taken,${summary.eyeBreaksTaken ?? 0}`);
  lines.push(`Eye breaks skipped,${summary.eyeBreaksSkipped ?? 0}`);
  lines.push(`Seconds focused,${summary.secondsFocused ?? 0}`);

  return lines.join("\n");
}

// Every fatigue state name recognized above - exported so tests/other code
// can iterate over them without duplicating the list.
export { FATIGUE_STATES };
