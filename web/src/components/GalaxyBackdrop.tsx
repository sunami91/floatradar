interface ShootingStar {
  x0: string;
  y0: string;
  x1: string;
  y1: string;
  angle: string;
  cycle: string;
  delay: string;
}

// Six streaks, each crossing the full viewport on its own diagonal, angle pre-computed to match
// its own start->end direction (so the streak's gradient points the way it's actually traveling).
// Long, staggered delays keep them rare — this is meant to read as occasional shooting stars, not
// a shower.
const SHOOTING_STARS: ShootingStar[] = [
  { x0: "-15vw", y0: "-10vh", x1: "115vw", y1: "65vh", angle: "18deg", cycle: "8s", delay: "0s" },
  { x0: "115vw", y0: "-5vh", x1: "-15vw", y1: "55vh", angle: "165deg", cycle: "11s", delay: "2.5s" },
  { x0: "-15vw", y0: "20vh", x1: "115vw", y1: "50vh", angle: "7deg", cycle: "9.5s", delay: "5s" },
  { x0: "115vw", y0: "85vh", x1: "-15vw", y1: "15vh", angle: "197deg", cycle: "13s", delay: "1.2s" },
  { x0: "35vw", y0: "-10vh", x1: "125vw", y1: "75vh", angle: "28deg", cycle: "10s", delay: "7.5s" },
  { x0: "110vw", y0: "45vh", x1: "-20vw", y1: "70vh", angle: "174deg", cycle: "12s", delay: "4s" },
];

/**
 * Fixed, full-viewport background rendered once behind the whole app. Layers: vignette, corner
 * aurora bleeds, three static star textures, genuine edge-to-edge shooting stars, faint
 * constellation linework, and fine grain — each a separate div/svg so they can be tuned
 * independently. Decorative only (aria-hidden, pointer-events none), so it never competes with
 * real content for interaction.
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

      {SHOOTING_STARS.map((s, i) => (
        <div
          key={i}
          className="bg-shooting-star"
          style={
            {
              "--ss-x0": s.x0,
              "--ss-y0": s.y0,
              "--ss-x1": s.x1,
              "--ss-y1": s.y1,
              "--ss-angle": s.angle,
              "--ss-cycle": s.cycle,
              "--ss-delay": s.delay,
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
