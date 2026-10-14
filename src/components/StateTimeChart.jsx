import { useMemo } from "react";
import { Doughnut } from "react-chartjs-2";
import { useResolvedTheme } from "../utils/theme.js";
import { buildStateTimeChartConfig } from "../utils/chartStateTimeConfig.js";

// Doughnut chart of how many seconds were spent in each fatigue state.
// Used on both tabs: the Live tab passes the current session's running
// totals, the History tab passes one past session's final totals. See
// chartStateTimeConfig.js for the colors/shapes - kept in its own file so
// this one only exports a component (required for Vite Fast Refresh) and
// so the PDF report's off-screen renderer can reuse the exact same
// config-building logic.
export default function StateTimeChart({ secondsAlert, secondsMild, secondsHigh }) {
  // Re-renders (and recomputes the config below) whenever the user
  // toggles light/dark mode.
  const theme = useResolvedTheme();
  const total = secondsAlert + secondsMild + secondsHigh;

  const { data, options } = useMemo(
    () => buildStateTimeChartConfig({ secondsAlert, secondsMild, secondsHigh, theme }),
    [secondsAlert, secondsMild, secondsHigh, theme]
  );

  // The empty state gets the same card treatment as the real chart (see
  // the wrapping <div> below) so History/Live don't show a bare, unstyled
  // line of text where a chart would otherwise be.
  return (
    <div className="card chart-card">
      {total <= 0 ? (
        <p className="chart-empty-message">No data yet.</p>
      ) : (
        <div className="chart-container chart-container-small">
          <Doughnut data={data} options={options} />
        </div>
      )}
    </div>
  );
}
