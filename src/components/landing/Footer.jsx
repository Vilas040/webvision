import { motion, useReducedMotion } from "motion/react";
import Logo from "../Logo.jsx";
import { SCROLL_REVEAL_VIEWPORT } from "../../utils/motionViewport.js";

// A minimal footer - a medium, animated logo mark, a thin gradient
// divider, and a two-line credit block (a muted project line, then the
// larger gradient-text byline). The whole block fades + rises into view
// on scroll, replaying every time it re-enters the viewport (see
// SCROLL_REVEAL_VIEWPORT), same as the other scroll-triggered reveals on
// this page.
export default function Footer() {
  const prefersReducedMotion = useReducedMotion();

  return (
    <footer className="landing-footer">
      <motion.div
        className="landing-container landing-footer-inner"
        initial={prefersReducedMotion ? false : { opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={SCROLL_REVEAL_VIEWPORT}
        transition={{ duration: prefersReducedMotion ? 0 : 0.5, ease: "easeOut" }}
      >
        <Logo size="footer" showWordmark={false} />
        <hr className="landing-footer-divider" />
        <p className="landing-footer-credit-line">
          An MCA project at Dayananda Sagar College of Engineering.
        </p>
        <p className="landing-footer-credit-name">Built by Vilas G V</p>
        {/* Required by the hero's 3D head model's CC BY 3.0 license (see
            public/models/LICENSE-LeePerrySmith.txt) - "always mention
            where you got them from". */}
        <p className="landing-footer-attribution">
          3D head model: "Infinite" by Lee Perry-Smith /{" "}
          <a href="http://www.ir-ltd.net/" target="_blank" rel="noreferrer">
            Infinite-Realities
          </a>
          , licensed{" "}
          <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">
            CC BY 3.0
          </a>
          .
        </p>
      </motion.div>
    </footer>
  );
}
