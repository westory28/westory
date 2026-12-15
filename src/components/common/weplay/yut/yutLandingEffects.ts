import * as THREE from "three";
import {
  frostCrystal,
  yutSkinRandom,
  type YutDecal,
  type YutPiece,
  type YutPieces,
  type YutSkin,
} from "./yutSkins";

/**
 * What a bought yut set leaves behind where each stick lands. Purely a function
 * of the time since each landing, so a paused or late frame never piles up work.
 */
const TAU = Math.PI * 2;
const STICKS = 4;
const GRAVITY = 9.2;
const BOLT_MS = 0.34;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const easeOut = (n: number) => 1 - (1 - clamp(n)) ** 3;

function outline(points: readonly (readonly [number, number])[]) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  return shape;
}
/** Light and dark of its own for a piece the stage lamps do not reach. */
function shade(
  geometry: THREE.BufferGeometry,
  tone: (x: number, y: number, corner: number) => number,
) {
  const points = geometry.getAttribute("position");
  const colors = new Float32Array(points.count * 3);
  for (let i = 0; i < points.count; i++)
    colors.fill(tone(points.getX(i), points.getY(i), i), i * 3, i * 3 + 3);
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}
/** One unit long; `size` scales it. */
function pieceGeometry(piece: YutPiece): THREE.BufferGeometry {
  switch (piece) {
    case "leaf": {
      const shape = new THREE.Shape();
      shape.moveTo(0, -0.5);
      shape.quadraticCurveTo(0.27, -0.1, 0, 0.5);
      shape.quadraticCurveTo(-0.27, -0.1, 0, -0.5);
      return shade(new THREE.ShapeGeometry(shape, 6), (x, y) =>
        x < 0 ? 0.74 : 1 + y * 0.24,
      );
    }
    case "petal": {
      const shape = new THREE.Shape();
      shape.moveTo(0, -0.5);
      shape.bezierCurveTo(0.5, -0.2, 0.42, 0.5, 0.08, 0.46);
      shape.lineTo(0, 0.36);
      shape.lineTo(-0.08, 0.46);
      shape.bezierCurveTo(-0.42, 0.5, -0.5, -0.2, 0, -0.5);
      return shade(
        new THREE.ShapeGeometry(shape, 6),
        (_x, y) => 0.86 + y * 0.42,
      );
    }
    case "flame": {
      const shape = new THREE.Shape();
      shape.moveTo(0.08, 0.72);
      shape.bezierCurveTo(0.02, 0.42, 0.34, 0.24, 0.3, -0.12);
      shape.bezierCurveTo(0.28, -0.4, 0.12, -0.44, 0, -0.44);
      shape.bezierCurveTo(-0.14, -0.44, -0.3, -0.38, -0.3, -0.1);
      shape.bezierCurveTo(-0.3, 0.1, -0.22, 0.2, -0.24, 0.42);
      shape.bezierCurveTo(-0.12, 0.34, -0.06, 0.22, -0.06, 0.12);
      shape.bezierCurveTo(0.02, 0.3, 0, 0.52, 0.08, 0.72);
      const flame = new THREE.ShapeGeometry(shape, 9);
      // Pale at the root, its own colour toward the tip.
      const points = flame.getAttribute("position");
      const colors = new Float32Array(points.count * 3);
      for (let i = 0; i < points.count; i++) {
        const heat = clamp((0.24 - points.getY(i)) / 0.6);
        colors.set([1 + heat * 0.35, 1 + heat * 2.6, 1 + heat * 3.4], i * 3);
      }
      flame.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      return flame;
    }
    case "sparkle":
      return new THREE.ShapeGeometry(
        outline(
          Array.from({ length: 8 }, (_, i) => {
            const radius = i % 2 ? 0.15 : 0.56;
            const angle = (i / 8) * TAU;
            return [
              Math.sin(angle) * radius,
              Math.cos(angle) * radius,
            ] as const;
          }),
        ),
      );
    case "chip":
      return new THREE.ShapeGeometry(
        outline([
          [-0.42, -0.2],
          [0.06, -0.46],
          [0.46, -0.08],
          [0.22, 0.42],
          [-0.3, 0.3],
        ]),
      );
    case "shard": {
      const shard = new THREE.OctahedronGeometry(0.5);
      shard.scale(0.5, 1.2, 0.42);
      return shade(
        shard,
        (_x, _y, corner) =>
          [1.12, 0.72, 0.94, 0.6, 0.82, 1.2, 0.66, 1][
            Math.floor(corner / 3) % 8
          ],
      );
    }
    case "crumb": {
      const crumb = new THREE.DodecahedronGeometry(0.5);
      crumb.scale(1, 0.72, 0.86);
      return crumb;
    }
    case "konpeito": {
      // 별사탕: a ball with a blunt horn on every other facet.
      const ball = new THREE.IcosahedronGeometry(0.42, 1);
      const points = ball.getAttribute("position");
      const horns = new THREE.IcosahedronGeometry(1, 0).getAttribute(
        "position",
      );
      const point = new THREE.Vector3(),
        horn = new THREE.Vector3();
      for (let i = 0; i < points.count; i++) {
        point.fromBufferAttribute(points, i).normalize();
        let near = 0;
        for (let k = 0; k < horns.count; k++)
          near = Math.max(
            near,
            point.dot(horn.fromBufferAttribute(horns, k).normalize()),
          );
        point.multiplyScalar(near > 0.98 ? 0.6 : 0.36);
        points.setXYZ(i, point.x, point.y, point.z);
      }
      ball.computeVertexNormals();
      return ball;
    }
    case "nut": {
      const nut = new THREE.LatheGeometry(
        [
          [0.001, -0.4],
          [0.26, -0.38],
          [0.44, -0.2],
          [0.48, 0.02],
          [0.38, 0.24],
          [0.18, 0.42],
          [0.001, 0.54],
        ].map(([x, y]) => new THREE.Vector2(x, y)),
        14,
      );
      nut.scale(1, 1, 0.78);
      // The pale scar under the nut.
      const points = nut.getAttribute("position");
      const colors = new Float32Array(points.count * 3).fill(1);
      for (let i = 0; i < points.count; i++)
        if (points.getY(i) < -0.15) colors.set([2.1, 2.3, 2.6], i * 3);
      nut.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      return nut;
    }
    default:
      return new THREE.SphereGeometry(0.5, 10, 8);
  }
}

const DECAL_SIZE = 256;
/** White art; the decal's colour tints it. */
function decalTexture(art: YutDecal["art"]) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = DECAL_SIZE;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Canvas texture unavailable");
  const centre = DECAL_SIZE / 2;
  const radial = (stops: readonly (readonly [number, number])[]) => {
    const gradient = c.createRadialGradient(
      centre,
      centre,
      0,
      centre,
      centre,
      centre,
    );
    for (const [at, alpha] of stops)
      gradient.addColorStop(at, `rgba(255,255,255,${alpha})`);
    c.fillStyle = gradient;
    c.fillRect(0, 0, DECAL_SIZE, DECAL_SIZE);
  };
  if (art === "glow")
    radial([
      [0, 1],
      [0.35, 0.55],
      [1, 0],
    ]);
  else if (art === "ring")
    radial([
      [0.55, 0],
      [0.8, 0.5],
      [0.9, 1],
      [0.95, 0.55],
      [1, 0],
    ]);
  else if (art === "ripple") {
    c.strokeStyle = "#ffffff";
    for (const [radius, width, alpha] of [
      [0.94, 8, 1],
      [0.68, 6, 0.75],
      [0.43, 5, 0.5],
      [0.2, 4, 0.35],
    ]) {
      c.globalAlpha = alpha;
      c.lineWidth = width;
      c.beginPath();
      c.arc(centre, centre, centre * radius - 4, 0, TAU);
      c.stroke();
    }
  } else if (art === "frost") {
    radial([
      [0, 0.55],
      [0.6, 0.2],
      [0.9, 0],
    ]);
    frostCrystal(c, centre, centre, centre * 0.94, "#ffffff", 7);
    c.translate(centre, centre);
    c.rotate(TAU / 12);
    c.globalAlpha = 0.75;
    frostCrystal(c, 0, 0, centre * 0.6, "#ffffff", 4);
  } else {
    // 별빛 고리: an orbit with stars strung on it.
    c.strokeStyle = "rgba(255,255,255,.75)";
    c.lineWidth = 3;
    for (const radius of [0.9, 0.62]) {
      c.beginPath();
      c.arc(centre, centre, centre * radius, 0, TAU);
      c.stroke();
    }
    c.fillStyle = "#ffffff";
    for (let i = 0; i < 18; i++) {
      const orbit = i % 3 === 2 ? 0.62 : 0.9;
      const angle = (i / 18) * TAU;
      const radius = i % 3 === 0 ? 15 : i % 3 === 1 ? 7 : 10;
      c.save();
      c.translate(
        centre + Math.cos(angle) * centre * orbit,
        centre + Math.sin(angle) * centre * orbit,
      );
      c.beginPath();
      for (let k = 0; k < 8; k++) {
        const reach = k % 2 ? radius * 0.28 : radius;
        c.lineTo(
          Math.sin((k / 8) * TAU) * reach,
          Math.cos((k / 8) * TAU) * reach,
        );
      }
      c.fill();
      c.restore();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Faces the player whatever way it falls. */
const FACING: Readonly<Partial<Record<YutPiece, true>>> = {
  flame: true,
  sparkle: true,
};
type Bit = {
  x: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  delay: number;
  turn: number;
  spin: THREE.Vector3;
};
type Layer = {
  spec: YutPieces;
  count: number;
  mesh: THREE.InstancedMesh;
  bits: (Bit | null)[];
};
type Patch = {
  spec: YutDecal;
  stick: number;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  turn: number;
};

export class YutLandingEffects {
  readonly group = new THREE.Group();
  private layers: Layer[] = [];
  private patches: Patch[] = [];
  private bolts: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[][] =
    [];
  private textures: THREE.Texture[] = [];
  private struck: (number | null)[] = Array(STICKS).fill(null);
  private dummy = new THREE.Object3D();
  private color = new THREE.Color();

  constructor(
    private skin: YutSkin,
    /** Turns flat pieces toward the player. */
    private facing: THREE.Quaternion,
    private calm = false,
  ) {
    const { landing } = skin;
    for (const spec of landing.pieces) {
      const count = Math.max(3, Math.round(spec.count * (calm ? 0.45 : 1)));
      const geometry = pieceGeometry(spec.piece);
      const common = {
        side: THREE.DoubleSide,
        vertexColors: geometry.hasAttribute("color"),
      };
      const material = spec.shine
        ? new THREE.MeshBasicMaterial({ ...common, toneMapped: false })
        : new THREE.MeshStandardMaterial({
            ...common,
            roughness: spec.piece === "crumb" ? 0.95 : 0.42,
            metalness: 0,
            flatShading: spec.piece === "crumb",
          });
      const mesh = new THREE.InstancedMesh(geometry, material, count * STICKS);
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.layers.push({
        spec,
        count,
        mesh,
        bits: Array(count * STICKS).fill(null),
      });
    }
    const maps = new Map<YutDecal["art"], THREE.Texture>();
    const patch = (spec: YutDecal, stick: number) => {
      let map = maps.get(spec.art);
      if (!map) {
        map = decalTexture(spec.art);
        maps.set(spec.art, map);
        this.textures.push(map);
      }
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({
          map,
          color: spec.color,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      mesh.renderOrder = 1;
      this.group.add(mesh);
      this.patches.push({ spec, stick, mesh, turn: stick * 0.7 });
    };
    for (const spec of landing.decals || [])
      for (let stick = 0; stick < STICKS; stick++) patch(spec, stick);
    for (const spec of landing.finale || []) patch(spec, STICKS);
    if (landing.bolts && !calm)
      for (let stick = 0; stick < STICKS; stick++)
        this.bolts.push(
          [
            { color: 0xffb200, opacity: 0.6 },
            { color: 0xfffbe0, opacity: 1 },
          ].map(({ color, opacity }) => {
            const mesh = new THREE.Mesh(
              new THREE.BufferGeometry(),
              new THREE.MeshBasicMaterial({
                color,
                opacity,
                transparent: true,
                depthWrite: false,
                side: THREE.DoubleSide,
                toneMapped: false,
              }),
            );
            mesh.visible = false;
            mesh.renderOrder = 3;
            mesh.frustumCulled = false;
            this.group.add(mesh);
            return mesh;
          }),
        );
  }

  /** Seconds after the last landing until nothing moves any more. */
  get life() {
    return Math.max(
      ...this.skin.landing.pieces.map((spec) => spec.life),
      ...(this.skin.landing.decals || []).map(
        (spec) => spec.life + (spec.delay || 0),
      ),
    );
  }

  reset() {
    this.struck.fill(null);
    for (const layer of this.layers) {
      layer.bits.fill(null);
      layer.mesh.visible = false;
    }
    for (const patch of this.patches) patch.mesh.visible = false;
    for (const bolt of this.bolts)
      for (const mesh of bolt) mesh.visible = false;
  }

  /** A stick touches the ground at (x, z), lying along `yaw`. */
  strike(index: number, x: number, z: number, yaw: number, time: number) {
    if (this.struck[index] !== null) return;
    this.struck[index] = time;
    const random = yutSkinRandom(
      Math.imul(index + 1, 2654435761) ^ Math.round((x + 4) * 1e5),
    );
    for (const layer of this.layers) {
      const { spec, count, mesh } = layer;
      for (let n = 0; n < count; n++) {
        const along = (random() - 0.5) * 1.5;
        const angle = ((n + random()) / count) * TAU;
        const speed = spec.speed * (0.45 + random() * 0.75);
        layer.bits[index * count + n] = {
          x: x + Math.sin(yaw) * along + Math.cos(angle) * 0.12,
          z: z + Math.cos(yaw) * along + Math.sin(angle) * 0.1,
          vx: Math.cos(angle) * speed,
          vz: Math.sin(angle) * speed * 0.8,
          vy: spec.lift * (0.55 + random() * 0.6),
          size: spec.size[0] + random() ** 1.4 * (spec.size[1] - spec.size[0]),
          delay: spec.motion === "rise" ? random() * 0.22 : random() * 0.05,
          turn: random() * TAU,
          spin: new THREE.Vector3(
            (random() - 0.5) * 13,
            (random() - 0.5) * 11,
            (random() - 0.5) * 13,
          ),
        };
        mesh.setColorAt(
          index * count + n,
          this.color.set(spec.colors[(n + index) % spec.colors.length]),
        );
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    for (const patch of this.patches)
      if (patch.stick === index) patch.mesh.position.set(x, 0, z);
    if (this.bolts[index]) this.forge(index, x, z, random);
  }

  private forge(index: number, x: number, z: number, random: () => number) {
    const path: [number, number][] = [];
    for (let i = 0; i <= 9; i++)
      path.push([
        i === 9 ? 0 : (random() - 0.5) * 0.46 * (1 - i / 12),
        2.5 * (1 - i / 9),
      ]);
    this.bolts[index].forEach((mesh, layer) => {
      const half = layer ? 0.016 : 0.06;
      const points: number[] = [];
      for (let i = 1; i < path.length; i++) {
        const [ax, ay] = path[i - 1],
          [bx, by] = path[i];
        const a = half * (1.25 - i / 16),
          b = half * (1.25 - (i + 1) / 16);
        points.push(
          ...[ax - a, ay, 0, ax + a, ay, 0, bx + b, by, 0],
          ...[ax - a, ay, 0, bx + b, by, 0, bx - b, by, 0],
        );
      }
      mesh.geometry.setAttribute(
        "position",
        new THREE.BufferAttribute(new Float32Array(points), 3),
      );
      mesh.position.set(x, 0.1, z + 0.02);
    });
  }

  update(time: number) {
    for (const layer of this.layers) this.move(layer, time);
    for (const { spec, stick, mesh, turn } of this.patches) {
      const start =
        stick === STICKS
          ? this.struck.every((value) => value !== null)
            ? Math.max(...(this.struck as number[]))
            : null
          : this.struck[stick];
      const age = start === null ? -1 : time - start - (spec.delay || 0);
      mesh.visible = age > 0 && age < spec.life;
      if (!mesh.visible) continue;
      const t = age / spec.life;
      const grow =
        spec.art === "frost" || spec.art === "glow"
          ? easeOut(t * 3.2)
          : easeOut(t * 1.15);
      mesh.scale.setScalar(spec.size * (0.16 + 0.84 * grow));
      mesh.position.y = 0.002 + (stick % 4) * 0.0012;
      mesh.rotation.z = spec.art === "stars" ? turn + time * 0.9 : turn;
      mesh.material.opacity =
        (spec.opacity ?? 0.8) * (1 - t) ** (spec.art === "frost" ? 0.7 : 1.1);
    }
    this.bolts.forEach((bolt, index) => {
      const start = this.struck[index];
      const age = start === null ? -1 : time - start;
      // Two quick flashes, the second one weaker.
      const on = age >= 0 && age < BOLT_MS && !(age > 0.1 && age < 0.15);
      bolt.forEach((mesh, layer) => {
        mesh.visible = on;
        mesh.material.opacity =
          (layer ? 1 : 0.65) * (age < 0.1 ? 1 : 0.8 * (1 - age / BOLT_MS));
      });
    });
  }

  private move({ spec, mesh, bits }: Layer, time: number) {
    let shown = false;
    const pace = this.calm ? 0.5 : 1;
    bits.forEach((bit, i) => {
      const start = this.struck[Math.floor((i * STICKS) / bits.length)];
      const age = bit && start !== null ? time - start - bit.delay : -1;
      const { dummy } = this;
      if (!bit || age < 0 || age >= spec.life) {
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        return;
      }
      shown = true;
      const floor = FACING[spec.piece] ? bit.size * 0.5 : bit.size * 0.34;
      let x = bit.x,
        y = floor,
        z = bit.z,
        turning = age;
      if (spec.motion === "scatter") {
        const vy = bit.vy * Math.sqrt(pace);
        const fall = (2 * vy) / GRAVITY;
        if (age < fall) {
          x += bit.vx * pace * age;
          z += bit.vz * pace * age;
          y += vy * age - (GRAVITY * age * age) / 2;
        } else {
          // One small bounce, then it slides to rest.
          const after = age - fall,
            hop = fall * 0.42;
          const slide = fall + (1 - Math.exp(-5 * after)) / 5;
          x += bit.vx * pace * slide;
          z += bit.vz * pace * slide;
          if (after < hop)
            y += vy * 0.42 * after - (GRAVITY * after * after) / 2;
          turning = fall + (1 - Math.exp(-6 * after)) / 6;
        }
      } else if (spec.motion === "flutter") {
        const drift = (1 - Math.exp(-2.6 * age)) / 2.6;
        x += bit.vx * pace * drift * 1.5 + Math.sin(age * 5 + bit.turn) * 0.07;
        z += bit.vz * pace * drift * 1.4;
        y = Math.max(
          floor,
          floor + bit.vy * pace * easeOut(age * 2.6) - 0.62 * age * age,
        );
        turning = y > floor ? age * 0.6 : 0.9;
      } else {
        const climb = (1 - Math.exp(-1.9 * age)) / 1.9;
        x += bit.vx * pace * climb + Math.sin(age * 9 + bit.turn) * 0.03;
        z += bit.vz * pace * climb;
        y += bit.vy * pace * climb * 1.5;
      }
      const t = age / spec.life;
      const size =
        bit.size *
        easeOut(age / 0.1) *
        (spec.motion === "rise"
          ? 1 - t * t
          : 1 - clamp((t - 0.68) / 0.32) ** 2) *
        (spec.piece === "sparkle" && spec.motion === "scatter"
          ? 0.82 + 0.3 * Math.sin(time * 16 + bit.turn)
          : 1);
      dummy.position.set(x, y, z);
      if (FACING[spec.piece]) {
        dummy.quaternion.copy(this.facing);
        dummy.rotateZ(
          spec.piece === "flame"
            ? Math.sin(age * 14 + bit.turn) * 0.2
            : bit.turn + bit.spin.z * 0.14 * turning,
        );
      } else
        dummy.rotation.set(
          bit.turn + bit.spin.x * turning,
          bit.turn * 2 + bit.spin.y * turning,
          bit.spin.z * turning,
        );
      dummy.scale.setScalar(Math.max(0, size));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.visible = shown;
    if (shown) mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.group.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      (Array.isArray(object.material)
        ? object.material
        : [object.material]
      ).forEach((material: THREE.Material) => material.dispose());
      if (object instanceof THREE.InstancedMesh) object.dispose();
    });
    this.textures.forEach((texture) => texture.dispose());
    this.group.removeFromParent();
  }
}
