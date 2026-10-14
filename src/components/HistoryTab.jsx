import { useEffect, useState } from "react";
import {
  getAllSessions,
  deleteSession,
  deleteAllSessions,
} from "../utils/storage.js";
import { buildSessionCsv } from "../utils/session.js";
import { formatDuration, computeScoreStats, formatPeakScore, computeForecastAccuracy } from "../utils/format.js";
import { useReportDownload } from "../utils/report/useReportDownload.js";
import SummaryCards from "./SummaryCards.jsx";
import FatigueLineChart from "./FatigueLineChart.jsx";
import StateTimeChart from "./StateTimeChart.jsx";
import BlinkDurationChart from "./BlinkDurationChart.jsx";
import { ArrowLeftIcon, DownloadIcon, TrashIcon } from "./icons/Icons.jsx";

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

// Builds a small text file in the browser and clicks a temporary link to
// download it - the standard way to save a file with no server involved.
function downloadTextFile(filename, text) {
  const blob = new Blob([text], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

// The History tab: lists every saved session, and shows one session's full
// charts/summary when clicked. `refreshKey` is bumped by App.jsx whenever
// the current session is saved (autosave or Stop session), so this list
// stays up to date without polling.
export default function HistoryTab({ refreshKey }) {
  const [sessions, setSessions] = useState(null); // null = still loading
  const [loadError, setLoadError] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [actionError, setActionError] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const result = await getAllSessions();
      if (cancelled) return;
      if (result.ok) {
        setSessions(result.sessions);
        setLoadError(null);
      } else {
        setLoadError(result.error);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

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
    if (!window.confirm("Delete all session history? This cannot be undone.")) return;
    const result = await deleteAllSessions();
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

  return (
    <div>
      {actionError && <p className="storage-error">{actionError}</p>}

      {selectedSession ? (
        <SessionDetail
          session={selectedSession}
          onBack={() => setSelectedId(null)}
          onDelete={() => handleDelete(selectedSession.id)}
          onExport={() => handleExportCsv(selectedSession)}
        />
      ) : (
        <SessionList
          sessions={sessions}
          onSelect={setSelectedId}
          onDeleteAll={handleDeleteAll}
        />
      )}
    </div>
  );
}

function SessionList({ sessions, onSelect, onDeleteAll }) {
  if (sessions.length === 0) {
    return <p>No sessions yet - start monitoring on the Live tab to build up history.</p>;
  }

  return (
    <div>
      <div className="history-toolbar">
        <button type="button" className="btn btn-danger" onClick={onDeleteAll}>
          <TrashIcon />
          Delete all data
        </button>
      </div>
      <ul className="session-list">
        {sessions.map((session) => {
          const durationSeconds = getSessionDurationSeconds(session);
          const { avg, peak } = computeScoreStats(session.samples);
          return (
            <li key={session.id}>
              <button type="button" className="session-list-item" onClick={() => onSelect(session.id)}>
                <span className="session-date">{new Date(session.startTime).toLocaleString()}</span>
                <span className="session-stat tabular-nums">{formatDuration(durationSeconds)}</span>
                <span className="session-stat tabular-nums">avg {Math.round(avg)}</span>
                <span className="session-stat tabular-nums">peak {formatPeakScore(peak)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SessionDetail({ session, onBack, onDelete, onExport }) {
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
        {/* Ghost variant: a low-emphasis "go back" action doesn't need the
            same visual weight as Export/Delete next to it. */}
        <button type="button" className="btn btn-ghost" onClick={onBack}>
          <ArrowLeftIcon />
          Back to list
        </button>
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

      <div className="charts-row">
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
      </div>
      <div className="charts-row">
        <BlinkDurationChart samples={session.samples} startTime={session.startTime} />
      </div>
    </div>
  );
}
