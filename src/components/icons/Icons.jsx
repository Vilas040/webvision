// A small set of hand-drawn line icons used on buttons throughout the
// app, matching the "thin contour-line" look of the logo (see
// ../Logo.jsx) - plain inline SVG rather than a package like
// lucide-react, to keep this project free of extra dependencies (the
// same reasoning behind using a system font instead of a Google Font
// earlier).
//
// Every icon shares the same shape: a 24x24 viewBox, a thin
// (strokeWidth 1.75) rounded stroke, and `stroke="currentColor"` instead
// of a fixed color - that's what lets an icon automatically match
// whatever text color the button/label around it already has, without
// needing its own color prop. `className` is passed through so callers
// can size/space an icon with CSS (see .btn svg in App.css).

const commonProps = {
  viewBox: "0 0 24 24",
  width: 20,
  height: 20,
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": "true",
};

export function HomeIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M3 10.5L12 3l9 7.5V20a1.5 1.5 0 0 1-1.5 1.5H4.5A1.5 1.5 0 0 1 3 20v-9.5z" />
      <path d="M9 21v-7a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v7" />
    </svg>
  );
}

export function CameraIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1-1.6A1 1 0 0 1 9.95 4h4.1a1 1 0 0 1 .85.4L16 6h1.5A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5z" />
      <circle cx="12" cy="12.5" r="3.3" />
    </svg>
  );
}

export function CameraOffIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1-1.6A1 1 0 0 1 9.95 4h4.1a1 1 0 0 1 .85.4L16 6h1.5A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5z" />
      <path d="M3 3l18 18" />
    </svg>
  );
}

export function TargetIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
    </svg>
  );
}

export function MoonIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M19.5 14.2A8 8 0 1 1 9.8 4.5a6.3 6.3 0 0 0 9.7 9.7z" />
    </svg>
  );
}

export function SunIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.5v2.2M12 19.3v2.2M4.2 12H2M22 12h-2.2M5.6 5.6l1.5 1.5M16.9 16.9l1.5 1.5M18.4 5.6l-1.5 1.5M7.1 16.9l-1.5 1.5" />
    </svg>
  );
}

export function BellIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M6 10a6 6 0 1 1 12 0c0 4 1.5 5.5 1.5 5.5h-15S6 14 6 10Z" />
      <path d="M10 18.5a2 2 0 0 0 4 0" />
    </svg>
  );
}

export function SpeakerIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M4 9.5h3.2L12 5.8v12.4L7.2 14.5H4z" />
      <path d="M15.8 8.7a5 5 0 0 1 0 6.6M18.3 6.2a8.6 8.6 0 0 1 0 11.6" />
    </svg>
  );
}

export function DownloadIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M12 3.5v11.2M7.6 10.4l4.4 4.4 4.4-4.4" />
      <path d="M4.5 17v1.8A1.7 1.7 0 0 0 6.2 20.5h11.6a1.7 1.7 0 0 0 1.7-1.7V17" />
    </svg>
  );
}

export function TrashIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M5 7h14M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7" />
      <path d="M6.5 7 7.3 19a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4L17.5 7" />
      <path d="M10.2 10.8v6M13.8 10.8v6" />
    </svg>
  );
}

export function GearIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      {/* A real toothed gear ring (lucide's "Settings" glyph), not thin
          radiating rays - those used to read as a sun/brightness icon
          right next to the light-mode bulb (ThemeToggle/LightbulbIcon). */}
      <path d="M12.2 2h-.4a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.5a2 2 0 0 1-1 1.74l-.15.1a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function ClockIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  );
}

export function ArrowLeftIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M19 12H5M10.5 5.5 4 12l6.5 6.5" />
    </svg>
  );
}

export function RefreshIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M4.5 12a7.5 7.5 0 0 1 12.6-5.5M19.5 12a7.5 7.5 0 0 1-12.6 5.5" />
      <path d="M17 3.8v3.2h-3.2M7 20.2V17h3.2" />
    </svg>
  );
}

export function LockIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
    </svg>
  );
}

// --- Icons added for the Live-view redesign ------------------------------

export function EyeIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function MouthIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M4 10c3 5 13 5 16 0" />
      <path d="M8 14.5c1.6 1.3 6.4 1.3 8 0" />
    </svg>
  );
}

export function HeadIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M7 11.5C7 7 9.5 4 12.5 4S18 7 18 11.5c0 1-.2 1.8-.6 2.6l.9 3.4a1 1 0 0 1-1 1.3h-2.1v1.2a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-1.7c-2.3-1-4.2-3.3-4.2-6.8Z" />
      <path d="M9.5 11h.01M14.5 11h.01" />
    </svg>
  );
}

export function AlertTriangleIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M12 4 2.5 20h19Z" />
      <path d="M12 10.3v4.2" />
      <path d="M12 17.3h.01" />
    </svg>
  );
}

export function StopIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <rect x="6" y="6" width="12" height="12" rx="2" />
    </svg>
  );
}

export function PlayIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M7 5.5v13l11-6.5Z" strokeLinejoin="round" />
    </svg>
  );
}

export function ChevronDownIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M5.5 8.5 12 15l6.5-6.5" />
    </svg>
  );
}

export function CheckIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M4.5 12.5 9.5 17.5 19.5 6.5" />
    </svg>
  );
}

// --- Icons added for the mobile redesign ---------------------------------

export function MenuIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

export function CloseIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M5 5l14 14M19 5 5 19" />
    </svg>
  );
}

// The theme toggle's icon (see ../ThemeToggle.jsx) - one icon, two looks,
// rather than two separate icons swapped in and out: the bulb glass/base/
// filament always render, and the short "rays" group around it is always
// in the markup too, just hidden (opacity: 0) by default - CSS fades/
// scales it in only under [data-theme="light"] (see .lightbulb-rays in
// theme-toggle.css), which is what gives the small on/opacity+transform
// animation when the theme actually changes.
export function LightbulbIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      {/* Glass + base + a simple filament line - reads as "bulb" on its
          own (dark mode: unlit). */}
      <path d="M12 3a6 6 0 0 0-3.5 10.9c.5.36.82.95.84 1.6h5.32c.02-.65.34-1.24.84-1.6A6 6 0 0 0 12 3Z" />
      <path d="M9.5 18h5M10.3 20.5h3.4" />
      <path d="M12 7.2v4" />
      {/* The rays - CSS-only visibility, see the comment above. */}
      <g className="lightbulb-rays">
        <path d="M12 1.2v1.6" />
        <path d="M4.8 3.6l1.3 1.3" />
        <path d="M19.2 3.6l-1.3 1.3" />
        <path d="M1.3 9h1.8" />
        <path d="M20.9 9h1.8" />
      </g>
    </svg>
  );
}

export function ChartIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M4 20V10M10 20V4M16 20v-7M4 20h16" />
    </svg>
  );
}

// --- Icons added for Driver mode -------------------------------------------

export function SteeringWheelIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="2.3" />
      <path d="M12 6.3v3.4M8 16.2l2.4-2.7M16 16.2l-2.4-2.7" />
    </svg>
  );
}

// Same "slash over the base shape" pattern as CameraOffIcon above, built
// from EyeIcon's own path - used for the Driver HUD's camera-preview/
// landmark-overlay hide toggle.
export function EyeOffIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
      <path d="M3 3l18 18" />
    </svg>
  );
}

// --- Icons added for local accounts --------------------------------------

export function UserIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <circle cx="12" cy="8.2" r="3.5" />
      <path d="M4.5 20c0-4.1 3.4-6.5 7.5-6.5s7.5 2.4 7.5 6.5" />
    </svg>
  );
}

export function SignOutIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M9.5 4.5H6.2A1.7 1.7 0 0 0 4.5 6.2v11.6a1.7 1.7 0 0 0 1.7 1.7h3.3" />
      <path d="M20 12H10M16.5 8.3 20 12l-3.5 3.7" />
    </svg>
  );
}

// --- Icons added for Driver mode's own optional, user-initiated
// Fullscreen button (see DriverMode.jsx) -----------------------------------

export function ExpandIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M9 4.5H5.5a1 1 0 0 0-1 1V9M15 4.5h3.5a1 1 0 0 1 1 1V9M9 19.5H5.5a1 1 0 0 1-1-1V15M15 19.5h3.5a1 1 0 0 0 1-1V15" />
    </svg>
  );
}

export function ShrinkIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M4.5 9.5H8a1 1 0 0 0 1-1V5M19.5 9.5H16a1 1 0 0 1-1-1V5M4.5 14.5H8a1 1 0 0 1 1 1V19M19.5 14.5H16a1 1 0 0 0-1 1V19" />
    </svg>
  );
}

export function ShieldIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  );
}

export function SearchIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.3-4.3" />
    </svg>
  );
}

export function ChevronRightIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M9 18l6-6-6-6" />
    </svg>
  );
}

export function CalendarIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <rect x="3" y="4" width="18" height="17" rx="2" />
      <path d="M16 2.5v3M8 2.5v3M3 9.5h18" />
    </svg>
  );
}

export function SparklesIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3z" />
    </svg>
  );
}

export function DashcamIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <path d="M9 3h6l1 3H8l1-3z" />
      <rect x="4" y="6" width="16" height="12" rx="2" />
      <circle cx="12" cy="12" r="3.5" />
      <circle cx="12" cy="12" r="1.5" />
    </svg>
  );
}

export function RouteTelemetryIcon({ className }) {
  return (
    <svg {...commonProps} className={className}>
      <rect x="5" y="2" width="14" height="20" rx="3" />
      <path d="M12 18h.01" />
      <path d="m8 10 2.5-2.5 3 3 2.5-2.5" />
    </svg>
  );
}

