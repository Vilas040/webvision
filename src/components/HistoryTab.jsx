import { useEffect, useState, useMemo } from "react";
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
import {
  DownloadIcon,
  TrashIcon,
  SearchIcon,
  ChevronRightIcon,
  ClockIcon,
  SparklesIcon,
  ChartIcon,
  CloseIcon,
  CameraIcon,
  ArrowLeftIcon,
} from "./icons/Icons.jsx";

function getSessionDurationSeconds(session) {
  const lastSampleTime =
    session.samples.length > 0 ? session.samples[session.samples.length - 1].t : session.startTime;
  const end = session.endTime ?? lastSampleTime;
  return Math.max(0, (end - session.startTime) / 1000);
}

function severityClassFor(peakScore) {
  const state = getFatigueState(peakScore, false);
  if (state === "High fatigue") return "high";
  if (state === "Mild fatigue") return "mild";
  return "alert";
}

function severityLabelFor(peakScore) {
  const state = getFatigueState(peakScore, false);
  if (state === "High fatigue") return "High fatigue";
  if (state === "Mild fatigue") return "Mild fatigue";
  return "Optimal";
}

function formatSessionDate(timestamp) {
  const d = new Date(timestamp);
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatSessionTime(timestamp) {
  const d = new Date(timestamp);
  return d.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function computeOverallStats(sessions) {
  if (!sessions || sessions.length === 0) return null;
  let totalDuration = 0;
  let allScoresSum = 0;
  let allScoresCount = 0;
  let maxPeak = 0;
  let totalAlerts = 0;
  let highCount = 0;
  let mildCount = 0;
  let alertCount = 0;

  for (const s of sessions) {
    totalDuration += getSessionDurationSeconds(s);
    const { avg, peak } = computeScoreStats(s.samples);
    if (peak > maxPeak) maxPeak = peak;
    if (s.samples && s.samples.length > 0) {
      allScoresSum += avg * s.samples.length;
      allScoresCount += s.samples.length;
    }
    totalAlerts += s.summary?.totalAlerts ?? 0;
    const sev = severityClassFor(peak);
    if (sev === "high") highCount++;
    else if (sev === "mild") mildCount++;
    else alertCount++;
  }

  const mostRecent = sessions.reduce(
    (latest, session) => (session.startTime > (latest?.startTime ?? -Infinity) ? session : latest),
    null
  );

  return {
    totalSessions: sessions.length,
    totalDuration,
    overallAvg: allScoresCount > 0 ? Math.round(allScoresSum / allScoresCount) : 0,
    highestPeak: maxPeak,
    totalAlerts,
    highCount,
    mildCount,
    alertCount,
    mostRecentId: mostRecent?.id ?? null,
  };
}

export default function HistoryTab({ refreshKey, ownerId, onGoToLive }) {
  const [sessions, setSessions] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [filterSeverity, setFilterSeverity] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileView, setMobileView] = useState("sessions"); // "sessions" | "details"

  function handleSelectSession(id) {
    setSelectedId(id);
    setMobileView("details");
  }

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const result = await getSessionsByOwner(ownerId);
      if (cancelled) return;
      if (result.ok) {
        setSessions(result.sessions);
        setLoadError(null);
        const mostRecent = result.sessions.reduce(
          (latest, session) => (session.startTime > (latest?.startTime ?? -Infinity) ? session : latest),
          null
        );
        setSelectedId((prev) => {
          if (prev && result.sessions.some((s) => s.id === prev)) {
            return prev;
          }
          return mostRecent?.id ?? null;
        });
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
    setSessions((prev) => {
      const updated = (prev ?? []).filter((s) => s.id !== id);
      if (selectedId === id) {
        const nextId = updated[0]?.id ?? null;
        setSelectedId(nextId);
        if (!nextId) {
          setMobileView("sessions");
        }
      }
      return updated;
    });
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
    setMobileView("sessions");
  }

  function handleExportCsv(session) {
    const csv = buildSessionCsv(session);
    const dateStamp = new Date(session.startTime).toISOString().slice(0, 19).replace(/[:T]/g, "-");
    downloadTextFile(`webvision-session-${dateStamp}.csv`, csv);
  }

  const overallStats = useMemo(() => computeOverallStats(sessions), [sessions]);

  const filterCounts = useMemo(() => {
    if (!sessions) return { all: 0, alert: 0, mild: 0, high: 0 };
    let alert = 0;
    let mild = 0;
    let high = 0;
    for (const s of sessions) {
      const { peak } = computeScoreStats(s.samples);
      const sev = severityClassFor(peak);
      if (sev === "high") high++;
      else if (sev === "mild") mild++;
      else alert++;
    }
    return { all: sessions.length, alert, mild, high };
  }, [sessions]);

  const filteredSessions = useMemo(() => {
    if (!sessions) return [];
    return sessions.filter((session) => {
      const { peak } = computeScoreStats(session.samples);
      const sev = severityClassFor(peak);
      if (filterSeverity !== "all" && sev !== filterSeverity) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const dateStr = `${new Date(session.startTime).toLocaleString()} ${formatDuration(getSessionDurationSeconds(session))}`.toLowerCase();
        if (!dateStr.includes(q)) return false;
      }
      return true;
    });
  }, [sessions, filterSeverity, searchQuery]);

  if (loadError) {
    return <p className="storage-error">{loadError}</p>;
  }

  if (sessions === null) {
    return (
      <div className="history-loading">
        <span className="btn-spinner" aria-hidden="true" />
        <p>Loading session history…</p>
      </div>
    );
  }

  const selectedSession = sessions.find((s) => s.id === selectedId) ?? null;

  return (
    <div className="history-tab-container">
      {sessions && sessions.length > 0 && (
        <div className="history-mobile-tabs" role="tablist" aria-label="History view mode">
          <button
            type="button"
            role="tab"
            aria-selected={mobileView === "sessions"}
            className={`history-mobile-tab ${mobileView === "sessions" ? "active" : ""}`}
            onClick={() => setMobileView("sessions")}
          >
            <ClockIcon className="history-mobile-tab-icon" />
            <span>Sessions ({sessions.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileView === "details"}
            className={`history-mobile-tab ${mobileView === "details" ? "active" : ""}`}
            onClick={() => setMobileView("details")}
            disabled={!selectedSession}
          >
            <ChartIcon className="history-mobile-tab-icon" />
            <span>Details & Analytics</span>
          </button>
        </div>
      )}

      <div className="history-grid" data-mobile-view={mobileView}>
        {actionError && <p className="storage-error">{actionError}</p>}

        <SessionSidebar
          sessions={sessions}
          filteredSessions={filteredSessions}
          selectedId={selectedId}
          onSelect={handleSelectSession}
          onDeleteAll={handleDeleteAll}
          filterSeverity={filterSeverity}
          onFilterChange={setFilterSeverity}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          filterCounts={filterCounts}
          totalDuration={overallStats?.totalDuration ?? 0}
        />

        <div className="history-main-content">
          {selectedSession ? (
            <SessionDetail
              session={selectedSession}
              sessions={sessions}
              onSelect={handleSelectSession}
              onBackToList={() => setMobileView("sessions")}
              onDelete={() => handleDelete(selectedSession.id)}
              onExport={() => handleExportCsv(selectedSession)}
            />
          ) : (
            <HistoryOverview
              sessions={sessions}
              overallStats={overallStats}
              onSelectLatest={(id) => {
                setSelectedId(id);
                setMobileView("details");
              }}
              onGoToLive={onGoToLive}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function SessionSidebar({
  sessions,
  filteredSessions,
  selectedId,
  onSelect,
  onDeleteAll,
  filterSeverity,
  onFilterChange,
  searchQuery,
  onSearchChange,
  filterCounts,
  totalDuration,
}) {
  return (
    <aside className="history-sidebar">
      <div className="history-sidebar-header">
        <div className="history-sidebar-title-col">
          <div className="history-sidebar-title-row">
            <h3 className="history-list-title">Sessions</h3>
            <span className="history-count-badge">{sessions.length}</span>
          </div>
          {sessions.length > 0 && (
            <span className="history-sidebar-meta">Total: {formatDuration(totalDuration)}</span>
          )}
        </div>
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

      {sessions.length > 0 && (
        <>
          <div className="history-search-container">
            <SearchIcon className="history-search-icon" />
            <input
              type="text"
              className="history-search-input"
              placeholder="Search by date or duration…"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              aria-label="Search sessions"
            />
            {searchQuery && (
              <button
                type="button"
                className="history-search-clear"
                onClick={() => onSearchChange("")}
                aria-label="Clear search"
              >
                <CloseIcon />
              </button>
            )}
          </div>

          <div className="history-filter-pills" role="radiogroup" aria-label="Filter sessions by fatigue severity">
            <button
              type="button"
              className={`history-filter-pill ${filterSeverity === "all" ? "active" : ""}`}
              onClick={() => onFilterChange("all")}
              aria-pressed={filterSeverity === "all"}
            >
              All <span className="filter-pill-num">{filterCounts.all}</span>
            </button>
            <button
              type="button"
              className={`history-filter-pill history-filter-pill-alert ${filterSeverity === "alert" ? "active" : ""}`}
              onClick={() => onFilterChange("alert")}
              aria-pressed={filterSeverity === "alert"}
            >
              <span className="filter-dot filter-dot-alert" aria-hidden="true" />
              Optimal <span className="filter-pill-num">{filterCounts.alert}</span>
            </button>
            <button
              type="button"
              className={`history-filter-pill history-filter-pill-mild ${filterSeverity === "mild" ? "active" : ""}`}
              onClick={() => onFilterChange("mild")}
              aria-pressed={filterSeverity === "mild"}
            >
              <span className="filter-dot filter-dot-mild" aria-hidden="true" />
              Mild <span className="filter-pill-num">{filterCounts.mild}</span>
            </button>
            <button
              type="button"
              className={`history-filter-pill history-filter-pill-high ${filterSeverity === "high" ? "active" : ""}`}
              onClick={() => onFilterChange("high")}
              aria-pressed={filterSeverity === "high"}
            >
              <span className="filter-dot filter-dot-high" aria-hidden="true" />
              High <span className="filter-pill-num">{filterCounts.high}</span>
            </button>
          </div>
        </>
      )}

      {sessions.length === 0 ? (
        <div className="history-sidebar-empty">
          <p>No recorded sessions yet.</p>
        </div>
      ) : filteredSessions.length === 0 ? (
        <div className="history-sidebar-no-results">
          <p>No matching sessions.</p>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              onFilterChange("all");
              onSearchChange("");
            }}
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="session-list-scroll">
          <ul className="session-list">
            {filteredSessions.map((session) => {
              const durationSeconds = getSessionDurationSeconds(session);
              const { avg, peak } = computeScoreStats(session.samples);
              const severityClass = severityClassFor(peak);
              const severityLabel = severityLabelFor(peak);
              const isSelected = session.id === selectedId;

              return (
                <li key={session.id}>
                  <button
                    type="button"
                    className={`session-list-item ${isSelected ? "session-list-item-active" : ""}`}
                    onClick={() => onSelect(session.id)}
                    aria-pressed={isSelected}
                  >
                    <span
                      className={`session-severity-bar session-severity-${severityClass}`}
                      aria-hidden="true"
                    />

                    <div className="session-card-header">
                      <div className="session-card-datetime">
                        <span className="session-card-date">{formatSessionDate(session.startTime)}</span>
                        <span className="session-card-sep" aria-hidden="true">•</span>
                        <span className="session-card-time">{formatSessionTime(session.startTime)}</span>
                      </div>
                      <span className="session-duration-pill tabular-nums">
                        <ClockIcon className="session-icon-xs" />
                        <span>{formatDuration(durationSeconds)}</span>
                      </span>
                    </div>

                    <div className="session-card-footer">
                      <span className={`session-status-chip session-status-${severityClass}`}>
                        <span className="session-status-dot" aria-hidden="true" />
                        <span>{severityLabel}</span>
                      </span>

                      <div className="session-card-right-group">
                        <div className="session-card-metrics">
                          <span className="session-metric-badge">
                            <span className="session-metric-lbl">Avg</span>
                            <span className="session-metric-val tabular-nums">{Math.round(avg)}</span>
                          </span>
                          <span className="session-metric-badge">
                            <span className="session-metric-lbl">Peak</span>
                            <span className="session-metric-val tabular-nums">{formatPeakScore(peak)}</span>
                          </span>
                        </div>
                        <span className="session-card-arrow" aria-hidden="true">
                          <ChevronRightIcon />
                        </span>
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </aside>
  );
}

function SessionDetail({
  session,
  sessions,
  onSelect,
  onBackToList,
  onDelete,
  onExport,
}) {
  const durationSeconds = getSessionDurationSeconds(session);
  const { avg: avgScore, peak: peakScore } = computeScoreStats(session.samples);
  const severityClass = severityClassFor(peakScore);
  const severityLabel = severityLabelFor(peakScore);

  const { downloadReport, isGenerating: isGeneratingReport } = useReportDownload();
  function handleDownloadReport() {
    downloadReport(session, durationSeconds);
  }

  function confirmDelete() {
    if (window.confirm("Delete this session record? This cannot be undone.")) {
      onDelete();
    }
  }

  const startDateFormatted = new Date(session.startTime).toLocaleDateString(undefined, {
    weekday: "short",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const startTimeFormatted = formatSessionTime(session.startTime);
  const endTimeFormatted = session.endTime ? formatSessionTime(session.endTime) : "In Progress";

  return (
    <div className="session-detail-wrapper">
      <div className="history-mobile-detail-nav">
        {onBackToList && (
          <button
            type="button"
            className="history-mobile-back-btn"
            onClick={onBackToList}
            aria-label="Back to all sessions"
          >
            <ArrowLeftIcon className="session-icon-xs" />
            <span>All sessions ({sessions?.length || 0})</span>
          </button>
        )}

        {sessions && sessions.length > 1 && (
          <div className="history-mobile-session-picker">
            <label htmlFor="history-session-picker" className="history-mobile-picker-label">
              Switch:
            </label>
            <select
              id="history-session-picker"
              className="history-mobile-picker-select"
              value={session.id}
              onChange={(e) => onSelect && onSelect(e.target.value)}
            >
              {sessions.map((s, idx) => {
                const { peak } = computeScoreStats(s.samples);
                const label = severityLabelFor(peak);
                const dateStr = formatSessionDate(s.startTime);
                const timeStr = formatSessionTime(s.startTime);
                return (
                  <option key={s.id} value={s.id}>
                    {idx === 0 ? "Latest: " : ""}{dateStr} {timeStr} • {label}
                  </option>
                );
              })}
            </select>
          </div>
        )}
      </div>

      <div className="session-detail-header-card">
        <div className="session-detail-info">
          <div className="session-detail-meta-pills">
            <span className={`session-status-chip session-status-${severityClass}`}>
              <span className="session-status-dot" aria-hidden="true" />
              {severityLabel}
            </span>
            <span className="session-detail-badge tabular-nums">
              <ClockIcon className="session-icon-xs" />
              {formatDuration(durationSeconds)}
            </span>
            <span className="session-detail-badge session-detail-samples-badge tabular-nums">
              {session.samples.length} samples
            </span>
          </div>

          <h2 className="session-detail-title">{startDateFormatted}</h2>
          <p className="session-detail-subtitle">
            Recorded from <strong>{startTimeFormatted}</strong> to <strong>{endTimeFormatted}</strong>
          </p>
        </div>

        <div className="session-detail-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onExport}
            title="Export raw timestamped sample data to CSV"
          >
            <DownloadIcon />
            Export CSV
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleDownloadReport}
            disabled={isGeneratingReport}
            title="Download formatted clinical/driver audit PDF report"
          >
            {isGeneratingReport ? <span className="btn-spinner" aria-hidden="true" /> : <DownloadIcon />}
            {isGeneratingReport ? "Generating…" : "PDF Report"}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={confirmDelete}
            title="Delete this session"
          >
            <TrashIcon />
            Delete
          </button>
        </div>
      </div>

      <SummaryCards
        durationSeconds={durationSeconds}
        avgScore={avgScore}
        peakScore={peakScore}
        totalBlinks={session.summary?.totalBlinks ?? 0}
        totalYawns={session.summary?.totalYawns ?? 0}
        totalNods={session.summary?.totalNods ?? 0}
        totalMicrosleeps={session.summary?.totalMicrosleeps ?? 0}
        totalAlerts={session.summary?.totalAlerts ?? 0}
        totalDistractions={session.summary?.totalDistractions ?? 0}
        secondsDistracted={session.summary?.secondsDistracted ?? 0}
        avgBlinkRate={session.summary?.avgBlinkRate ?? 0}
        avgBlinkDurationMs={session.summary?.avgBlinkDurationMs ?? 0}
        slowBlinks={session.summary?.slowBlinks ?? 0}
        earlyWarnings={session.summary?.earlyWarnings ?? 0}
        forecastAccuracy={computeForecastAccuracy(session.summary?.forecastHits, session.summary?.forecastMisses)}
        eyeBreaksPrompted={session.summary?.eyeBreaksPrompted ?? 0}
        eyeBreaksTaken={session.summary?.eyeBreaksTaken ?? 0}
        secondsFocused={session.summary?.secondsFocused ?? 0}
      />

      <div className="charts-grid history-charts-grid">
        <FatigueLineChart
          samples={session.samples}
          startTime={session.startTime}
          distractionEpisodes={session.distractionEpisodes ?? []}
        />
        <StateTimeChart
          secondsAlert={session.summary?.secondsAlert ?? 0}
          secondsMild={session.summary?.secondsMild ?? 0}
          secondsHigh={session.summary?.secondsHigh ?? 0}
        />
        <BlinkDurationChart samples={session.samples} startTime={session.startTime} />
      </div>
    </div>
  );
}

function HistoryOverview({ sessions, overallStats, onSelectLatest, onGoToLive }) {
  if (sessions.length === 0) {
    return (
      <div className="history-empty-card">
        <div className="history-empty-icon-ring">
          <ClockIcon className="history-empty-icon" />
        </div>
        <h2 className="history-empty-title">No Recorded Sessions Yet</h2>
        <p className="history-empty-desc">
          When you start monitoring via the Live camera or Driver mode, your fatigue scores,
          blink duration charts, head-pose deviations, and events are automatically captured and saved here.
        </p>
        {onGoToLive && (
          <button type="button" className="btn btn-primary" onClick={onGoToLive}>
            <CameraIcon />
            Start Live Monitoring
          </button>
        )}
      </div>
    );
  }

  const {
    totalSessions,
    totalDuration,
    overallAvg,
    highestPeak,
    totalAlerts,
    alertCount,
    mildCount,
    highCount,
    mostRecentId,
  } = overallStats;

  const optimalPct = totalSessions > 0 ? Math.round((alertCount / totalSessions) * 100) : 0;
  const mildPct = totalSessions > 0 ? Math.round((mildCount / totalSessions) * 100) : 0;
  const highPct = totalSessions > 0 ? Math.round((highCount / totalSessions) * 100) : 0;

  return (
    <div className="history-overview-panel">
      <div className="history-overview-hero">
        <div className="history-overview-hero-text">
          <div className="history-overview-badge">
            <SparklesIcon className="session-icon-xs" />
            <span>Telemetry Summary</span>
          </div>
          <h2 className="history-overview-title">Session History Overview</h2>
          <p className="history-overview-subtitle">
            Aggregated fatigue telemetry and performance distribution across all {totalSessions} saved sessions.
          </p>
        </div>

        {mostRecentId && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onSelectLatest(mostRecentId)}
          >
            <ChartIcon />
            Inspect Latest Session
          </button>
        )}
      </div>

      <div className="history-stats-grid">
        <div className="history-stat-card">
          <div className="history-stat-label">Total Sessions</div>
          <div className="history-stat-val tabular-nums">{totalSessions}</div>
          <div className="history-stat-sub">recorded in local storage</div>
        </div>

        <div className="history-stat-card">
          <div className="history-stat-label">Total Monitored Time</div>
          <div className="history-stat-val tabular-nums">{formatDuration(totalDuration)}</div>
          <div className="history-stat-sub">across all recorded sessions</div>
        </div>

        <div className="history-stat-card">
          <div className="history-stat-label">Historical Avg Fatigue</div>
          <div className="history-stat-val tabular-nums">{overallAvg}</div>
          <div className="history-stat-sub">0-100 baseline score</div>
        </div>

        <div className="history-stat-card">
          <div className="history-stat-label">Worst Peak Fatigue</div>
          <div className="history-stat-val tabular-nums">{formatPeakScore(highestPeak)}</div>
          <div className="history-stat-sub">
            <span className={`session-status-chip session-status-${severityClassFor(highestPeak)}`}>
              <span className="session-status-dot" aria-hidden="true" />
              {severityLabelFor(highestPeak)}
            </span>
          </div>
        </div>
      </div>

      <div className="history-distribution-card">
        <div className="history-dist-header">
          <h3 className="history-dist-title">Fatigue Severity Distribution</h3>
          <span className="history-dist-meta">{totalAlerts} total alerts triggered</span>
        </div>

        <div className="history-dist-bar-track" aria-label="Fatigue distribution bar">
          {optimalPct > 0 && (
            <div
              className="history-dist-segment history-dist-optimal"
              style={{ width: `${optimalPct}%` }}
              title={`Optimal: ${alertCount} sessions (${optimalPct}%)`}
            />
          )}
          {mildPct > 0 && (
            <div
              className="history-dist-segment history-dist-mild"
              style={{ width: `${mildPct}%` }}
              title={`Mild Fatigue: ${mildCount} sessions (${mildPct}%)`}
            />
          )}
          {highPct > 0 && (
            <div
              className="history-dist-segment history-dist-high"
              style={{ width: `${highPct}%` }}
              title={`High Fatigue: ${highCount} sessions (${highPct}%)`}
            />
          )}
        </div>

        <div className="history-dist-legend">
          <div className="dist-legend-item">
            <span className="filter-dot filter-dot-alert" aria-hidden="true" />
            <span className="dist-legend-label">Optimal ({alertCount})</span>
            <span className="dist-legend-pct">{optimalPct}%</span>
          </div>
          <div className="dist-legend-item">
            <span className="filter-dot filter-dot-mild" aria-hidden="true" />
            <span className="dist-legend-label">Mild Fatigue ({mildCount})</span>
            <span className="dist-legend-pct">{mildPct}%</span>
          </div>
          <div className="dist-legend-item">
            <span className="filter-dot filter-dot-high" aria-hidden="true" />
            <span className="dist-legend-label">High Fatigue ({highCount})</span>
            <span className="dist-legend-pct">{highPct}%</span>
          </div>
        </div>
      </div>

      <div className="history-prompt-banner">
        <div className="history-prompt-icon-col">
          <ChartIcon className="history-prompt-icon" />
        </div>
        <div className="history-prompt-text">
          <h4>Select a session on the left</h4>
          <p>
            Inspect granular second-by-second timelines, blink duration distributions,
            distraction episodes, eye-break adherence, and download clinical PDF audit reports.
          </p>
        </div>
      </div>
    </div>
  );
}
