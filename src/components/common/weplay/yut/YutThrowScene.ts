import * as THREE from "three";
import { YutLandingEffects } from "./yutLandingEffects";
import { yutSkin } from "./yutSkins";
import {
  createSkinMaterials,
  createYutBelly,
  createYutGeometry,
} from "./yutStickModels";

export { createYutGeometry };

export interface YutThrowState {
  throwKey: string | null;
  sticks: boolean[] | null;
  rolling: boolean;
  /** Cosmetic launch strength only; the server still determines the four faces. */
  power?: number;
  /** The stick carrying the back-do mark on its flat face, or -1 for none. */
  marked?: number;
  /** The thrower's bought yut set; anything unknown is the wooden set. */
  skin?: string;
}

const TAU = Math.PI * 2;
export const YUT_VISUAL_THROW_MS = 1400;
const DURATION = YUT_VISUAL_THROW_MS / 1000;
/** A landing effect plays on while the result is shown; play never waits for it. */
const AFTERGLOW = 1.15;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const smooth = (n: number) => {
  const t = clamp(n);
  return t * t * (3 - 2 * t);
};
/** Seeded cosmetics never feed back into the server's random result. */
export function yutThrowPlan(index: number, power = 0.65, throwKey = "") {
  let seed = 2166136261;
  for (const char of `${throwKey}:${index}`)
    seed = Math.imul(seed ^ char.charCodeAt(0), 16777619) >>> 0;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // The gauge's shortest press is 0.12. Use its whole playable range so a tap
  // is a low forward toss, while a full hold is a clearly higher, wider throw.
  const strength = clamp(
    ((Number.isFinite(power) ? power : 0.65) - 0.12) / 0.88,
  );
  const spread = 0.69 + strength * 0.77;
  return {
    strength,
    x: ([-1.2, -0.4, 0.4, 1.2][index] + (random() - 0.5) * 0.13) * spread,
    z:
      ([-0.2, 0.24, -0.24, 0.2][index] + (random() - 0.5) * 0.2) *
        (0.7 + strength * 0.5) +
      0.22 -
      strength * 0.26,
    yaw: (index % 2 ? 1 : -1) * (0.055 + random() * 0.07 + strength * 0.16),
    delay: random() * (0.02 + strength * 0.035),
    flight: 0.63 + random() * 0.09 + strength * 0.31,
    lift: 0.18 + strength * 1.72 + random() * (0.06 + strength * 0.08),
    start: (random() - 0.5) * (0.18 + strength * 0.3),
    pitch: (random() - 0.5) * (0.08 + strength * 0.32),
    curve: (random() - 0.5) * (0.04 + strength * 0.42),
    spin: index % 2 ? -1 : 1,
    settle: 0.18 + random() * 0.035 + strength * 0.08,
  };
}

/** Cosmetic trajectory only. Each stick has a different release and contact time. */
export function sampleYutPose(
  time: number,
  index: number,
  flat: boolean,
  power = 0.65,
  throwKey = "",
) {
  const end = yutThrowPlan(index, power, throwKey),
    strength = end.strength;
  const progress = clamp((time - end.delay) / end.flight);
  const targetRoll = flat ? Math.PI : 0;
  if (progress >= 1) {
    const settle = clamp((time - end.delay - end.flight) / end.settle);
    const envelope = (1 - settle) ** 2;
    return {
      x: end.x + Math.sin(settle * Math.PI) * 0.035 * end.spin,
      y:
        0.122 +
        Math.sin(settle * Math.PI) * (0.035 + strength * 0.045) * envelope,
      z: end.z - Math.sin(settle * Math.PI) * 0.045 * envelope,
      pitch: Math.sin(settle * TAU) * 0.035 * envelope,
      yaw: end.yaw,
      roll: targetRoll + Math.sin(settle * TAU) * 0.075 * envelope,
    };
  }
  const arcProgress = progress ** (0.72 + strength * 0.28);
  const arc = 4 * arcProgress * (1 - arcProgress);
  const spreadProgress =
    progress + Math.sin(progress * Math.PI) * strength * 0.18;
  // One turn at most about the stick's long axis, with a small independent tilt.
  const terminalRoll = flat ? Math.PI * end.spin : TAU * end.spin;
  return {
    x:
      (index - 1.5) * 0.14 * (1 - spreadProgress) +
      end.x * spreadProgress +
      arc * end.curve,
    y: 0.122 + arc * end.lift,
    z: 1.55 * (1 - progress) + end.z * progress,
    pitch: -0.12 * (1 - progress) + Math.sin(progress * Math.PI) * end.pitch,
    yaw: end.yaw + end.start * (1 - progress),
    roll:
      end.start +
      (terminalRoll - end.start) *
        (progress * (1 - strength) + smooth(progress) * strength),
  };
}

/** Testable final orientation: local flat-face normal (0,-1,0) becomes +Y. */
export function finalYutRotation(
  flat: boolean,
  index: number,
  power = 0.65,
  throwKey = "",
) {
  return new THREE.Euler(
    0,
    yutThrowPlan(index, power, throwKey).yaw,
    flat ? Math.PI : 0,
    "YXZ",
  );
}

const VIEW_TARGET = new THREE.Vector3(0, 0.74, 0);
const VIEW_FROM = new THREE.Vector3(0, 0.67, 0.74).normalize();
const VIEW_DISTANCE = 4.9;
const VIEW_ASPECT = 1.55;

let atlasPromise: Promise<HTMLImageElement> | undefined;
function loadWoodAtlas() {
  return (atlasPromise ||= new Promise((resolve, reject) => {
    const atlas = new Image();
    atlas.onload = () => resolve(atlas);
    atlas.onerror = reject;
    atlas.src = `${import.meta.env.BASE_URL}assets/weplay/yut/materials.webp`;
  }));
}

function woodTextures(
  flat: boolean,
  endGrain = false,
  atlas?: HTMLImageElement,
) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = endGrain ? 256 : 1024;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas texture unavailable");
  const height = canvas.height;
  const grain = context.createImageData(256, height);
  // A fixed seed keeps the carved cypress surface reproducible on every client.
  let seed = flat ? 173 : endGrain ? 811 : 431;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < 256; x++) {
      const wavyX = x + Math.sin(y * 0.011) * 4 + Math.sin(y * 0.027) * 1.6;
      const ring = endGrain
        ? Math.sin(Math.hypot(x - 116, (y - 310) * 1.3) * 0.2)
        : Math.sin(wavyX * 0.58) * 0.55 + Math.sin(wavyX * 0.17) * 0.45;
      const pore = random();
      const variation =
        ring * 15 + (random() - 0.5) * 16 - (pore < 0.025 ? 30 : 0);
      const offset = (y * 256 + x) * 4;
      const base = flat
        ? [237, 217, 166]
        : endGrain
          ? [213, 183, 123]
          : [169, 120, 66];
      grain.data[offset] = base[0] + variation;
      grain.data[offset + 1] = base[1] + variation * 0.8;
      grain.data[offset + 2] = base[2] + variation * 0.58;
      grain.data[offset + 3] = 255;
    }
  }
  context.putImageData(grain, 0, 0);
  if (atlas && !endGrain) {
    // Blend the painted grain without replacing the pale belly / brown back colors.
    context.globalAlpha = flat ? 0.12 : 0.3;
    context.filter = flat
      ? "saturate(.52) brightness(1.26)"
      : "saturate(.62) brightness(1.08)";
    context.drawImage(
      atlas,
      0,
      0,
      atlas.width / 2,
      atlas.height / 2,
      0,
      0,
      256,
      height,
    );
    context.filter = "none";
    context.globalAlpha = 1;
  }
  // Long fibres, weather checks and pale chipped edges give the wood a hand-worked finish.
  for (let line = 0; line < 240 && !endGrain; line++) {
    const x = random() * 256;
    const start = random() * height;
    context.strokeStyle =
      line % 4
        ? `rgba(66,39,17,${0.12 + random() * 0.22})`
        : "rgba(240,214,162,.29)";
    context.lineWidth = line % 7 ? 0.6 : 1.6;
    context.beginPath();
    context.moveTo(x, start);
    for (
      let y = start;
      y <= Math.min(height, start + 90 + random() * 360);
      y += 12
    )
      context.lineTo(x + Math.sin(y * 0.014 + line) * (1 + (line % 4)), y);
    context.stroke();
  }
  for (let chip = 0; chip < 48; chip++) {
    const x = chip % 2 ? random() * 11 : 245 + random() * 11;
    context.fillStyle = "rgba(235,205,153,.35)";
    context.fillRect(x, random() * height, 1 + random() * 3, 2 + random() * 12);
  }
  // Only the rounded back is carved. The cut belly remains pale, unmarked wood.
  if (!flat && !endGrain) {
    context.strokeStyle = "#48301c";
    context.lineWidth = 13;
    context.lineCap = "square";
    for (const y of [235, 512, 789]) {
      context.shadowColor = "#f1cd89";
      context.shadowOffsetX = 2;
      context.shadowOffsetY = 3;
      context.beginPath();
      context.moveTo(75, y - 46);
      context.lineTo(181, y + 46);
      context.moveTo(181, y - 46);
      context.lineTo(75, y + 46);
      context.stroke();
    }
    context.shadowOffsetX = context.shadowOffsetY = 0;
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const reliefCanvas = document.createElement("canvas");
  reliefCanvas.width = 256;
  reliefCanvas.height = height;
  const reliefContext = reliefCanvas.getContext("2d")!;
  reliefContext.drawImage(canvas, 0, 0);
  const relief = reliefContext.getImageData(0, 0, 256, height);
  for (let i = 0; i < relief.data.length; i += 4) {
    const value = Math.min(
      255,
      relief.data[i] * 0.65 + relief.data[i + 1] * 0.35,
    );
    relief.data[i] = relief.data[i + 1] = relief.data[i + 2] = value;
  }
  reliefContext.putImageData(relief, 0, 0);
  const bump = new THREE.CanvasTexture(reliefCanvas);
  bump.anisotropy = 4;
  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = 256;
  roughCanvas.height = height;
  for (let i = 0; i < relief.data.length; i += 4)
    relief.data[i] =
      relief.data[i + 1] =
      relief.data[i + 2] =
        220 + relief.data[i] * 0.12;
  roughCanvas.getContext("2d")!.putImageData(relief, 0, 0);
  const roughness = new THREE.CanvasTexture(roughCanvas);
  return { color: texture, bump, roughness };
}

/** The painted back-do mark: a vermilion seal with an arrow that turns back. */
function backMarkTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas texture unavailable");
  const ink = "#a5281c";
  context.fillStyle = ink;
  context.beginPath();
  context.arc(128, 128, 112, 0, TAU);
  context.fill();
  context.strokeStyle = context.fillStyle = "#f6e3b4";
  context.lineWidth = 9;
  context.beginPath();
  context.arc(128, 128, 94, 0, TAU);
  context.stroke();
  context.lineWidth = 24;
  context.lineCap = "round";
  context.beginPath();
  context.moveTo(98, 166);
  context.arc(136, 128, 46, Math.PI * 0.62, -Math.PI * 0.62, true);
  context.lineTo(92, 88);
  context.stroke();
  context.beginPath();
  context.moveTo(56, 92);
  context.lineTo(108, 54);
  context.lineTo(110, 124);
  context.fill();
  // Worn paint lets the wood show through, as on a set that has been played.
  let seed = 977;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  context.globalCompositeOperation = "destination-out";
  for (let chip = 0; chip < 190; chip++) {
    context.globalAlpha = 0.16 + random() * 0.4;
    context.fillRect(
      random() * 256,
      random() * 256,
      1 + random() * 2,
      4 + random() * 22,
    );
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

type StickSet = {
  body: THREE.BufferGeometry;
  belly: THREE.BufferGeometry;
  /** Cap, back and belly, in the body geometry's group order. */
  materials: THREE.MeshStandardMaterial[];
};

export class YutThrowScene {
  private renderer: THREE.WebGLRenderer;
  private world = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(38, 1, 0.1, 40);
  private groups: THREE.Group[] = [];
  private bodies: THREE.Mesh[] = [];
  private bellies: THREE.Mesh[] = [];
  private marks: THREE.Mesh[] = [];
  /** Every set thrown on this stage, kept: players take turns. "" is the wooden set. */
  private sets = new Map<string, StickSet>();
  private setShown: string | null = null;
  private landing: YutLandingEffects | null = null;
  private trails: THREE.Line[] = [];
  private trailPoints: THREE.Vector3[][] = [];
  private dust: THREE.Points;
  private dustPositions = new Float32Array(96 * 3);
  private textures: THREE.Texture[] = [];
  private resizeObserver: ResizeObserver;
  private media = window.matchMedia("(prefers-reduced-motion: reduce)");
  private frame = 0;
  private lastFrame = 0;
  private elapsed = 0;
  private running = false;
  private disposed = false;
  private rolling = false;
  private key: string | null = null;
  private ignoredKey: string | null = null;
  private result: boolean[] | null = null;
  private power = 0.65;
  private didComplete = false;
  private didRelease = false;
  private impacts = new Set<number>();
  private broken = false;
  private state: YutThrowState = {
    throwKey: null,
    sticks: null,
    rolling: false,
  };

  constructor(
    private host: HTMLDivElement,
    private seen: Set<string>,
    private onComplete: () => void,
    private onFallback: () => void,
    private onRelease?: () => void,
    private onImpact?: (index: number) => void,
    skin?: string,
  ) {
    this.renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: "low-power",
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.84;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.setAttribute("aria-hidden", "true");
    this.host.appendChild(this.renderer.domElement);
    this.world.add(new THREE.HemisphereLight(0xfff1d6, 0x3c352b, 1.65));
    const key = new THREE.DirectionalLight(0xfff2dc, 2.8);
    key.position.set(-2, 8, 3);
    key.castShadow = true;
    const shadowSize = host.clientWidth < 600 ? 512 : 1024;
    key.shadow.mapSize.set(shadowSize, shadowSize);
    key.shadow.camera.left = -4;
    key.shadow.camera.right = 4;
    key.shadow.camera.top = 4;
    key.shadow.camera.bottom = -4;
    key.shadow.normalBias = 0.025;
    key.shadow.bias = -0.0002;
    key.shadow.radius = 3;
    this.world.add(key);
    const rim = new THREE.DirectionalLight(0xd8dfc2, 1.1);
    rim.position.set(3, 4, -3);
    this.world.add(rim);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 12),
      new THREE.ShadowMaterial({ opacity: 0.22 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.012;
    floor.receiveShadow = true;
    this.world.add(floor);

    const backMark = backMarkTexture();
    this.textures.push(backMark);
    const markMaterial = new THREE.MeshStandardMaterial({
      map: backMark,
      transparent: true,
      roughness: 0.9,
      depthWrite: false,
    });
    const markGeometry = new THREE.PlaneGeometry(0.3, 0.3);
    for (let index = 0; index < 4; index++) {
      const group = new THREE.Group();
      const body = new THREE.Mesh();
      body.castShadow = true;
      body.receiveShadow = true;
      const face = new THREE.Mesh();
      face.rotation.x = Math.PI / 2;
      // The bevel extends 0.018 below the flat face; keep the pale belly outside.
      face.position.y = -0.119;
      const mark = new THREE.Mesh(markGeometry, markMaterial);
      mark.rotation.x = Math.PI / 2;
      // Upright for the player once the flat face is turned up.
      mark.rotation.z = Math.PI;
      mark.position.y = -0.1205;
      mark.visible = false;
      this.bodies.push(body);
      this.bellies.push(face);
      this.marks.push(mark);
      group.add(body, face, mark);
      this.groups.push(group);
      this.world.add(group);
      const geometry = new THREE.BufferGeometry().setFromPoints(
        Array.from({ length: 18 }, () => new THREE.Vector3()),
      );
      const trail = new THREE.Line(
        geometry,
        new THREE.LineBasicMaterial({
          color: 0xeac182,
          transparent: true,
          opacity: 0.25,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      trail.frustumCulled = false;
      this.trails.push(trail);
      this.trailPoints.push([]);
      this.world.add(trail);
    }
    const dustGeometry = new THREE.BufferGeometry();
    dustGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(this.dustPositions, 3),
    );
    const particleCanvas = document.createElement("canvas");
    particleCanvas.width = particleCanvas.height = 32;
    const particleContext = particleCanvas.getContext("2d")!;
    const light = particleContext.createRadialGradient(16, 16, 0, 16, 16, 16);
    light.addColorStop(0, "rgba(255,238,188,1)");
    light.addColorStop(0.2, "rgba(232,183,101,.7)");
    light.addColorStop(1, "rgba(216,160,75,0)");
    particleContext.fillStyle = light;
    particleContext.fillRect(0, 0, 32, 32);
    const particleMap = new THREE.CanvasTexture(particleCanvas);
    this.textures.push(particleMap);
    this.dust = new THREE.Points(
      dustGeometry,
      new THREE.PointsMaterial({
        map: particleMap,
        color: 0xf5d89c,
        size: 0.065,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.dust.frustumCulled = false;
    this.dust.visible = false;
    this.world.add(this.dust);
    this.resizeObserver = new ResizeObserver(this.resize);
    this.resizeObserver.observe(host);
    this.renderer.domElement.addEventListener(
      "webglcontextlost",
      this.contextLost,
    );
    document.addEventListener("visibilitychange", this.visibility);
    this.wear(skin);
    this.resize();
  }

  /** The plain wooden set, with the painted grain once its atlas arrives. */
  private woodSet(): StickSet {
    const back = woodTextures(false),
      belly = woodTextures(true),
      endGrain = woodTextures(false, true);
    for (const material of [back, belly, endGrain])
      this.textures.push(material.color, material.bump, material.roughness);
    const bodyMaterial = new THREE.MeshStandardMaterial({
      map: back.color,
      bumpMap: back.bump,
      bumpScale: 0.028,
      roughnessMap: back.roughness,
      color: 0xffffff,
      roughness: 1,
      metalness: 0,
    });
    const capMaterial = new THREE.MeshStandardMaterial({
      map: endGrain.color,
      bumpMap: endGrain.bump,
      bumpScale: 0.018,
      roughnessMap: endGrain.roughness,
      roughness: 0.96,
    });
    const flatMaterial = new THREE.MeshStandardMaterial({
      map: belly.color,
      bumpMap: belly.bump,
      bumpScale: 0.024,
      roughnessMap: belly.roughness,
      roughness: 0.94,
      metalness: 0,
    });
    void loadWoodAtlas()
      .then((atlas) => {
        if (this.disposed) return;
        for (const [material, flat] of [
          [bodyMaterial, false],
          [flatMaterial, true],
        ] as const) {
          const painted = woodTextures(flat, false, atlas);
          this.textures.push(painted.color, painted.bump, painted.roughness);
          material.map = painted.color;
          material.bumpMap = painted.bump;
          material.roughnessMap = painted.roughness;
          material.needsUpdate = true;
        }
        this.render();
      })
      .catch(() => {
        /* Locally synthesized grain remains usable if the asset cannot load. */
      });
    return {
      body: createYutGeometry(),
      belly: createYutBelly(),
      materials: [capMaterial, bodyMaterial, flatMaterial],
    };
  }

  private wear(value?: string) {
    const skin = yutSkin(value);
    const key = skin?.value ?? "";
    if (key === this.setShown) return;
    let set = this.sets.get(key);
    if (!set) {
      if (skin) {
        const { cap, back, belly } = createSkinMaterials(skin, this.textures);
        set = {
          body: createYutGeometry(skin.shape),
          belly: createYutBelly(skin.shape),
          materials: [cap, back, belly],
        };
      } else set = this.woodSet();
      this.sets.set(key, set);
    }
    for (let index = 0; index < 4; index++) {
      this.bodies[index].geometry = set.body;
      this.bodies[index].material = set.materials;
      this.bellies[index].geometry = set.belly;
      this.bellies[index].material = set.materials[2];
    }
    this.landing?.dispose();
    this.landing = null;
    this.setShown = key;
    if (skin) {
      this.landing = new YutLandingEffects(
        skin,
        this.camera.quaternion,
        this.media.matches,
      );
      this.world.add(this.landing.group);
    }
  }

  update(state: YutThrowState) {
    if (this.disposed) return;
    this.state = state;
    this.power = Number.isFinite(state.power) ? clamp(state.power!) : 0.65;
    this.wear(state.skin);
    const valid = Boolean(
      state.throwKey &&
      state.sticks?.length === 4 &&
      state.sticks.every((value) => typeof value === "boolean"),
    );
    if (state.rolling && !this.rolling) {
      this.ignoredKey =
        this.key ||
        (state.throwKey && this.seen.has(state.throwKey)
          ? state.throwKey
          : null);
      this.begin();
    }
    const fresh =
      valid &&
      state.throwKey !== this.key &&
      state.throwKey !== this.ignoredKey;
    this.rolling = state.rolling;
    if (fresh && state.throwKey && state.sticks) {
      this.begin();
      this.key = state.throwKey;
      this.result = [...state.sticks];
      this.didComplete = false;
      if (this.broken) return;
      if (this.seen.has(state.throwKey)) {
        if (this.seen.has(state.throwKey)) this.didComplete = true;
        this.didRelease = true;
        this.impacts = new Set([0, 1, 2, 3]);
        this.elapsed = DURATION;
        this.pose();
        this.render();
        this.complete();
      } else this.schedule();
    } else if (!state.rolling && !this.result && this.running) {
      // A rejected command must release the visual wait without inventing a roll.
      this.running = false;
      this.cancelFrame();
      this.renderer.clear();
      this.complete();
    }
  }

  private begin() {
    this.key = null;
    this.result = null;
    this.elapsed = 0;
    this.didComplete = false;
    this.didRelease = false;
    this.impacts.clear();
    this.landing?.reset();
    this.running = true;
    this.trailPoints.forEach((points) => points.splice(0));
    this.lastFrame = 0;
    this.schedule();
  }

  private complete() {
    if (!this.lingers()) {
      this.running = false;
      this.cancelFrame();
    }
    if (this.key) {
      this.seen.add(this.key);
      if (this.seen.size > 24)
        this.seen.delete(this.seen.values().next().value!);
    }
    if (!this.didComplete) {
      this.didComplete = true;
      this.onComplete();
    }
  }

  /** Still drawing a landing effect after the result has been handed over. */
  private lingers() {
    return Boolean(
      this.landing &&
      this.result &&
      this.didRelease &&
      this.impacts.size &&
      this.elapsed < DURATION + AFTERGLOW &&
      this.lastFrame,
    );
  }

  private schedule() {
    if (
      !this.disposed &&
      !this.broken &&
      !document.hidden &&
      this.running &&
      !this.frame
    )
      this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.frame = 0;
    if (this.disposed || document.hidden || !this.running) return;
    // Visibility changes reset lastFrame. While visible, use real elapsed time:
    // capping each frame stretches a short throw into an entire turn on slow GPUs.
    const dt = this.lastFrame ? Math.max(0, (now - this.lastFrame) / 1000) : 0;
    this.lastFrame = now;
    // Hold at the release position until the authoritative faces/key arrive.
    // Every client can then replay the same event's complete seeded trajectory.
    this.elapsed = this.result ? this.elapsed + dt : 0;
    if (this.result && !this.didRelease) {
      this.didRelease = true;
      this.onRelease?.();
    }
    this.pose();
    this.render();
    if (!this.result) this.lastFrame = 0;
    else if (this.elapsed < DURATION) this.schedule();
    else {
      if (!this.didComplete) this.complete();
      if (this.lingers()) this.schedule();
      else this.running = false;
    }
  };

  private pose() {
    const time = this.elapsed;
    for (let index = 0; index < 4; index++) {
      this.marks[index].visible = this.result
        ? index === (this.state.marked ?? -1)
        : false;
      const pose = sampleYutPose(
        time,
        index,
        this.result?.[index] || false,
        this.power,
        this.key || "",
      );
      const stick = this.groups[index];
      stick.position.set(pose.x, pose.y, pose.z);
      stick.rotation.set(pose.pitch, pose.yaw, pose.roll, "YXZ");
      stick.scale.setScalar(1);
      // A hand-thrown wooden stick has no luminous contrail.
      this.trails[index].visible = false;
      const plan = yutThrowPlan(index, this.power, this.key || "");
      if (
        this.result &&
        time >= plan.delay + plan.flight &&
        !this.impacts.has(index)
      ) {
        this.impacts.add(index);
        this.landing?.strike(
          index,
          plan.x,
          plan.z,
          plan.yaw,
          plan.delay + plan.flight,
        );
        this.onImpact?.(index);
      }
    }
    this.landing?.update(time);
    const dustTime = clamp((time - 0.9) / 0.5);
    const dustStrength = this.media.matches ? 0.55 : 1;
    this.dust.visible = dustTime > 0 && dustTime < 1;
    for (let n = 0; n < 96; n++) {
      const origin = yutThrowPlan(n % 4, this.power, this.key || ""),
        angle = n * 2.399;
      const speed = (0.12 + ((n * 17) % 31) / 80) * dustStrength;
      this.dustPositions[n * 3] = origin.x + Math.cos(angle) * dustTime * speed;
      this.dustPositions[n * 3 + 1] =
        0.025 +
        Math.sin(dustTime * Math.PI) * (0.05 + (n % 5) * 0.035) * dustStrength;
      this.dustPositions[n * 3 + 2] =
        origin.z + Math.sin(angle) * dustTime * speed;
    }
    this.dust.geometry.getAttribute("position").needsUpdate = true;
    (this.dust.material as THREE.PointsMaterial).opacity =
      0.18 * dustStrength * Math.pow(1 - dustTime, 2);
  }

  private render() {
    if (!this.disposed && !this.broken && !document.hidden)
      this.renderer.render(this.world, this.camera);
  }

  private resize = () => {
    if (this.disposed) return;
    const width = this.host.clientWidth,
      height = this.host.clientHeight;
    if (!width || !height) return;
    // The stage fills the game. Cap the pixels so a dense display does not have
    // to shade four times the surface the player can tell apart.
    this.renderer.setPixelRatio(
      Math.min(
        window.devicePixelRatio || 1,
        width < 600 ? 1.5 : 2,
        Math.max(1, Math.sqrt(1_900_000 / (width * height))),
      ),
    );
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // Close enough that four sticks span the stage; only a canvas narrower than
    // the widest throw moves the camera back. Throw strength never does.
    const distance =
      VIEW_DISTANCE * Math.max(1, VIEW_ASPECT / this.camera.aspect);
    this.camera.position.copy(VIEW_TARGET).addScaledVector(VIEW_FROM, distance);
    this.camera.lookAt(VIEW_TARGET);
    this.camera.updateProjectionMatrix();
    this.render();
  };

  private cancelFrame() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.lastFrame = 0;
  }
  private visibility = () => {
    if (document.hidden) this.cancelFrame();
    else {
      this.render();
      this.schedule();
    }
  };
  private contextLost = (event: Event) => {
    event.preventDefault();
    this.broken = true;
    this.cancelFrame();
    this.onFallback();
  };

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelFrame();
    this.resizeObserver.disconnect();
    document.removeEventListener("visibilitychange", this.visibility);
    this.renderer.domElement.removeEventListener(
      "webglcontextlost",
      this.contextLost,
    );
    this.landing?.dispose();
    const geometries = new Set<THREE.BufferGeometry>(),
      materials = new Set<THREE.Material>();
    for (const set of this.sets.values()) {
      geometries.add(set.body).add(set.belly);
      set.materials.forEach((material) => materials.add(material));
    }
    this.world.traverse((object) => {
      if (
        object instanceof THREE.Mesh ||
        object instanceof THREE.Line ||
        object instanceof THREE.Points
      ) {
        geometries.add(object.geometry);
        (Array.isArray(object.material)
          ? object.material
          : [object.material]
        ).forEach((material) => materials.add(material));
      }
      if (object instanceof THREE.DirectionalLight) object.shadow.dispose();
    });
    geometries.forEach((item) => item.dispose());
    materials.forEach((item) => item.dispose());
    this.textures.forEach((texture) => texture.dispose());
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
