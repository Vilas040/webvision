import { useMemo } from "react";
import { Line } from "react-chartjs-2";
import { useResolvedTheme } from "../utils/theme.js";
import { buildBlinkDurationChartConfig } from "../utils/chartBlinkDurationConfig.js";

// See chartBlinkDurationConfig.js for the colors/shapes/field semantics -
// kept in its own file so this one only exports a component (required for
// Vite Fast Refresh) and so the PDF report's off-screen renderer can reuse
// the exact same config-building logic.
export default function BlinkDurationChart({ samples, startTime }) {
  const theme = useResolvedTheme();

  const { data, options } = useMemo(
    () => buildBlinkDurationChartConfig({ samples, startTime, theme }),
    [samples, startTime, theme]
  );

  return (
    <div className="card chart-card">
      {samples.length === 0 ? (
        <p className="chart-empty-message">No data yet - keep monitoring to build up the chart.</p>
      ) : (
        <div className="chart-container">
          <Line data={data} options={options} />
        </div>
      )}
    </div>
  );
}
