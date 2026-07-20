/**
 * Spatial layout shared by the WebGL backdrop and the SVG data layer.
 *
 * Sectors are independent star systems scattered through deep space. There is
 * deliberately NO galactic core: an earlier spiral-galaxy version put every
 * sector on an arm around one bright bulge, which read as eleven planets
 * orbiting a single sun — the exact opposite of the intended hierarchy
 * (sector = system, ticker = planet, news = moon).
 */

/** Radius of the region systems are scattered across, in world units. */
export const SPREAD_R = 3200;

/** Centre-to-centre spacing factor. Must exceed a system's outer orbit (~350) with margin. */
const SPACING = 980;

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/**
 * Position of the i-th system. Golden-angle placement gives even areal density
 * with no two systems colliding and no implied centre of rotation — it's a
 * scatter, not an orbit.
 */
export function systemPoint(i: number): { x: number; y: number } {
  const angle = i * GOLDEN_ANGLE;
  const dist = Math.sqrt(i) * SPACING;
  return { x: Math.cos(angle) * dist, y: Math.sin(angle) * dist };
}

/**
 * Camera parameters. The SVG data layer projects with the same numbers the
 * Three.js camera uses, so systems stay welded to the rendered starfield —
 * if these drift apart, labels float off their stars.
 *
 * Systems lie in the world XZ plane (y is orbital-plane thickness); a
 * page-space (x, y) pair maps to world (x, z).
 */
export const FOV_DEG = 50;
/** Camera elevation above the orbital plane. 90 would be straight down; this tilt gives orbits their perspective. */
export const ELEV_RAD = (61 * Math.PI) / 180;

export interface Projected {
  x: number;
  y: number;
  /** Pixels per world unit at this point's depth — scales bodies with perspective. */
  scale: number;
  /** View-space depth, for painter's-algorithm sorting. */
  depth: number;
}

/**
 * Builds a world -> screen projector matching the Three.js perspective camera.
 * Returns null for points behind (or level with) the camera.
 */
export function createProjector(view: { x: number; y: number; k: number }, size: { w: number; h: number }) {
  const tanHalf = Math.tan((FOV_DEG * Math.PI) / 360);
  const aspect = size.w / Math.max(1, size.h);

  // flyTo/pan store view.x = -worldX * k, so invert that to recover the target.
  const tx = -view.x / view.k;
  const tz = -view.y / view.k;
  // Distance chosen so one world unit spans exactly view.k pixels at the target
  // plane — keeps the zoom readout and LOD thresholds meaningful.
  const dist = size.h / 2 / (view.k * tanHalf);

  const sinE = Math.sin(ELEV_RAD);
  const cosE = Math.cos(ELEV_RAD);
  const camX = tx;
  const camY = dist * sinE;
  const camZ = tz + dist * cosE;

  // Basis: f = view direction, r = right, u = up-in-view-plane.
  const fy = -sinE;
  const fz = -cosE;
  const uy = cosE;
  const uz = -sinE;

  return (wx: number, wz: number): Projected | null => {
    const vx = wx - camX;
    const vy = -camY;
    const vz = wz - camZ;

    const depth = vy * fy + vz * fz;
    if (depth <= 1) return null;

    const xc = vx;
    const yc = vy * uy + vz * uz;

    const ndcX = xc / (depth * tanHalf * aspect);
    const ndcY = yc / (depth * tanHalf);

    return {
      x: size.w / 2 + ndcX * (size.w / 2),
      y: size.h / 2 - ndcY * (size.h / 2),
      scale: size.h / 2 / (depth * tanHalf),
      depth,
    };
  };
}
