import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ELEV_RAD, FOV_DEG, SPREAD_R } from "../galaxyGeometry.js";
import {
  ATMO_FRAG,
  ATMO_VERT,
  CORONA_FRAG,
  CORONA_VERT,
  PLANET_FRAG,
  PLANET_VERT,
  SUN_FRAG,
  SUN_VERT,
} from "./shaders.js";

/**
 * The whole map as real 3D geometry: shader suns with coronae, planets lit by
 * their own sun with an atmospheric rim, and emissive moons — all through an
 * UnrealBloom pass.
 *
 * Bodies used to be flat SVG circles, which can't produce a lit sphere at any
 * amount of effort. Moving them into the scene means picking is a raycast and
 * labels are CSS2D objects the renderer positions, rather than React state
 * recomputed per frame.
 */

const FIELD_R = SPREAD_R * 2.6;
const STAR_COUNT = 120_000;
const MAX_MOONS_DRAWN = 6;
/** Floor on a sun's on-screen radius, so distant systems still read as stars. */
const MIN_SUN_PX = 9;

export interface SceneMoon {
  orbitR: number;
  period: number;
  phase: number;
  r: number;
}

export interface ScenePlanet {
  sym: string;
  orbitR: number;
  r: number;
  period: number;
  phase: number;
  color: string;
  excluded: boolean;
  halted: boolean;
  moons: SceneMoon[];
}

export interface SceneSystem {
  sector: string;
  x: number;
  y: number;
  starR: number;
  peakHeat: number;
  hotCount: number;
  blazingCount: number;
  /** Drives nothing directly — starR already encodes it — but kept for tooltips/debug. */
  tickerCount: number;
  planets: ScenePlanet[];
}

export type SunState = "supernova" | "flaring" | "warm" | "quiet";

/**
 * A sector's visual state, on the app's own momentum terms rather than an
 * invented second definition of "busy".
 *
 * Bucketed thresholds alone left every sun identical blue whenever no ticker
 * had crossed HOT — which is most of the time — so the quiet band additionally
 * grades continuously by peak heat. A quiet sector still ranks against its
 * neighbours; it just never masquerades as an alert.
 */
export function sunState(sys: { hotCount: number; blazingCount: number; peakHeat: number }): SunState {
  if (sys.blazingCount > 0) return "supernova";
  if (sys.hotCount > 0) return "flaring";
  if (sys.peakHeat >= 35) return "warm";
  return "quiet";
}

/**
 * Sun colours. Within "quiet", heat drives a continuous cold-blue -> cyan ramp
 * so ranking is visible without implying urgency; flaring and supernova get
 * unmistakably different hues.
 */
function sunColors(
  state: SunState,
  peakHeat: number
): { core: THREE.Color; edge: THREE.Color; corona: THREE.Color } {
  // Cores stay tinted rather than white — a white core plus bloom erases the
  // temperature difference entirely.
  switch (state) {
    case "supernova":
      return { core: new THREE.Color("#fff0ff"), edge: new THREE.Color("#c23bff"), corona: new THREE.Color("#e46bff") };
    case "flaring":
      return { core: new THREE.Color("#ffd9a0"), edge: new THREE.Color("#f4451f"), corona: new THREE.Color("#ff6a2c") };
    case "warm":
      return { core: new THREE.Color("#ffe9bc"), edge: new THREE.Color("#f79a2e"), corona: new THREE.Color("#ffb457") };
    default: {
      // 0 -> deep indigo, 35 -> cyan. Cheap linear mix in RGB is fine over this
      // short, low-chroma range.
      const t = Math.min(1, Math.max(0, peakHeat / 35));
      const core = new THREE.Color("#9fb6e8").lerp(new THREE.Color("#d8f4ff"), t);
      const edge = new THREE.Color("#2a4c96").lerp(new THREE.Color("#22a8c8"), t);
      const corona = new THREE.Color("#4470c8").lerp(new THREE.Color("#3fc6e8"), t);
      return { core, edge, corona };
    }
  }
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rnd: () => number): number {
  const u = Math.max(1e-9, rnd());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}

const FIELD_VERT = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  varying vec3 vColor;
  uniform float uPixelRatio;
  void main() {
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPixelRatio * (300.0 / max(1.0, -mv.z));
  }
`;

const FIELD_FRAG = /* glsl */ `
  varying vec3 vColor;
  void main() {
    vec2 c = gl_PointCoord - vec2(0.5);
    float d = length(c);
    if (d > 0.5) discard;
    float a = pow(smoothstep(0.5, 0.0, d), 1.7);
    gl_FragColor = vec4(vColor * a, a);
  }
`;

function buildStarfield(): THREE.Points {
  const positions = new Float32Array(STAR_COUNT * 3);
  const colors = new Float32Array(STAR_COUNT * 3);
  const sizes = new Float32Array(STAR_COUNT);
  const rnd = mulberry32(20260720);
  const c = new THREE.Color();

  for (let i = 0; i < STAR_COUNT; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * FIELD_R;
    positions[i * 3] = Math.cos(a) * r;
    positions[i * 3 + 1] = gauss(rnd) * SPREAD_R * 0.5;
    positions[i * 3 + 2] = Math.sin(a) * r;

    const roll = rnd();
    if (roll < 0.1) c.setRGB(1.0, 0.78, 0.52);
    else if (roll < 0.34) c.setRGB(0.62, 0.75, 1.0);
    else c.setRGB(0.9, 0.93, 1.0);

    const lum = rnd() < 0.014 ? 1.0 : 0.16 + Math.pow(rnd(), 2.1) * 0.5;
    colors[i * 3] = c.r * lum;
    colors[i * 3 + 1] = c.g * lum;
    colors[i * 3 + 2] = c.b * lum;
    sizes[i] = rnd() < 0.02 ? 2.0 + rnd() * 2.0 : 0.6 + rnd() * 1.1;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geom.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geom.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));

  return new THREE.Points(
    geom,
    new THREE.ShaderMaterial({
      vertexShader: FIELD_VERT,
      fragmentShader: FIELD_FRAG,
      uniforms: { uPixelRatio: { value: Math.min(2, window.devicePixelRatio || 1) } },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    })
  );
}

function buildNebulae(): THREE.Group {
  const group = new THREE.Group();
  const rnd = mulberry32(90210);
  const palettes = [
    [90, 70, 200],
    [40, 90, 190],
    [150, 60, 170],
    [40, 120, 160],
  ];

  for (let i = 0; i < 12; i++) {
    const [r, g, b] = palettes[i % palettes.length];
    const cv = document.createElement("canvas");
    cv.width = cv.height = 256;
    const ctx = cv.getContext("2d")!;
    const grad = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, `rgba(${r},${g},${b},0.24)`);
    grad.addColorStop(0.45, `rgba(${r},${g},${b},0.07)`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false })
    );
    const a = rnd() * Math.PI * 2;
    const dist = (0.25 + rnd() * 0.85) * FIELD_R;
    sprite.position.set(Math.cos(a) * dist, gauss(rnd) * SPREAD_R * 0.35, Math.sin(a) * dist);
    const scale = SPREAD_R * (0.7 + rnd() * 1.3);
    sprite.scale.set(scale, scale, 1);
    group.add(sprite);
  }
  return group;
}

function labelEl(text: string, cls: string): HTMLDivElement {
  const el = document.createElement("div");
  el.className = cls;
  el.textContent = text;
  return el;
}

interface BodyRefs {
  suns: {
    mesh: THREE.Mesh;
    mat: THREE.ShaderMaterial;
    corona: THREE.Mesh;
    label: CSS2DObject;
    baseR: number;
    state: SunState;
    shockwaves: THREE.Mesh[];
  }[];
  coronas: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial }[];
  planets: {
    pivot: THREE.Object3D;
    mesh: THREE.Mesh;
    orbitR: number;
    period: number;
    phase: number;
    sym: string;
    label: CSS2DObject;
    /** Toggled instead of the pivot — see the visibility note in the loop. */
    bodies: THREE.Object3D[];
    ring: THREE.Object3D;
    moons: { pivot: THREE.Object3D; mesh: THREE.Object3D; orbitR: number; period: number; phase: number }[];
  }[];
  systemGroups: { group: THREE.Object3D; label: CSS2DObject; sector: string; extent: number }[];
  pickable: THREE.Mesh[];
}

export function GalaxyScene({
  systems,
  view,
  size,
  selectedSym,
  showPlanets,
  showMoons,
  onPickPlanet,
  onPickSystem,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onWheelZoom,
}: {
  systems: SceneSystem[];
  view: { x: number; y: number; k: number };
  size: { w: number; h: number };
  selectedSym: string | null;
  showPlanets: boolean;
  showMoons: boolean;
  onPickPlanet: (sym: string) => void;
  onPickSystem: (sector: string) => void;
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: () => void;
  onWheelZoom: (clientX: number, clientY: number, factor: number) => void;
}) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const coreRef = useRef<{
    renderer: THREE.WebGLRenderer;
    labelRenderer: CSS2DRenderer;
    composer: EffectComposer;
    camera: THREE.PerspectiveCamera;
    scene: THREE.Scene;
    bloom: UnrealBloomPass;
    bodies: THREE.Group | null;
    refs: BodyRefs | null;
    selectionRing: THREE.Mesh;
  } | null>(null);

  // Live values the animation loop reads without being re-created each render.
  const liveRef = useRef({ view, size, showPlanets, showMoons, selectedSym });
  liveRef.current = { view, size, showPlanets, showMoons, selectedSym };

  const dragMoved = useRef(false);

  const systemsKey = useMemo(
    () => systems.map((s) => `${s.sector}:${s.planets.map((p) => p.sym).join(",")}`).join("|"),
    [systems]
  );
  const systemsRef = useRef(systems);
  systemsRef.current = systems;

  // ---- one-time renderer/scene setup -------------------------------------
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: false });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    // Transparent so the app's own backdrop — including its shooting stars —
    // shows through the map panel.
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.86;
    Object.assign(renderer.domElement.style, { width: "100%", height: "100%", display: "block" });
    mount.appendChild(renderer.domElement);

    const labelRenderer = new CSS2DRenderer();
    Object.assign(labelRenderer.domElement.style, {
      position: "absolute",
      inset: "0",
      pointerEvents: "none",
    });
    mount.appendChild(labelRenderer.domElement);

    const scene = new THREE.Scene();
    scene.add(buildNebulae());
    scene.add(buildStarfield());

    const camera = new THREE.PerspectiveCamera(FOV_DEG, 1, 1, 400_000);

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.58, 0.58, 0.3);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    const selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(1.35, 1.6, 48),
      new THREE.MeshBasicMaterial({ color: 0x3987e5, side: THREE.DoubleSide, transparent: true, opacity: 0.95 })
    );
    selectionRing.visible = false;
    scene.add(selectionRing);

    coreRef.current = {
      renderer,
      labelRenderer,
      composer,
      camera,
      scene,
      bloom,
      bodies: null,
      refs: null,
      selectionRing,
    };

    return () => {
      composer.dispose();
      renderer.dispose();
      // Same reason as the rebuild path: CSS2D nodes outlive their objects.
      scene.traverse((o) => {
        if (o instanceof CSS2DObject) o.element.remove();
      });
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement);
      if (labelRenderer.domElement.parentNode === mount) mount.removeChild(labelRenderer.domElement);
      coreRef.current = null;
    };
  }, []);

  // ---- (re)build bodies when the set of systems/tickers changes -----------
  useEffect(() => {
    const core = coreRef.current;
    if (!core) return;

    if (core.bodies) {
      core.scene.remove(core.bodies);
      core.bodies.traverse((o) => {
        // Removing a CSS2DObject from the scene does NOT remove its DOM node,
        // so every rebuild would otherwise leave a full set of orphaned labels
        // stranded on screen.
        if (o instanceof CSS2DObject) o.element.remove();

        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | undefined;
        mat?.dispose();
      });
    }

    const group = new THREE.Group();
    const refs: BodyRefs = { suns: [], coronas: [], planets: [], systemGroups: [], pickable: [] };

    const sphere = new THREE.SphereGeometry(1, 32, 24);
    const planetSphere = new THREE.SphereGeometry(1, 24, 18);
    const moonSphere = new THREE.SphereGeometry(1, 12, 10);
    const coronaPlane = new THREE.PlaneGeometry(1, 1);

    for (const sys of systemsRef.current) {
      const sysGroup = new THREE.Group();
      sysGroup.position.set(sys.x, 0, sys.y);
      const state = sunState(sys);
      const cols = sunColors(state, sys.peakHeat);

      // --- sun -----------------------------------------------------------
      const sunMat = new THREE.ShaderMaterial({
        vertexShader: SUN_VERT,
        fragmentShader: SUN_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uCore: { value: cols.core },
          uEdge: { value: cols.edge },
        },
      });
      const sun = new THREE.Mesh(sphere, sunMat);
      sun.scale.setScalar(sys.starR);
      sun.userData.sector = sys.sector;
      sysGroup.add(sun);
      refs.pickable.push(sun);

      const coronaMat = new THREE.ShaderMaterial({
        vertexShader: CORONA_VERT,
        fragmentShader: CORONA_FRAG,
        uniforms: {
          uColor: { value: cols.corona },
          uTime: { value: 0 },
          uSeed: { value: Math.abs(sys.x % 13) },
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      });
      const corona = new THREE.Mesh(coronaPlane, coronaMat);
      corona.scale.setScalar(sys.starR * 7.5);
      sysGroup.add(corona);
      refs.coronas.push({ mesh: corona, mat: coronaMat });

      // Sector name only — the ticker count is encoded in the sun's size. The
      // state class tints the label's glow to match its star.
      const sysLabel = new CSS2DObject(labelEl(sys.sector, `fr-sys-label fr-sys-${state}`));
      sysLabel.position.set(0, sys.starR * 1.9, 0);
      sysGroup.add(sysLabel);

      // Supernova: expanding shockwave rings. Motion in the periphery is what
      // actually catches the eye across a full map — colour alone doesn't, and
      // a sector with a BLAZING ticker is the one thing you need to look at now.
      const shockwaves: THREE.Mesh[] = [];
      if (state === "supernova") {
        for (let w = 0; w < 3; w++) {
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(0.92, 1, 64),
            new THREE.MeshBasicMaterial({
              color: cols.corona,
              side: THREE.DoubleSide,
              transparent: true,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
              depthTest: false,
            })
          );
          ring.userData.offset = w / 3;
          sysGroup.add(ring);
          shockwaves.push(ring);
        }
      }

      refs.suns.push({
        mesh: sun,
        mat: sunMat,
        corona,
        label: sysLabel,
        baseR: sys.starR,
        state,
        shockwaves,
      });

      let extent = sys.starR * 3;

      // --- planets --------------------------------------------------------
      for (const p of sys.planets) {
        extent = Math.max(extent, p.orbitR);

        const pivot = new THREE.Object3D();
        sysGroup.add(pivot);

        const mat = new THREE.ShaderMaterial({
          vertexShader: PLANET_VERT,
          fragmentShader: PLANET_FRAG,
          uniforms: {
            uColor: { value: new THREE.Color(p.color) },
            uLightPos: { value: new THREE.Vector3(sys.x, 0, sys.y) },
            uAmbient: { value: p.excluded ? 0.26 : 0.16 },
          },
        });
        const mesh = new THREE.Mesh(planetSphere, mat);
        mesh.scale.setScalar(p.r);
        mesh.userData.sym = p.sym;
        pivot.add(mesh);
        refs.pickable.push(mesh);

        // Atmospheric rim on a slightly larger back-facing shell.
        const atmo = new THREE.Mesh(
          planetSphere,
          new THREE.ShaderMaterial({
            vertexShader: ATMO_VERT,
            fragmentShader: ATMO_FRAG,
            uniforms: {
              uColor: { value: new THREE.Color(p.color) },
              uPower: { value: 2.6 },
              uStrength: { value: p.excluded ? 0.5 : 0.95 },
            },
            transparent: true,
            blending: THREE.AdditiveBlending,
            side: THREE.BackSide,
            depthWrite: false,
          })
        );
        atmo.scale.setScalar(p.r * 1.35);
        pivot.add(atmo);

        // Orbit ring, drawn in the orbital plane.
        const pts: THREE.Vector3[] = [];
        for (let a = 0; a <= 96; a++) {
          const t = (a / 96) * Math.PI * 2;
          pts.push(new THREE.Vector3(Math.cos(t) * p.orbitR, 0, Math.sin(t) * p.orbitR));
        }
        const ring = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: 0x2a3446, transparent: true, opacity: 0.55 })
        );
        sysGroup.add(ring);
        pivot.userData.ring = ring;

        const label = new CSS2DObject(labelEl(p.sym, p.excluded ? "fr-tick-label fr-dim" : "fr-tick-label"));
        label.position.set(0, p.r * 2.1, 0);
        pivot.add(label);

        const moons: { pivot: THREE.Object3D; mesh: THREE.Object3D; orbitR: number; period: number; phase: number }[] = [];
        for (const m of p.moons.slice(0, MAX_MOONS_DRAWN)) {
          const mPivot = new THREE.Object3D();
          pivot.add(mPivot);
          const moonMesh = new THREE.Mesh(
            moonSphere,
            // Emissive: a moon is a small ball of light, and pushing the colour
            // past 1.0 is what makes bloom pick it up.
            new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9dffc2).multiplyScalar(1.7) })
          );
          moonMesh.scale.setScalar(m.r);
          moonMesh.position.set(m.orbitR, 0, 0);
          mPivot.add(moonMesh);
          moons.push({ pivot: mPivot, mesh: moonMesh, orbitR: m.orbitR, period: m.period, phase: m.phase });
        }

        refs.planets.push({
          pivot,
          mesh,
          orbitR: p.orbitR,
          period: p.period,
          phase: p.phase,
          sym: p.sym,
          label,
          bodies: [mesh, atmo],
          ring,
          moons,
        });
      }

      refs.systemGroups.push({ group: sysGroup, label: sysLabel, sector: sys.sector, extent });
      group.add(sysGroup);
    }

    core.scene.add(group);
    core.bodies = group;
    core.refs = refs;
  }, [systemsKey]);

  // ---- animation + camera loop -------------------------------------------
  useEffect(() => {
    let raf = 0;
    const clock = new THREE.Clock();

    const tick = () => {
      const core = coreRef.current;
      if (core) {
        const t = clock.getElapsedTime();
        const { view: v, size: sz, showPlanets: sp, showMoons: sm, selectedSym: sel } = liveRef.current;

        if (sz.w && sz.h) {
          const tanHalf = Math.tan((FOV_DEG * Math.PI) / 360);
          const tx = -v.x / v.k;
          const tz = -v.y / v.k;
          const dist = sz.h / 2 / (v.k * tanHalf);

          core.camera.aspect = sz.w / sz.h;
          core.camera.position.set(tx, dist * Math.sin(ELEV_RAD), tz + dist * Math.cos(ELEV_RAD));
          core.camera.lookAt(tx, 0, tz);
          core.camera.updateProjectionMatrix();

          const refs = core.refs;
          if (refs) {
            // Suns are real geometry, so at galaxy zoom they'd shrink to specks.
            // Rather than clamping each to a floor — which would flatten every
            // sun to the same apparent size and destroy the ticker-count
            // encoding — apply ONE boost sized so the smallest sun clears the
            // floor. Relative sizes are preserved at every zoom level.
            let minBase = Infinity;
            for (const s of refs.suns) minBase = Math.min(minBase, s.baseR);
            const boost = minBase === Infinity ? 1 : Math.max(1, MIN_SUN_PX / (v.k * minBase));

            for (const s of refs.suns) {
              s.mat.uniforms.uTime.value = t;
              const r = s.baseR * boost;
              s.mesh.scale.setScalar(r);
              // Active sectors carry a wider corona, so urgency reads from the
              // silhouette before you resolve any colour.
              const coronaMul = s.state === "supernova" ? 12 : s.state === "flaring" ? 9.5 : 7.5;
              s.corona.scale.setScalar(r * coronaMul);
              // Track the boosted radius, or the label ends up sitting on top of
              // the sun it names once the boost kicks in.
              s.label.position.y = r * 1.85;

              // Shockwaves ride out from the star and fade, staggered so there's
              // always one mid-flight.
              for (const ring of s.shockwaves) {
                const off = ring.userData.offset as number;
                const p = ((t / 2.6) + off) % 1;
                ring.scale.setScalar(r * (1.3 + p * 9));
                ring.quaternion.copy(core.camera.quaternion);
                (ring.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - p) * (1 - p);
              }
            }
            for (const c of refs.coronas) {
              c.mat.uniforms.uTime.value = t;
              // Billboard the corona so it always faces the camera.
              c.mesh.quaternion.copy(core.camera.quaternion);
            }

            // Orbital motion: angle advances with time, offset by phase.
            //
            // Pivots stay visible and their MESHES are toggled instead.
            // CSS2DRenderer.render returns early at an invisible object, so
            // hiding a pivot stops the walk before it reaches that planet's
            // label — leaving the label's DOM element frozen wherever it was
            // last drawn. Labels are therefore driven directly, below.
            const labelsOn = sp && v.k >= 1.6;
            for (const p of refs.planets) {
              const ang = (t / p.period + p.phase) * Math.PI * 2;
              p.pivot.position.set(Math.cos(ang) * p.orbitR, 0, Math.sin(ang) * p.orbitR);
              for (const b of p.bodies) b.visible = sp;
              p.ring.visible = sp;
              // Must be object.visible, not element.style: CSS2DRenderer rewrites
              // display from object.visible on every frame and would clobber a
              // manual style. This only works because the pivot stays visible so
              // the renderer's walk actually reaches this label.
              p.label.visible = labelsOn;

              for (const mn of p.moons) {
                const ma = (t / mn.period + mn.phase) * Math.PI * 2;
                mn.pivot.position.set(Math.cos(ma) * mn.orbitR, 0, Math.sin(ma) * mn.orbitR);
                mn.mesh.visible = sm;
              }

              if (sel && p.sym === sel) {
                const wp = new THREE.Vector3();
                p.mesh.getWorldPosition(wp);
                core.selectionRing.position.copy(wp);
                core.selectionRing.quaternion.copy(core.camera.quaternion);
                const s = p.mesh.scale.x * 2.6;
                core.selectionRing.scale.setScalar(s);
                core.selectionRing.visible = sp;
              }
            }
            if (!sel) core.selectionRing.visible = false;

            // Sector labels only while the system is collapsed — once you're
            // inside, the ticker labels carry the detail.
            for (const g of refs.systemGroups) g.label.visible = !sp;
          }

          core.renderer.setSize(sz.w, sz.h, false);
          core.composer.setSize(sz.w, sz.h);
          core.labelRenderer.setSize(sz.w, sz.h);
          core.composer.render();
          core.labelRenderer.render(core.scene, core.camera);
        }
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // ---- wheel zoom --------------------------------------------------------
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const handler = (e: WheelEvent) => {
      e.preventDefault();
      onWheelZoom(e.clientX, e.clientY, e.deltaY < 0 ? 1.14 : 1 / 1.14);
    };
    mount.addEventListener("wheel", handler, { passive: false });
    return () => mount.removeEventListener("wheel", handler);
  }, [onWheelZoom]);

  // ---- picking -----------------------------------------------------------
  const handleClick = (e: React.MouseEvent) => {
    // A drag that ends over a body shouldn't also select it.
    if (dragMoved.current) return;
    const core = coreRef.current;
    const mount = mountRef.current;
    if (!core || !core.refs || !mount) return;

    const rect = mount.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    const ray = new THREE.Raycaster();
    ray.params.Points = { threshold: 0 };
    ray.setFromCamera(ndc, core.camera);

    const targets = core.refs.pickable.filter((m) => m.visible && (m.parent?.visible ?? true));
    const hits = ray.intersectObjects(targets, false);
    if (!hits.length) return;

    const obj = hits[0].object;
    if (obj.userData.sym) onPickPlanet(obj.userData.sym as string);
    else if (obj.userData.sector) onPickSystem(obj.userData.sector as string);
  };

  return (
    <div
      ref={mountRef}
      style={{ position: "absolute", inset: 0, cursor: "grab" }}
      onPointerDown={(e) => {
        dragMoved.current = false;
        onPointerDown(e);
      }}
      onPointerMove={(e) => {
        if (e.buttons) dragMoved.current = true;
        onPointerMove(e);
      }}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerUp}
      onClick={handleClick}
    />
  );
}
