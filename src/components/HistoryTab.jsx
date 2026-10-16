import { useEffect, useState } from "react";
import {
  getSessionsByOwner,
  deleteSession,
  deleteSessionsByOwner,
} from "../utils/storage.js";
import { buildSessionCsv } from "../utils/session.js";
import { downloadTextFile } from "../utils/downloadFile.js";
import { formatDuration, computeScoreStats, formatPeakScore, computeForecastAccuracy } from "../utils/format.js";
import { getFatigueState } from "../utils/fatigueScore.js";
import { useReportDownload } from "../utils/report/useReportDownload.js";
import SummaryCards from "./SummaryCards.jsx";
import FatigueLineChart from "./FatigueLineChart.jsx";
import StateTimeChart from "./StateTimeChart.jsx";
import BlinkDurationChart from "./BlinkDurationChart.jsx";
import { DownloadIcon, TrashIcon } from "./icons/Icons.jsx";

// A session still being recorded has `endTime: null`. Rather than compare
// against the live clock (which components shouldn't call directly during
// render), fall back to its last recorded sample - the History tab only
// refreshes every 30s (on autosave) anyway, so that's already how fresh
// this view's idea of "now" is.
function getSessionDurationSeconds(session) {
  const lastSampleTime =
    session.samples.length > 0 ? session.samples[session.samples.length - 1].t : session.startTime;
  const end = session.endTime ?? lastSampleTime;
  return (end - session.startTime) / 1000;
}

// The session list's small color bar - reuses getFatigueState's existing
// Alert/Mild/High thresholds (not a new/duplicated cutoff) against the
// session's peak score, so a session reads at a glance by its worst
// moment. `false` for microsleepActive: a session's peak SCORE already
// reflects a microsleep occurring (see fatigueScore.js), there's no
// separate per-session "was there ever a live microsleep" flag to pass.
function severityClassFor(peakScore) {
  const state = getFatigueState(peakScore, false);
  if (state === "High fatigue") return "high";
  if (state === "Mild fatigue") return "mild";
  return "alert";
}

// The History tab: lists every saved session OWNED BY THE CURRENT USER
// (or "guest"), and shows one session's full charts/summary when clicked.
// `refreshKey` is bumped by App.jsx whenever the current session is saved
// (autosave or Stop session), so this list stays up to date without
// polling.
export default function HistoryTab({ refreshKey, ownerId }) {
  const [sessions, setSessions] = useState(null); // null = still loading
  const [loadError, setLoadError] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [actionError, setActionError] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const result = await getSessionsByOwner(ownerId);
      if (cancelled) return;
      if (result.ok) {
        setSessions(result.sessions);
        setLoadError(null);
        // Select the most recent session by default, rather than leaving
        // the right pane empty until the user clicks one - don't assume
        // getSessionsByOwner's own ordering, just find the max startTime.
        // Only applies the FIRST time (prev ?? ...) - a later autosave-
        // driven refresh must never yank the view away from whatever
        // session the user is actually looking at.
        const mostRecent = result.sessions.reduce(
          (latest, session) => (session.startTime > (latest?.startTime ?? -Infinity) ? session : latest),
          null
        );
        setSelectedId((prev) => prev ?? mostRecent?.id ?? null);
      } else {
        setLoadError(result.error);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [refreshKey, ownerId]);

  async function handleDelete(id) {
    const result = await deleteSession(id);
    if (!result.ok) {
      setActionError(result.error);
      return;
    }
    setSessions((prev) => (prev ?? []).filter((s) => s.id !== id));
    if (selectedId === id) setSelectedId(null);
  }

  async function handleDeleteAll() {
    if (!window.confirm("Delete all of your session history? This cannot be undone.")) return;
    const result = await deleteSessionsByOwner(ownerId);
    if (!result.ok) {
      setActionError(result.error);
      return;
    }
    setSessions([]);
    setSelectedId(null);
  }

  function handleExportCsv(session) {
    const csv = buildSessionCsv(session);
    const dateStamp = new Date(session.startTime).toISOString().slice(0, 19).replace(/[:T]/g, "-");
    downloadTextFile(`webvision-session-${dateStamp}.csv`, csv);
  }

  if (loadError) {
    return <p className="storage-error">{loadError}</p>;
  }

  if (sessions === null) {
    return <p>Loading session history...</p>;
  }

  const selectedSession = sessions.find((s) => s.id === selectedId) ?? null;

  // Two-pane layout: the session list stays visible on the left at all
  // times (not swapped out for the detail view any more) - selecting a
  // session just fills the right pane, same data/handlers as before this
  // redesign, only the composition changed.
  return (
    <div className="history-grid">
      {actionError && <p className="storage-error">{actionError}</p>}

      <SessionList sessions={sessions} selectedId={selectedId} onSelect={setSelectedId} onDeleteAll={handleDeleteAll} />

      {selectedSession ? (
        <SessionDetail
          session={selectedSession}
          onDelete={() => handleDelete(selectedSession.id)}
          onExport={() => handleExportCsv(selectedSession)}
        />
      ) : (
        <p className="history-detail-empty">
          {sessions.length === 0
            ? "No sessions yet - start monitoring on the Live page to build up history."
            : "Select a session on the left to see its analytics."}
        </p>
      )}
    </div>
  );
}

function SessionList({ sessions, selectedId, onSelect, onDeleteAll }) {
  return (
    <div>
      <div className="history-list-header">
        <h3 className="history-list-title">Sessions ({sessions.length})</h3>
        <button
          type="button"
          className="icon-btn icon-btn-danger history-delete-all-btn"
          onClick={onDeleteAll}
          disabled={sessions.length === 0}
          aria-label="Delete all data"
          title="Delete all data"
        >
          <TrashIcon />
        </button>
      </div>
      {sessions.length === 0 ? (
        <p>No sessions yet.</p>
      ) : (
        <ul className="session-list">
          {sessions.map((session) => {
            const durationSeconds = getSessionDurationSeconds(session);
            const { avg, peak } = computeScoreStats(session.samples);
            return (
              <li key={session.id}>
                <button
                  type="button"
                  className={
                    session.id === selectedId ? "session-list-item session-list-item-active" : "session-list-item"
                  }
                  onClick={() => onSelect(session.id)}
                  aria-pressed={session.id === selectedId}
                >
                  <span className={`session-severity-bar session-severity-${severityClassFor(peak)}`} aria-hidden="true" />
                  <span className="session-date">{new Date(session.startTime).toLocaleString()}</span>
                  <span className="session-stat tabular-nums">{formatDuration(durationSeconds)}</span>
                  <span className="session-stat tabular-nums">avg {Math.round(avg)}</span>
                  <span className="session-stat tabular-nums">peak {formatPeakScore(peak)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function SessionDetail({ session, onDelete, onExport }) {
  const durationSeconds = getSessionDurationSeconds(session);
  // Derived from the exact samples the line chart below plots (same as the
  // Live view's AnalyticsPanel), instead of the saved summary's own
  // separately-tracked avgScore/peakScore - see computeScoreStats.
  const { avg: avgScore, peak: peakScore } = computeScoreStats(session.samples);

  // `durationSeconds` is the exact value the Duration card above shows -
  // passed straight through to the PDF so its header always matches.
  const { downloadReport, isGenerating: isGeneratingReport } = useReportDownload();
  function handleDownloadReport() {
    downloadReport(session, durationSeconds);
  }

  return (
    <div>
      <div className="history-toolbar">
        <button type="button" className="btn btn-secondary" onClick={onExport}>
          <DownloadIcon />
          Export CSV
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={handleDownloadReport}
          disabled={isGeneratingReport}
        >
          {isGeneratingReport ? <span className="btn-spinner" aria-hidden="true" /> : <DownloadIcon />}
          {isGeneratingReport ? "Generating…" : "Download report (PDF)"}
        </button>
        <button type="button" className="btn btn-danger" onClick={onDelete}>
          <TrashIcon />
          Delete this session
        </button>
      </div>

      <SummaryCards
        durationSeconds={durationSeconds}
        avgScore={avgScore}
        peakScore={peakScore}
        // `?? 0` covers sessions saved before the Blinks card existed - old
        // records simply don't have this field yet.
        totalBlinks={session.summary.totalBlinks ?? 0}
        totalYawns={session.summary.totalYawns}
        totalNods={session.summary.totalNods}
        totalMicrosleeps={session.summary.totalMicrosleeps}
        totalAlerts={session.summary.totalAlerts}
        // `?? 0` covers sessions saved before distraction tracking existed.
        totalDistractions={session.summary.totalDistractions ?? 0}
        secondsDistracted={session.summary.secondsDistracted ?? 0}
        // `?? 0` covers sessions saved before blink-quality tracking existed.
        avgBlinkRate={session.summary.avgBlinkRate ?? 0}
        avgBlinkDurationMs={session.summary.avgBlinkDurationMs ?? 0}
        slowBlinks={session.summary.slowBlinks ?? 0}
        // `?? 0` covers sessions saved before forecast tracking existed.
        earlyWarnings={session.summary.earlyWarnings ?? 0}
        forecastAccuracy={computeForecastAccuracy(session.summary.forecastHits, session.summary.forecastMisses)}
        // `?? 0` covers sessions saved before eye-break reminders existed.
        eyeBreaksPrompted={session.summary.eyeBreaksPrompted ?? 0}
        eyeBreaksTaken={session.summary.eyeBreaksTaken ?? 0}
        secondsFocused={session.summary.secondsFocused ?? 0}
      />

      <div className="charts-grid">
        <FatigueLineChart
          samples={session.samples}
          startTime={session.startTime}
          distractionEpisodes={session.distractionEpisodes ?? []}
        />
        <StateTimeChart
          secondsAlert={session.summary.secondsAlert}
          secondsMild={session.summary.secondsMild}
          secondsHigh={session.summary.secondsHigh}
        />
        <BlinkDurationChart samples={session.samples} startTime={session.startTime} />
      </div>
    </div>
  );
}
