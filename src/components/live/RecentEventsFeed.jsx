import { formatElapsedClock, formatDuration } from "../../utils/format.js";
import { AlertTriangleIcon, MouthIcon, ChartIcon, MoonIcon, TargetIcon } from "../icons/Icons.jsx";

// Instant session events worth a quick glance - microsleeps, yawns,
// distraction/away episodes, forecast early warnings, eye breaks. Every
// value here already exists elsewhere (AppView's `liveEvents`/
// `liveDistractionEpisodes` state, both display-only mirrors of the
// session recorder's own data - see AppView.jsx's own comment on
// liveEvents) - this component only merges, filters, and formats them for
// display. Deliberately excludes "blink"/"nod" events (too frequent to be
// a meaningful feed entry) and raw "alert" events once a forecastWarning/
// distraction covers the same moment - kept simple as one flat recency
// list, newest first, same as the user's own example ("02:14 Microsleep",
// "01:50 Distracted 6s", "01:20 Yawn").
const EVENT_META = {
  microsleep: { label: "Microsleep", icon: AlertTriangleIcon },
  yawn: { label: "Yawn", icon: MouthIcon },
  alert: { label: "Fatigue alert", icon: AlertTriangleIcon },
  forecastWarning: { label: "Early warning", icon: ChartIcon },
  eyeBreakDone: { label: "Eye break taken", icon: MoonIcon },
  eyeBreakSkipped: { label: "Eye break skipped", icon: MoonIcon },
};

const MAX_VISIBLE = 8;

export default function RecentEventsFeed({ events, distractionEpisodes, sessionStartTime }) {
  if (!sessionStartTime) {
    return <p className="recent-events-empty">No events yet this session.</p>;
  }

  const fromEvents = (events ?? [])
    .filter((e) => EVENT_META[e.type])
    .map((e) => ({ t: e.t, ...EVENT_META[e.type] }));

  const fromEpisodes = (distractionEpisodes ?? []).map((ep) => ({
    t: ep.start,
    icon: TargetIcon,
    label: `${ep.type === "away" ? "Looked away" : "Distracted"} ${formatDuration((ep.end - ep.start) / 1000)}`,
  }));

  const rows = [...fromEvents, ...fromEpisodes].sort((a, b) => b.t - a.t).slice(0, MAX_VISIBLE);

  if (rows.length === 0) {
    return <p className="recent-events-empty">No events yet this session.</p>;
  }

  return (
    <ul className="recent-events-list">
      {rows.map((row, index) => {
        const Icon = row.icon;
        return (
          <li className="recent-events-row" key={`${row.t}-${index}`}>
            <Icon className="recent-events-icon" />
            <span className="recent-events-time tabular-nums">{formatElapsedClock(row.t - sessionStartTime)}</span>
            <span className="recent-events-label">{row.label}</span>
          </li>
        );
      })}
    </ul>
  );
}
