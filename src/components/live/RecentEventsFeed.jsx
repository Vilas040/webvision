import { formatDuration } from "../../utils/format.js";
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
//
// `colorClass` picks ONE coloured icon per event type (no separate dot any
// more - the icon itself carries the color): microsleep=high/red,
// alert/forecastWarning=mild/amber, distraction/away=info/blue, yawn and
// eye-break bookkeeping=neutral - reusing the same state-color tokens the
// rest of the page already uses (--color-high/-mild-fill/-accent-to/-muted),
// no new colors.
const EVENT_META = {
  microsleep: { label: "Microsleep", icon: AlertTriangleIcon, colorClass: "recent-events-icon-high" },
  yawn: { label: "Yawn", icon: MouthIcon, colorClass: "recent-events-icon-neutral" },
  alert: { label: "Fatigue alert", icon: AlertTriangleIcon, colorClass: "recent-events-icon-mild" },
  forecastWarning: { label: "Early warning", icon: ChartIcon, colorClass: "recent-events-icon-mild" },
  eyeBreakDone: { label: "Eye break taken", icon: MoonIcon, colorClass: "recent-events-icon-neutral" },
  eyeBreakSkipped: { label: "Eye break skipped", icon: MoonIcon, colorClass: "recent-events-icon-neutral" },
};

// The list now scrolls within its own card (see .recent-events-scroll in
// live-page.css) instead of being hard-capped to what fits on screen -
// this just keeps a long session's feed from growing the DOM without
// bound, well past anything a scrolling list would realistically show.
const MAX_VISIBLE = 50;

export default function RecentEventsFeed({ events, distractionEpisodes, sessionStartTime }) {
  if (!sessionStartTime) {
    return <p className="recent-events-empty">No events yet this session.</p>;
  }

  const fromEvents = (events ?? [])
    .filter((e) => EVENT_META[e.type])
    .map((e) => ({
      t: e.t,
      title: EVENT_META[e.type].label,
      badge:
        e.type === "microsleep"
          ? "Critical"
          : e.type === "alert"
          ? "Alert"
          : e.type === "yawn"
          ? "Mouth"
          : e.type === "forecastWarning"
          ? "Warning"
          : e.type === "eyeBreakDone"
          ? "Done"
          : null,
      icon: EVENT_META[e.type].icon,
      colorClass: EVENT_META[e.type].colorClass,
    }));

  const fromEpisodes = (distractionEpisodes ?? []).map((ep) => ({
    t: ep.start,
    title: ep.type === "away" ? "Looked away" : "Distracted",
    badge: formatDuration((ep.end - ep.start) / 1000),
    icon: TargetIcon,
    colorClass: "recent-events-icon-info",
  }));

  const rows = [...fromEvents, ...fromEpisodes].sort((a, b) => b.t - a.t).slice(0, MAX_VISIBLE);

  if (rows.length === 0) {
    return (
      <div className="recent-events-empty-box">
        <span className="recent-events-live-pulse" />
        <p className="recent-events-empty">Monitoring active — events appear here live</p>
      </div>
    );
  }

  return (
    <div className="recent-events-scroll">
      <ul className="recent-events-list">
        {rows.map((row, index) => {
          const Icon = row.icon;
          return (
            <li className={`recent-events-row ${row.colorClass}-row`} key={`${row.t}-${index}`}>
              <div className={`recent-events-icon-wrap ${row.colorClass}-wrap`}>
                <Icon className={`recent-events-icon ${row.colorClass}`} />
              </div>
              <div className="recent-events-details">
                <span className="recent-events-title">{row.title}</span>
                <span className="recent-events-time tabular-nums">
                  {formatDuration((row.t - sessionStartTime) / 1000)}
                </span>
              </div>
              {row.badge && (
                <span className={`recent-events-badge ${row.colorClass}-badge`}>
                  {row.badge}
                </span>
              )}
            </li>
          );
        })}
        {rows.length < 4 && (
          <li className="recent-events-live-status">
            <span className="recent-events-live-pulse" />
            <span>Monitoring active — events stream live</span>
          </li>
        )}
      </ul>
      <div className="recent-events-fade" aria-hidden="true" />
    </div>
  );
}
