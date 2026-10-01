import { useEffect, useRef } from "react";
import { useMotionValue, useSpring } from "motion/react";
import { isTouchDevice } from "../utils/device.js";

// A "magnetic" hover effect for a button: while the pointer is near it,
// the button nudges a little toward the cursor, then springs back to
// place when the pointer leaves. Desktop/mouse only - it's disabled
// entirely on touch devices (there's no "hovering near" a finger) and
// when the browser itself says the primary input isn't a precise mouse
// ((hover: hover) and (pointer: fine)), which also covers things like
// some laptop touchscreens.
//
// Usage: const { ref, style } = useMagneticHover();
//        <motion.button ref={ref} style={style} className="btn btn-primary">
//
// `style` holds Motion "spring" values (not plain numbers) - Motion
// renders those as a CSS `transform: translate(...)` under the hood, so
// this only ever animates transform, never layout-affecting properties.
export function useMagneticHover(strength = 0.35) {
  const ref = useRef(null);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  // useSpring wraps a motion value so it eases toward its target instead
  // of snapping straight to it - that's what gives the "magnetic pull"
  // its soft, springy feel.
  const springX = useSpring(x, { stiffness: 300, damping: 20, mass: 0.5 });
  const springY = useSpring(y, { stiffness: 300, damping: 20, mass: 0.5 });

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    if (isTouchDevice()) return undefined;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return undefined;

    function handlePointerMove(event) {
      const rect = el.getBoundingClientRect();
      // How far the pointer is from the button's own center - this is
      // what gets nudged toward, not the raw cursor position, so the
      // button moves TOWARD the cursor rather than jumping to it.
      const offsetX = event.clientX - (rect.left + rect.width / 2);
      const offsetY = event.clientY - (rect.top + rect.height / 2);
      x.set(offsetX * strength);
      y.set(offsetY * strength);
    }
    function handlePointerLeave() {
      x.set(0);
      y.set(0);
    }

    el.addEventListener("pointermove", handlePointerMove);
    el.addEventListener("pointerleave", handlePointerLeave);
    return () => {
      el.removeEventListener("pointermove", handlePointerMove);
      el.removeEventListener("pointerleave", handlePointerLeave);
    };
  }, [strength, x, y]);

  return { ref, style: { x: springX, y: springY } };
}
