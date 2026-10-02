import { useEffect, useState } from "react";

// Where the user's explicit light/dark choice is saved, so it's
// remembered on their next visit. Also read by the tiny bootstrap script
// in index.html, before React even starts - keep this string in sync with
// the one there if it's ever renamed.
const THEME_STORAGE_KEY = "webvision.theme";

// Reads the user's saved choice, or null if they've never toggled it (in
// which case the app falls back to their OS/browser preference - see
// getPreferredTheme() below).
export function getStoredTheme() {
  const raw = localStorage.getItem(THEME_STORAGE_KEY);
  return raw === "light" || raw === "dark" ? raw : null;
}

// What to use before the visitor has ever made an explicit in-app choice -
// their own system preference, falling back to dark only if matchMedia
// itself isn't available at all. Must be kept in sync BY HAND with the
// equivalent check in index.html's inline bootstrap script, which can't
// import this module (it deliberately runs before any JS module loads, to
// avoid a flash of the wrong theme on first paint) - same constraint
// that file's own comment already documents for the storage key.
export function getPreferredTheme() {
  if (typeof window === "undefined" || !window.matchMedia) return "dark";
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

// The theme to actually start the app in: the visitor's own saved choice
// if they've ever toggled it, otherwise their system preference.
export function getInitialTheme() {
  return getStoredTheme() ?? getPreferredTheme();
}

// Matches each theme's --bg (index.css) - kept here (not read from CSS) for
// the same reason as everything else in this file that duplicates a CSS
// value: this updates a <meta> tag attribute, not an element's style, so
// there's no CSS to inherit from.
const THEME_COLOR_META = { dark: "#0a0a0f", light: "#fafafa" };

// Saves the user's choice and applies it to the page. Setting the
// data-theme attribute is what actually changes the colors - see the
// :root[data-theme="dark"]/[data-theme="light"] blocks in index.css.
// Also updates the <meta name="theme-color"> tag, which is what tints the
// browser's own UI chrome (e.g. a phone's status bar) to match. Dispatching
// a window event lets OTHER components (the charts, which draw on a
// <canvas> and can't read CSS variables directly) know the theme just
// changed, without needing the theme passed down as a prop through every
// layer in between - see useResolvedTheme() below.
export function applyTheme(theme) {
  localStorage.setItem(THEME_STORAGE_KEY, theme);
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", THEME_COLOR_META[theme]);
  window.dispatchEvent(new CustomEvent("webvision:themechange", { detail: theme }));
}

// A small hook so any component can know (and re-render on) the current
// theme, without it being passed down as a prop. Used by the chart
// components, which are nested a few layers deep (History tab -> session
// detail -> chart) and only need the theme for picking canvas colors - and
// by ThemeToggle.jsx, which is otherwise fully self-contained.
export function useResolvedTheme() {
  const [theme, setTheme] = useState(getInitialTheme);
  useEffect(() => {
    function handleThemeChange(event) {
      setTheme(event.detail);
    }
    window.addEventListener("webvision:themechange", handleThemeChange);
    return () => window.removeEventListener("webvision:themechange", handleThemeChange);
  }, []);
  return theme;
}

// Colors for the three fatigue states, keyed to the strings that
// getFatigueState() (in fatigueScore.js) returns. Kept in one place so
// App.jsx and the chart components (which both need to color things by
// state) always agree on what each state looks like.
//
// There are two full sets - light and dark - because a color that reads
// clearly as text on a white background often does NOT clear WCAG AA's
// 4.5:1 contrast minimum on a dark background (and vice versa). These
// must be kept in sync BY HAND with the matching --color-alert/mild/high
// custom properties in src/index.css: a <canvas> (which is what Chart.js
// draws on, in FatigueLineChart.jsx/StateTimeChart.jsx) can only accept a
// literal color string, not a CSS var(--x) reference, so the same colors
// have to be written out again here in JS.
export const STATE_COLORS_LIGHT = {
  Alert: "#15803d",
  "Mild fatigue": "#b45309",
  "High fatigue": "#b91c1c",
};
export const STATE_COLORS_DARK = {
  Alert: "#4ade80",
  "Mild fatigue": "#fbbf24",
  "High fatigue": "#f87171",
};

// Picks the right set of state colors for whichever theme is active.
export function getStateColors(theme) {
  return theme === "dark" ? STATE_COLORS_DARK : STATE_COLORS_LIGHT;
}
