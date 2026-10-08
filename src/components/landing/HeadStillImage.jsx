import { useEffect, useState } from "react";
import headIdleDark from "../../assets/head-idle-dark.webp";
import headIdleLight from "../../assets/head-idle-light.webp";

// Reads the SAME explicit-theme-or-OS-preference rule FaceMeshHero/
// headScene.js use, kept live via a MutationObserver on <html data-theme>
// (ThemeToggle.jsx's own toggle target) plus the OS media query, so a
// theme switch while this is visible swaps the image immediately.
function useIsLightTheme() {
  const [isLight, setIsLight] = useState(() => {
    const explicit = document.documentElement.dataset.theme;
    return explicit ? explicit === "light" : !window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  useEffect(() => {
    function recompute() {
      const explicit = document.documentElement.dataset.theme;
      setIsLight(explicit ? explicit === "light" : !window.matchMedia("(prefers-color-scheme: dark)").matches);
    }
    const observer = new MutationObserver(recompute);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", recompute);
    return () => {
      observer.disconnect();
      media.removeEventListener("change", recompute);
    };
  }, []);

  return isLight;
}

// A static, pre-rendered 3/4-view head image - used wherever three.js
// shouldn't run at all: the app's camera idle panel (CameraStage.jsx), and
// FaceMeshHero's own reduced-motion/no-WebGL fallback. Both images are
// generated from the exact same three.js scene as the live hero (see
// scripts/generate-head-stills.mjs) and committed under src/assets/, so
// this component is plain markup - zero three.js, zero extra JS weight.
export default function HeadStillImage({ className }) {
  const isLight = useIsLightTheme();
  return (
    <img
      src={isLight ? headIdleLight : headIdleDark}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={`head-still-image${className ? ` ${className}` : ""}`}
    />
  );
}
