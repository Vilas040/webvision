// Chart.js needs every piece it uses "registered" once before any chart is
// drawn (it doesn't auto-register everything, to keep bundle size down).
// This file does that registration as a side effect - just import it once
// (App.jsx does, at the top) before rendering any chart component.
import {
  Chart,
  CategoryScale,
  LinearScale,
  LineElement,
  PointElement,
  ArcElement,
  Tooltip,
  Legend,
  Filler,
} from "chart.js";

Chart.register(
  CategoryScale, // the x-axis (our sample timestamps, shown as labels)
  LinearScale, // the y-axis (score / PERCLOS, 0-100)
  LineElement, // draws the line chart's lines
  PointElement, // draws the line chart's points
  ArcElement, // draws the doughnut chart's slices
  Tooltip, // hover tooltips
  Legend, // dataset legend
  Filler // lets a line dataset fill underneath itself
);
