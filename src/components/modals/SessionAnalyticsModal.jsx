import { useEffect, useState, useMemo } from "react";
import { createPortal } from "react-dom";
import AnalyticsPanel from "../AnalyticsPanel.jsx";
import { ChartIcon, DownloadIcon } from "../icons/Icons.jsx";
import { getSessionsByOwner } from "../../utils/storage.js";
import { buildSessionCsv } from "../../utils/session.js";
import { downloadTextFile } from "../../utils/downloadFile.js";
import { useReportDownload } from "../../utils/report/useReportDownload.js";
import { useBodyScrollLock } from "../../hooks/useBodyScrollLock.js";
import "../../styles/feature-modals.css";

const EMPTY_SUMMARY = {
  durationSeconds: 0,
  totalBlinks: 0,
  totalYawns: 0,
  totalNods: 0,
  totalMicrosleeps: 0,
  totalAlerts: 0,
  totalDistractions: 0,
  secondsDistracted: 0,
  avgBlinkRate: 0,
  avgBlinkDurationMs: null,
  slowBlinks: 0,
  earlyWarnings: 0,
  forecastHits: 0,
  forecastMisses: 0,
  eyeBreaksPrompted: 0,
  eyeBreaksTaken: 0,
  eyeBreaksSkipped: 0,
  secondsFocused: 0,
  secondsAlert: 0,
  secondsMild: 0,
  secondsHigh: 0,
};

function getSessionDuration(session) {
  if (!session) return 0;
  const lastSampleTime =
    session.samples && session.samples.length > 0
      ? session.samples[session.samples.length - 1].t
      : session.startTime;
  const end = session.endTime ?? lastSampleTime;
  return Math.max(0, Math.round((end - session.startTime) / 1000));
}

export default function SessionAnalyticsModal({ open, onClose, ownerId }) {
  const [sessions, setSessions] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);

  const { downloadReport, isGenerating } = useReportDownload();
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return undefined;
    function handleKeyDown(e) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    async function fetchSessions() {
      setLoading(true);
      const res = await getSessionsByOwner(ownerId || "guest");
      if (cancelled) return;
      if (res.ok && res.sessions && res.sessions.length > 0) {
        setSessions(res.sessions);
        setSelectedId(res.sessions[0].id);
      } else {
        setSessions([]);
        setSelectedId(null);
      }
      setLoading(false);
    }
    fetchSessions();
    return () => {
      cancelled = true;
    };
  }, [open, ownerId]);

  const selectedSession = useMemo(() => {
    return sessions.find((s) => s.id === selectedId) || sessions[0] || null;
  }, [sessions, selectedId]);

  const summary = selectedSession?.summary || EMPTY_SUMMARY;
  const durationSeconds = selectedSession
    ? getSessionDuration(selectedSession)
    : 0;

  function handleExportCsv() {
    if (!selectedSession) return;
    const csv = buildSessionCsv(selectedSession);
    const dateStamp = new Date(selectedSession.startTime || Date.now())
      .toISOString()
      .slice(0, 19)
      .replace(/[:T]/g, "-");
    downloadTextFile(`webvision-session-${dateStamp}.csv`, csv);
  }

  function handleDownloadReport() {
    if (!selectedSession) return;
    downloadReport(selectedSession, durationSeconds);
  }

  if (!open) return null;

  return createPortal(
    <>
      <button
        type="button"
        className="feature-modal-backdrop"
        aria-label="Close session analytics"
        tabIndex={-1}
        onClick={onClose}
      />
      <div
        className="feature-modal-dialog"
        role="dialog"
        aria-labelledby="session-analytics-title"
        aria-modal="true"
      >
        <div className="feature-modal-header">
          <div className="feature-modal-header-content">
            <div className="feature-modal-header-text">
              <div className="feature-modal-title-row">
                <ChartIcon className="feature-modal-icon" />
                <h2 id="session-analytics-title" className="feature-modal-title">
                  Session analytics
                </h2>
                <span className="feature-modal-badge">
                  <span className="feature-modal-badge-dot" aria-hidden="true" />
                  {selectedSession ? "Saved Session Telemetry" : "Ready / Idle"}
                </span>
              </div>
              <p className="feature-modal-subtitle">
                Biometric telemetry, attentiveness tracking, and fatigue scoring.
              </p>
            </div>
            {selectedSession && (
              <div className="feature-modal-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleExportCsv}
                >
                  <DownloadIcon />
                  Export CSV
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleDownloadReport}
                  disabled={isGenerating}
                >
                  {isGenerating ? (
                    <span className="btn-spinner" aria-hidden="true" />
                  ) : (
                    <DownloadIcon />
                  )}
                  {isGenerating ? "Generating…" : "Download report (PDF)"}
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            className="feature-modal-close-btn"
            aria-label="Close session analytics"
            onClick={onClose}
          >
            &times;
          </button>
        </div>

        <div className="feature-modal-body">
          {sessions.length > 1 && (
            <div className="feature-modal-session-selector">
              <label htmlFor="session-picker">Select session to inspect:</label>
              <select
                id="session-picker"
                value={selectedSession?.id || ""}
                onChange={(e) => setSelectedId(e.target.value)}
              >
                {sessions.map((s, idx) => (
                  <option key={s.id} value={s.id}>
                    {idx === 0 ? "Latest — " : ""}
                    {new Date(s.startTime).toLocaleString()} ({getSessionDuration(s)}s)
                  </option>
                ))}
              </select>
            </div>
          )}

          {!selectedSession && !loading && (
            <div className="feature-modal-empty-notice">
              <p>
                <strong>No recorded sessions found yet.</strong>
              </p>
              <p>
                Once you run a monitoring session via Slide to Start, your full real-time biometric telemetry, fatigue curves, and attentiveness metrics will appear here.
              </p>
            </div>
          )}

          <AnalyticsPanel
            durationSeconds={durationSeconds}
            totalBlinks={summary.totalBlinks ?? 0}
            totalYawns={summary.totalYawns ?? 0}
            totalNods={summary.totalNods ?? 0}
            totalMicrosleeps={summary.totalMicrosleeps ?? 0}
            totalAlerts={summary.totalAlerts ?? 0}
            totalDistractions={summary.totalDistractions ?? 0}
            secondsDistracted={summary.secondsDistracted ?? 0}
            avgBlinkRate={summary.avgBlinkRate ?? 0}
            avgBlinkDurationMs={summary.avgBlinkDurationMs ?? null}
            slowBlinks={summary.slowBlinks ?? 0}
            earlyWarnings={summary.earlyWarnings ?? 0}
            forecastHits={summary.forecastHits ?? 0}
            forecastMisses={summary.forecastMisses ?? 0}
            eyeBreaksPrompted={summary.eyeBreaksPrompted ?? 0}
            eyeBreaksTaken={summary.eyeBreaksTaken ?? 0}
            eyeBreaksSkipped={summary.eyeBreaksSkipped ?? 0}
            secondsFocused={summary.secondsFocused ?? 0}
            distractionEpisodes={selectedSession?.distractionEpisodes || []}
            liveChartSamples={selectedSession?.samples || []}
            sessionStartTime={selectedSession?.startTime || null}
            secondsAlert={summary.secondsAlert ?? 0}
            secondsMild={summary.secondsMild ?? 0}
            secondsHigh={summary.secondsHigh ?? 0}
            liveForecast={null}
          />
        </div>
      </div>
    </>,
    document.body
  );
}
