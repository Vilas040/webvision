// Shared colors for the three fatigue states, keyed to the strings that
// getFatigueState() (in fatigueScore.js) returns. Kept in one place so
// App.jsx and the chart components (which both need to color things by
// state) always agree on what each state looks like.
export const STATE_COLORS = {
  Alert: "#2e7d32",
  "Mild fatigue": "#f9a825",
  "High fatigue": "#c62828",
};
