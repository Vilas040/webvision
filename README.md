# WebVision

> Real-time client-side fatigue, drowsiness, and distraction monitoring powered by computer vision and MediaPipe Face Mesh in the browser.

---

## Overview

WebVision is an assistive drowsiness detection web application engineered to operate entirely client-side. Using MediaPipe's Face Landmarker over WebAssembly and WebGL, WebVision analyzes facial landmarks in real time to assess eye closure duration (PERCLOS), eye aspect ratio (EAR), mouth aspect ratio (MAR), blink frequency, and head pose orientation (pitch & yaw).

---

## Key Features

- **Real-Time Fatigue & Distraction Detection:**
  - Continuous PERCLOS calculation over sliding windows.
  - Eye Aspect Ratio (EAR) tracking with custom baseline calibration.
  - Yawn detection via Mouth Aspect Ratio (MAR).
  - Distraction and head posture tracking (yaw & pitch).
  - Voice alarms with tiered sirens and automatic wake-up speech loop.

- **Driver Mode (Automotive HUD):**
  - High-contrast, low-glare dark automotive dashboard interface.
  - Large central fatigue ring gauge with live status readout.
  - Real-time status strip: driving duration, road attention state, fatigue trends, and alert counts.
  - Unobtrusive corner camera preview toggleable for driver privacy.
  - Voice alerts tailored for driving ("Eyes on the road", "High fatigue detected — pull over safely").
  - Two-stage exit confirmation flow (Keep driving / Back to dashboard / End session).

- **Seamless Mid-Session Transition:**
  - Switch between normal desktop/mobile monitoring and Driver Mode mid-session with zero camera remounts or detection restarts.
  - Baseline calibration and session duration carry over uninterrupted.

- **Mobile Screen & Rotation Optimization:**
  - Viewport-fit cover support with notch and home indicator safe-area insets (`env(safe-area-inset-*)`).
  - Bulletproof rapid rotation handling: synchronized across `resize`, `orientationchange`, and `screen.orientation.change` with staggered transition settling.
  - Auto-zoom prevention: inputs styled to `>= 16px` and dynamic viewport meta reset (`maximum-scale=1.0, user-scalable=no` during Driver Mode) to prevent or recover from mobile browser auto-zoom traps.
  - Responsive layouts across portrait phones (320px–430px), landscape phones (568px–932px), tablets, and desktop displays.

- **Eye Break Reminders:**
  - 20-20-20 rule compliance tracking with verified looking-away detection.

- **Comprehensive Session Analytics & Reports:**
  - Detailed session summaries with PDF report export.
  - Local history tracking and guest/authenticated account modes.

---

## Tech Stack

- **Framework:** React 19, Vite
- **Styling:** Vanilla CSS with custom properties and design tokens
- **Vision:** MediaPipe Face Landmarker (`@mediapipe/tasks-vision`)
- **Animation:** Motion (`motion/react`)
- **Testing:** Vitest, Playwright
- **Export:** jsPDF, html2canvas

---

## Getting Started

### Prerequisites

- Node.js 18+
- Modern browser with WebRTC (camera access) and WebGL support

### Installation

```bash
# Clone the repository
git clone https://github.com/Vilas040/webvision.git
cd webvision

# Install dependencies
npm install

# Start development server
npm run dev
```

### Running Tests

```bash
# Run unit tests and verification suites
npm test

# Run build verification
npm run build
```

---

## License

MIT
