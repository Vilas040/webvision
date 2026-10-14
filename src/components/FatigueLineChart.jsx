import { useMemo } from "react";
import { Line } from "react-chartjs-2";
import { useResolvedTheme } from "../utils/theme.js";
import { buildFatigueLineChartConfig } from "../utils/chartFatigueLineConfig.js";

// Line chart of fatigue score + PERCLOS over time. Used two places:
//  - the Live tab, fed the trailing 5-minute rolling window of samples
//  - the History tab's session detail view, fed one whole past session's samples
// See chartFatigueLineConfig.js for the colors/shapes/`liveForecast` behavior -
// kept in its own file so this one only exports a component (required for
// Vite Fast Refresh) and so the PDF report's off-screen renderer can reuse
// the exact same config-building logic.
export default function FatigueLineChart({ samples, startTime, distractionEpisodes = [], liveForecast = null }) {
  // Re-renders (and recomputes the config below) whenever the user
  // toggles light/dark mode - see useResolvedTheme's comment in theme.js
  // for why this is a hook instead of a prop passed down from App.jsx.
  const theme = useResolvedTheme();

  // useMemo avoids rebuilding these objects on every render for no reason -
  // they only need to change when the underlying samples, or the theme
  // (which changes the line colors), do.
  const { data, options, plugins } = useMemo(
    () => buildFatigueLineChartConfig({ samples, startTime, distractionEpisodes, liveForecast, theme }),
    [samples, startTime, distractionEpisodes, liveForecast, theme]
  );

  // The empty state gets the same card treatment as the real chart (see
  // the wrapping <div> below) so History/Live don't show a bare, unstyled
  // line of text where a chart would otherwise be.
  return (
    <div className="card chart-card">
      {samples.length === 0 ? (
        <p className="chart-empty-message">No data yet - keep monitoring to build up the chart.</p>
      ) : (
        <div className="chart-container">
          <Line data={data} options={options} plugins={plugins} />
        </div>
      )}
    </div>
  );
}
