interface BlinkStar {
  x: string;
  y: string;
  size: number;
  cycle: string;
  delay: string;
}

// Hand-placed points across the viewport (percentage, not tied to the bg-stars-bright tile) that
// flash independently on their own randomized cycle/delay — reads as scattered, occasional
// scintillation ("like actual stars") rather than the whole starfield flashing in unison.
const BLINK_STARS: BlinkStar[] = [
  { x: "48%", y: "41%", size: 2.4, cycle: "6s", delay: "5.2s" },
  { x: "47%", y: "58%", size: 2.3, cycle: "8.4s", delay: "2.7s" },
  { x: "62%", y: "31%", size: 2, cycle: "6.2s", delay: "3.3s" },
  { x: "40%", y: "49%", size: 2.3, cycle: "6.8s", delay: "3.7s" },
  { x: "69%", y: "66%", size: 2.2, cycle: "9.4s", delay: "3.5s" },
  { x: "85%", y: "30%", size: 2, cycle: "8.7s", delay: "3.7s" },
  { x: "60%", y: "17%", size: 2.5, cycle: "8.2s", delay: "1.2s" },
  { x: "35%", y: "56%", size: 1.7, cycle: "8.5s", delay: "0s" },
  { x: "43%", y: "71%", size: 2.3, cycle: "7.7s", delay: "0.3s" },
  { x: "33%", y: "24%", size: 2, cycle: "6.5s", delay: "5.3s" },
  { x: "78%", y: "72%", size: 2, cycle: "6.1s", delay: "0.1s" },
  { x: "12%", y: "40%", size: 1.9, cycle: "7.7s", delay: "1.5s" },
  { x: "24%", y: "10%", size: 2.2, cycle: "9.5s", delay: "1s" },
  { x: "35%", y: "76%", size: 2, cycle: "7.8s", delay: "0.6s" },
  { x: "81%", y: "16%", size: 2.1, cycle: "8.5s", delay: "2.7s" },
  { x: "90%", y: "90%", size: 2.3, cycle: "6.6s", delay: "0.8s" },
  { x: "52%", y: "30%", size: 2, cycle: "8.2s", delay: "0.8s" },
  { x: "24%", y: "72%", size: 2.3, cycle: "8.7s", delay: "4.5s" },
  { x: "64%", y: "78%", size: 2.3, cycle: "9.2s", delay: "3s" },
  { x: "8%", y: "66%", size: 1.9, cycle: "8.8s", delay: "0.2s" },
];

/**
 * Fixed, full-viewport background rendered once behind the whole app. Layers: vignette, corner
 * aurora bleeds, three static star textures plus a handful of individually-blinking stars sat on
 * top of them, faint constellation linework, and fine grain — each a separate div/svg so they
 * can be tuned independently. Decorative only (aria-hidden, pointer-events none), so it never
 * competes with real content for interaction.
 */
export function GalaxyBackdrop() {
  return (
    <div
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 0,
        overflow: "hidden",
        pointerEvents: "none",
        background: "#05050a",
      }}
    >
      <div className="bg-vignette" />
      <div className="bg-aurora" />
      <div className="bg-stars bg-stars-dense" />
      <div className="bg-stars bg-stars-mid" />
      <div className="bg-stars bg-stars-bright" />

      {/* A handful of the static stars above occasionally flare brighter then fade back — no
          group movement, just scattered, independently-timed scintillation. */}
      {BLINK_STARS.map((s, i) => (
        <div
          key={i}
          className="bg-star-blink"
          style={
            {
              left: s.x,
              top: s.y,
              width: s.size,
              height: s.size,
              "--blink-cycle": s.cycle,
              "--blink-delay": s.delay,
            } as React.CSSProperties
          }
        />
      ))}

      {/* constellation linework — thin lines + orbital arcs, tiled, very low opacity */}
      <svg width="100%" height="100%" style={{ position: "absolute", inset: 0 }}>
        <defs>
          <pattern id="galaxy-linework" width="420" height="420" patternUnits="userSpaceOnUse">
            <line x1="40" y1="70" x2="210" y2="150" stroke="#ffffff" strokeOpacity="0.04" strokeWidth="1" />
            <line x1="210" y1="150" x2="360" y2="95" stroke="#ffffff" strokeOpacity="0.04" strokeWidth="1" />
            <line x1="60" y1="320" x2="230" y2="380" stroke="#ffffff" strokeOpacity="0.035" strokeWidth="1" />
            <circle cx="210" cy="150" r="65" fill="none" stroke="#ffffff" strokeOpacity="0.035" strokeWidth="1" />
            <circle cx="120" cy="330" r="45" fill="none" stroke="#ffffff" strokeOpacity="0.03" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#galaxy-linework)" />
      </svg>

      {/* fine grain — turbulence noise, subtle */}
      <svg width="100%" height="100%" style={{ position: "absolute", inset: 0, opacity: 0.05, mixBlendMode: "overlay" }}>
        <defs>
          <filter id="galaxy-grain">
            <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch" result="noise" />
            <feColorMatrix in="noise" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.6 0" />
          </filter>
        </defs>
        <rect width="100%" height="100%" filter="url(#galaxy-grain)" />
      </svg>
    </div>
  );
}
