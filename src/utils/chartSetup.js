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

// Chart.js can't read CSS custom properties (--font-sans) directly, so
// this is kept as a plain string - must be updated by hand if the app's
// font ever changes again. Matches --font-sans in index.css, so chart
// axis labels/legend/tooltips look the same as the rest of the page
// (the 8-bit Geist Pixel face site-wide) instead of falling back to the
// browser's default sans-serif.
Chart.defaults.font.family = '"Geist Pixel", "Geist Variable", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
// Chart.js's own built-in default is 12px, below this site's 14px
// floor for any readable text - every chart's axis ticks/legend/tooltip
// inherit this unless they set their own font.size.
Chart.defaults.font.size = 14;
