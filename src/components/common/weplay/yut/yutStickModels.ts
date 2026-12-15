import * as THREE from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  BAMBOO_JOINTS,
  RIM_START,
  yutSkinRandom,
  type YutSkin,
  type YutStickShape,
} from "./yutSkins";

const RADIUS = 0.2;
const LENGTH = 1.72;
type Form = {
  length: number;
  /** Rings along the stick; one keeps the plain prism. */
  steps: number;
  curve: number;
  /** Cross-section size at t, from -1 (far end) to 1 (near end). */
  girth: (t: number) => number;
};
const bump = (t: number, centre: number, width: number) =>
  Math.exp(-(((t - centre) / width) ** 2));
const FORMS: Readonly<Record<YutStickShape, Form>> = {
  round: { length: LENGTH, steps: 1, curve: 24, girth: () => 1 },
  bamboo: {
    length: LENGTH,
    steps: 56,
    curve: 18,
    girth: (t) =>
      0.9 +
      BAMBOO_JOINTS.reduce(
        (sum, joint) => sum + 0.17 * bump(t, joint, 0.045),
        0,
      ),
  },
  // 밤윷: as short and plump as a chestnut, narrowing to its tip.
  stubby: {
    length: 0.98,
    steps: 22,
    curve: 18,
    girth: (t) =>
      1.24 * Math.sqrt(Math.max(0.1, 1 - (0.5 + t * 0.12) * t ** 4)),
  },
  cane: {
    length: LENGTH,
    steps: 40,
    curve: 18,
    girth: (t) => {
      const cap = Math.max(0, (Math.abs(t) - 0.86) / 0.14);
      return 1.02 * Math.sqrt(Math.max(0.08, 1 - cap * cap));
    },
  },
  wavy: {
    length: LENGTH,
    steps: 56,
    curve: 16,
    girth: (t) => 1.03 + 0.075 * Math.cos(t * Math.PI * 7),
  },
  crystal: {
    length: LENGTH,
    steps: 12,
    curve: 5,
    girth: (t) => 1.08 - 0.5 * Math.max(0, (Math.abs(t) - 0.74) / 0.26),
  },
  flared: {
    length: LENGTH,
    steps: 32,
    curve: 20,
    girth: (t) => 0.9 + 0.26 * Math.abs(t) ** 2.4,
  },
  barrel: {
    length: LENGTH,
    steps: 32,
    curve: 20,
    girth: (t) => 0.82 + 0.28 * Math.cos((t * Math.PI) / 2),
  },
  rimmed: {
    length: LENGTH,
    steps: 60,
    curve: 20,
    girth: (t) =>
      (Math.abs(t) > RIM_START
        ? 1.17
        : 0.98 + 0.06 * Math.cos(t * Math.PI * 0.5)) +
      0.05 * bump(Math.abs(t), RIM_START + 0.03, 0.03),
  },
};
export const yutStickLength = (shape: YutStickShape) => FORMS[shape].length;

/** A real beveled half-cylinder; the flat face is at local negative Y. */
export function createYutGeometry(shape: YutStickShape = "round") {
  const { length, steps, curve, girth } = FORMS[shape];
  const outline = new THREE.Shape();
  outline.moveTo(-RADIUS, 0);
  outline.lineTo(RADIUS, 0);
  outline.absarc(0, 0, RADIUS, 0, Math.PI, false);
  outline.closePath();
  const geometry = new THREE.ExtrudeGeometry(outline, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.018,
    bevelSegments: 3,
    curveSegments: curve,
    steps,
  });
  geometry.translate(0, -RADIUS / 2, -length / 2);
  // ExtrudeGeometry's world-space UVs cut off the grain; wrap fibres along Z instead.
  const points = geometry.getAttribute("position"),
    normals = geometry.getAttribute("normal"),
    uv = geometry.getAttribute("uv");
  const half = length / 2 + 0.018;
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i),
      y = points.getY(i),
      z = points.getZ(i);
    if (Math.abs(normals.getZ(i)) > 0.75)
      uv.setXY(i, (x + 0.218) / 0.436, (y + 0.118) / 0.236);
    else
      uv.setXY(
        i,
        normals.getY(i) < -0.5
          ? (x + 0.218) / 0.436
          : Math.atan2(y + 0.1, x) / Math.PI,
        (z + half) / (2 * half),
      );
  }
  // Keep even the exposed flat bevel pale. X marks belong only to curved faces.
  const groups = [...geometry.groups];
  geometry.clearGroups();
  for (const group of groups) {
    for (
      let start = group.start;
      start < group.start + group.count;
      start += 3
    ) {
      const materialIndex =
        group.materialIndex === 0
          ? 0
          : normals.getY(start) +
                normals.getY(start + 1) +
                normals.getY(start + 2) <
              -1.5
            ? 2
            : 1;
      const previous = geometry.groups[geometry.groups.length - 1];
      if (previous?.materialIndex === materialIndex) previous.count += 3;
      else geometry.addGroup(start, 3, materialIndex);
    }
  }
  if (steps === 1) return geometry;
  // Swell or narrow each ring; the flat face stays in its plane.
  for (let i = 0; i < points.count; i++) {
    const size = girth(
      Math.max(-1, Math.min(1, points.getZ(i) / (length / 2))),
    );
    const y = points.getY(i);
    points.setX(i, points.getX(i) * size);
    if (y > -0.1) points.setY(i, -0.1 + (y + 0.1) * size);
  }
  geometry.computeVertexNormals();
  return shape === "crystal" ? geometry : toCreasedNormals(geometry, 0.62);
}

/** The pale belly just outside the bevel, as wide as the stick at every ring. */
export function createYutBelly(shape: YutStickShape = "round") {
  const { length, steps, girth } = FORMS[shape];
  const geometry = new THREE.PlaneGeometry(0.375, length - 0.03, 1, steps);
  if (steps === 1) return geometry;
  const points = geometry.getAttribute("position");
  for (let i = 0; i < points.count; i++)
    points.setX(i, points.getX(i) * girth(points.getY(i) / (length / 2)));
  return geometry;
}

const SIZE = { width: 256, height: 1024 } as const;
type Painted = {
  back: HTMLCanvasElement;
  belly: HTMLCanvasElement;
  end: HTMLCanvasElement;
  glow?: HTMLCanvasElement;
  relief?: HTMLCanvasElement;
};
/** Painted once per page: every later throw of the set only uploads it. */
const painted = new Map<string, Painted>();

function sheet(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas texture unavailable");
  return { canvas, context };
}
/**
 * Seen from the player's side a face shows its texture turned half round, so
 * the art is turned the same way; `units` undoes the stretch of the wrap.
 */
function face(paint: YutSkin["back"], units: number, seed: number) {
  const { canvas, context } = sheet(SIZE.width, SIZE.height);
  context.translate(SIZE.width, SIZE.height);
  context.rotate(Math.PI);
  context.scale(1, SIZE.height / units);
  paint(context, SIZE.width, units, yutSkinRandom(seed));
  return canvas;
}
function paintSkin(skin: YutSkin): Painted {
  const known = painted.get(skin.value);
  if (known) return known;
  const length = yutStickLength(skin.shape);
  const wrap = (SIZE.width * length) / (Math.PI * RADIUS),
    flat = (SIZE.width * length) / (RADIUS * 2);
  const back = face(skin.back, wrap, 431);
  const { canvas: end, context } = sheet(128, 128);
  const rings = context.createRadialGradient(64, 92, 4, 64, 92, 92);
  rings.addColorStop(0, skin.end[0]);
  rings.addColorStop(0.62, skin.end[0]);
  rings.addColorStop(1, skin.end[1]);
  context.fillStyle = rings;
  context.fillRect(0, 0, 128, 128);
  const result: Painted = {
    back,
    belly: face(skin.belly, flat, 173),
    end,
    ...(skin.glow ? { glow: face(skin.glow, wrap, 431) } : {}),
    // The painting's own light and dark stands in for carved relief.
    ...(skin.bump ? { relief: back } : {}),
  };
  painted.set(skin.value, result);
  return result;
}

/** Cap, back and belly materials in the geometry's group order. */
export function createSkinMaterials(skin: YutSkin, textures: THREE.Texture[]) {
  const art = paintSkin(skin);
  const texture = (canvas: HTMLCanvasElement, color = true) => {
    const map = new THREE.CanvasTexture(canvas);
    if (color) map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    textures.push(map);
    return map;
  };
  const back = new THREE.MeshStandardMaterial({
    map: texture(art.back),
    roughness: skin.roughness,
    metalness: 0,
    flatShading: skin.shape === "crystal",
  });
  if (art.relief) {
    back.bumpMap = texture(art.relief, false);
    back.bumpScale = skin.bump;
  }
  if (art.glow) {
    back.emissiveMap = texture(art.glow);
    back.emissive = new THREE.Color(0xffffff);
    back.emissiveIntensity = 0.75;
  }
  const belly = new THREE.MeshStandardMaterial({
    map: texture(art.belly),
    roughness: Math.max(0.5, skin.roughness),
    metalness: 0,
  });
  const cap = new THREE.MeshStandardMaterial({
    map: texture(art.end),
    roughness: Math.max(0.4, skin.roughness),
    metalness: 0,
  });
  return { cap, back, belly };
}
