/**
 * Original GLSL for the star-system bodies. Standard real-time techniques —
 * value-noise fbm for the sun's granulation, a Fresnel term for atmospheric
 * rim light — written for this project rather than adapted from any source.
 */

/** Value noise + fbm. Shared prelude for the sun shaders. */
const NOISE = /* glsl */ `
  vec3 hash3(vec3 p) {
    p = vec3(dot(p, vec3(127.1, 311.7, 74.7)),
             dot(p, vec3(269.5, 183.3, 246.1)),
             dot(p, vec3(113.5, 271.9, 124.6)));
    return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
  }

  float noise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(dot(hash3(i + vec3(0,0,0)), f - vec3(0,0,0)),
              dot(hash3(i + vec3(1,0,0)), f - vec3(1,0,0)), u.x),
          mix(dot(hash3(i + vec3(0,1,0)), f - vec3(0,1,0)),
              dot(hash3(i + vec3(1,1,0)), f - vec3(1,1,0)), u.x), u.y),
      mix(mix(dot(hash3(i + vec3(0,0,1)), f - vec3(0,0,1)),
              dot(hash3(i + vec3(1,0,1)), f - vec3(1,0,1)), u.x),
          mix(dot(hash3(i + vec3(0,1,1)), f - vec3(0,1,1)),
              dot(hash3(i + vec3(1,1,1)), f - vec3(1,1,1)), u.x), u.y),
      u.z);
  }

  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p *= 2.02;
      a *= 0.5;
    }
    return v;
  }
`;

export const SUN_VERT = /* glsl */ `
  varying vec3 vLocal;
  varying vec3 vNormal;

  void main() {
    vLocal = position;
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * Sun surface: slowly churning granulation between a hot core colour and a
 * cooler edge colour, plus limb brightening so the disc doesn't read flat.
 */
export const SUN_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uCore;
  uniform vec3 uEdge;

  varying vec3 vLocal;
  varying vec3 vNormal;

  ${NOISE}

  void main() {
    vec3 p = normalize(vLocal);

    // Two noise fields drifting at different rates read as convecting plasma.
    float slow = fbm(p * 2.6 + vec3(0.0, uTime * 0.035, 0.0));
    float fast = fbm(p * 7.5 - vec3(uTime * 0.06, 0.0, uTime * 0.04));
    float g = slow * 0.65 + fast * 0.35;
    g = smoothstep(-0.35, 0.45, g);

    vec3 col = mix(uEdge, uCore, g);

    // Limb brightening — hotter, thinner plasma at the visible edge.
    float facing = abs(dot(normalize(vNormal), vec3(0.0, 0.0, 1.0)));
    float limb = pow(1.0 - facing, 2.2);
    col += uCore * limb * 0.85;

    // Just above 1.0 — enough for the bloom threshold to catch the star, but
    // pushing harder drives every sun to white through the tone mapper and the
    // colour temperature that encodes sector heat is lost.
    gl_FragColor = vec4(col * 1.12, 1.0);
  }
`;

export const PLANET_VERT = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormalW;
  varying vec3 vLocal;

  void main() {
    vLocal = position;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/**
 * Planet surface lit by its own system's sun, passed as a uniform rather than a
 * scene light: with eleven suns on screen a real light per system would blow
 * past the renderer's light limit, and each planet only ever needs its own.
 */
export const PLANET_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uLightPos;
  uniform float uAmbient;

  varying vec3 vWorld;
  varying vec3 vNormalW;
  varying vec3 vLocal;

  ${NOISE}

  void main() {
    vec3 N = normalize(vNormalW);
    vec3 L = normalize(uLightPos - vWorld);

    // Soft terminator — a hard N.L cut looks like flat shading.
    float lambert = smoothstep(-0.18, 0.55, dot(N, L));

    // Faint surface mottling so the sphere has texture at close range.
    float mottle = fbm(normalize(vLocal) * 4.5) * 0.16;

    vec3 col = uColor * (uAmbient + lambert * (1.0 - uAmbient)) * (1.0 + mottle);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export const ATMO_VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;

  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

/**
 * Fresnel rim, rendered on a slightly larger back-facing shell around a planet.
 * Gives the thin lit crescent of atmosphere that makes a sphere read as a world
 * rather than a circle.
 */
export const ATMO_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uPower;
  uniform float uStrength;

  varying vec3 vNormal;
  varying vec3 vView;

  void main() {
    float f = pow(1.0 - max(dot(normalize(vNormal), normalize(vView)), 0.0), uPower);
    gl_FragColor = vec4(uColor, f * uStrength);
  }
`;

/** Corona billboard around a sun — soft, additive, falls off to nothing. */
export const CORONA_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const CORONA_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uSeed;

  varying vec2 vUv;

  ${NOISE}

  void main() {
    vec2 c = vUv - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;

    // Ragged, slowly breathing edge rather than a perfect circle.
    float ang = atan(c.y, c.x);
    float flare = fbm(vec3(cos(ang) * 1.7, sin(ang) * 1.7, uTime * 0.09 + uSeed));
    float radius = 0.55 + flare * 0.22;

    float a = smoothstep(1.0, 0.0, d / max(0.15, radius));
    a = pow(a, 2.3);
    gl_FragColor = vec4(uColor * a, a);
  }
`;
