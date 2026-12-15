import {
  defaultAvatarLook,
  EXTRA_ACCESSORY_KEYS,
  type AvatarLook,
} from "../catalog";
import type {
  AvatarApplyResult,
  AvatarRendererOptions,
  AvatarStageController,
} from "../renderer/types";
import {
  drawMinimiBackdropFocus,
  drawMinimiBackground,
  hasMinimiBackground,
  MINIMI_BACKGROUND_FRAME_MS,
  MINIMI_BACKGROUND_VALUES,
} from "./backgrounds";
import { drawMinimi, MINIMI_HEIGHT, MINIMI_VALUES, MINIMI_WIDTH } from "./draw";
import { drawMinimiPet, MINIMI_PET_VALUES, minimiPetLeft } from "./pets";

export {
  drawMinimi,
  MINIMI_ANCHORS,
  MINIMI_HEIGHT,
  MINIMI_VALUES,
  MINIMI_WIDTH,
} from "./draw";

const abortError = () =>
  new DOMException("Avatar preparation cancelled", "AbortError");
/** Values each look key may take, including the optional extra keys. */
const SUPPORTED: Readonly<Record<string, readonly string[]>> = {
  ...MINIMI_VALUES,
  ...Object.fromEntries(
    EXTRA_ACCESSORY_KEYS.map((key) => [key, MINIMI_VALUES.accessory]),
  ),
  background: MINIMI_BACKGROUND_VALUES,
  pet: MINIMI_PET_VALUES,
};
const unsupportedKeys = (look: Partial<AvatarLook>): string[] =>
  Object.entries(look)
    .filter(
      ([key, value]) =>
        value !== undefined &&
        // Game gear is saved with the look but never drawn on the avatar.
        key !== "yut" &&
        !(
          SUPPORTED[key] as readonly (string | undefined)[] | undefined
        )?.includes(value),
    )
    .map(([key]) => key);
/** Outer rim first: [sprite pixels beyond the figure, colour]. */
const RIMS: ReadonlyArray<readonly [number, string]> = [
  [2, "rgba(17, 24, 52, 0.38)"],
  [1, "#ffffff"],
];
/** Sprite pixels kept around the 80×112 figure, so a wide pet stepping past its edge and the rim around it are not cut. */
const SCENE_MARGIN = 4;
const reducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A local, deterministic raster renderer. Nothing is fetched or persistently animated. */
export async function createAvatarStage(
  container: HTMLElement,
  initial: Partial<AvatarLook> = {},
  options: AvatarRendererOptions & { deferPreparation?: boolean } = {},
): Promise<AvatarStageController & { captureFrame(): string }> {
  if (options.signal?.aborted) throw abortError();
  const character = initial.character === "boy" ? "boy" : "girl";
  let look: AvatarLook = {
    ...defaultAvatarLook(character),
    ...initial,
    character,
  };
  const invalid = unsupportedKeys(look);
  if (invalid.length)
    throw new Error(`지원하지 않는 미니미 항목: ${invalid.join(", ")}`);
  const canvas = document.createElement("canvas");
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "선택한 미니미 모습");
  canvas.style.cssText =
    "display:block;width:100%;height:100%;image-rendering:pixelated;";
  container.append(canvas);
  const ctx = canvas.getContext("2d", { alpha: true });
  const sprite = document.createElement("canvas");
  sprite.width = MINIMI_WIDTH;
  sprite.height = MINIMI_HEIGHT;
  const spriteContext = sprite.getContext("2d", { alpha: true });
  // The avatar sprite is repainted only when the look changes; the pet and
  // backdrop are layered around it on every animation frame.
  const scene = document.createElement("canvas");
  scene.width = MINIMI_WIDTH + SCENE_MARGIN * 2;
  scene.height = MINIMI_HEIGHT + SCENE_MARGIN * 2;
  const sceneContext = scene.getContext("2d", { alpha: true });
  const backdrop = document.createElement("canvas");
  const backdropContext = backdrop.getContext("2d", { alpha: true });
  // On a backdrop the figure is traced with a white rim and a faint dark one
  // beyond it, so clothes in scenery colours still stand apart.
  const rim = document.createElement("canvas");
  rim.width = scene.width;
  rim.height = scene.height;
  const rimContext = rim.getContext("2d", { alpha: true });
  if (
    !ctx ||
    !spriteContext ||
    !sceneContext ||
    !backdropContext ||
    !rimContext
  ) {
    canvas.remove();
    throw new Error("미니미를 그릴 수 없습니다.");
  }
  let disposed = false,
    frames = 0,
    zoom = 1,
    face = false,
    blink = false,
    spriteDirty = true,
    tick = 0,
    loop = 0,
    lastTick = 0;
  let timers: ReturnType<typeof setTimeout>[] = [];
  const paintScene = (frame: number) => {
    sceneContext.clearRect(0, 0, scene.width, scene.height);
    sceneContext.save();
    sceneContext.translate(SCENE_MARGIN, SCENE_MARGIN);
    sceneContext.drawImage(sprite, 0, 0);
    drawMinimiPet(sceneContext, look.pet, frame);
    sceneContext.restore();
  };
  const render = () => {
    if (disposed) return;
    const bounds = container.getBoundingClientRect();
    const ratio = Math.min(
      window.devicePixelRatio || 1,
      options.maxPixelRatio || 2,
    );
    const width = Math.max(1, Math.round(bounds.width * ratio));
    const height = Math.max(1, Math.round(bounds.height * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, width, height);
    if (spriteDirty) {
      drawMinimi(spriteContext, look, { blink });
      spriteDirty = false;
    }
    paintScene(tick);
    const sourceHeight = face ? 57 : MINIMI_HEIGHT;
    const sourceWidth = face ? 64 : MINIMI_WIDTH;
    const sourceX = face ? 8 : 0;
    const rimmed = hasMinimiBackground(look.background);
    // Columns a wide pet (and its white rim) takes left of the avatar's box;
    // the stage makes room for them instead of cutting them off.
    const petStart = face ? null : minimiPetLeft(look.pet);
    const spill =
      petStart === null
        ? 0
        : Math.min(SCENE_MARGIN, Math.max(0, (rimmed ? 1 : 0) - petStart));
    const available =
      Math.min(width / (sourceWidth + spill), height / sourceHeight) * zoom;
    // Whole-number physical pixel enlargement keeps every pixel uniformly sized.
    const scale =
      available >= 1 ? Math.max(1, Math.floor(available)) : available;
    const targetWidth = Math.round(sourceWidth * scale),
      targetHeight = Math.round(sourceHeight * scale);
    const left =
        Math.floor((width - (sourceWidth + spill) * scale) / 2) +
        Math.round(spill * scale),
      top = Math.floor((height - targetHeight) / 2);
    // The full figure brings its margin along; the face close-up keeps its exact crop.
    const margin = face ? 0 : SCENE_MARGIN;
    const drawScene = (source: HTMLCanvasElement) =>
      ctx.drawImage(
        source,
        sourceX + SCENE_MARGIN - margin,
        SCENE_MARGIN - margin,
        sourceWidth + margin * 2,
        sourceHeight + margin * 2,
        left - margin * scale,
        top - margin * scale,
        targetWidth + margin * 2 * scale,
        targetHeight + margin * 2 * scale,
      );
    if (rimmed) {
      // The backdrop shares the sprite's pixel grid and fills the whole stage.
      const bounds = {
        left: sourceX - Math.ceil(left / scale),
        top: -Math.ceil(top / scale),
        right: 0,
        bottom: 0,
      };
      bounds.right = bounds.left + Math.ceil(width / scale) + 2;
      bounds.bottom = bounds.top + Math.ceil(height / scale) + 2;
      const columns = bounds.right - bounds.left,
        rows = bounds.bottom - bounds.top;
      if (backdrop.width !== columns || backdrop.height !== rows) {
        backdrop.width = columns;
        backdrop.height = rows;
      }
      drawMinimiBackground(backdropContext, look.background, bounds, tick);
      drawMinimiBackdropFocus(backdropContext, look.background, bounds);
      ctx.drawImage(
        backdrop,
        left + (bounds.left - sourceX) * scale,
        top + bounds.top * scale,
        columns * scale,
        rows * scale,
      );
      for (const [reach, color] of RIMS) {
        rimContext.globalCompositeOperation = "source-over";
        rimContext.clearRect(0, 0, rim.width, rim.height);
        for (let dy = -reach; dy <= reach; dy++)
          for (let dx = -reach; dx <= reach; dx++)
            if ((dx || dy) && Math.abs(dx) + Math.abs(dy) <= reach * 2 - 1)
              rimContext.drawImage(scene, dx, dy);
        rimContext.globalCompositeOperation = "source-in";
        rimContext.fillStyle = color;
        rimContext.fillRect(0, 0, rim.width, rim.height);
        drawScene(rim);
      }
      rimContext.globalCompositeOperation = "source-over";
    }
    drawScene(scene);
    frames++;
  };
  // The pet and backdrop move at a few frames a second while visible.
  const animated = () =>
    !disposed &&
    !reducedMotion() &&
    (hasMinimiBackground(look.background) ||
      (look.pet !== undefined && look.pet !== "mm-none"));
  const step = (time: number) => {
    loop = 0;
    if (!animated()) return;
    if (time - lastTick >= MINIMI_BACKGROUND_FRAME_MS) {
      lastTick = time;
      tick++;
      render();
    }
    loop = requestAnimationFrame(step);
  };
  const syncLoop = () => {
    if (animated()) {
      if (!loop) loop = requestAnimationFrame(step);
    } else if (loop) {
      cancelAnimationFrame(loop);
      loop = 0;
      tick = 0;
    }
  };
  const stop = () => {
    timers.forEach(clearTimeout);
    timers = [];
    if (blink) {
      blink = false;
      spriteDirty = true;
      render();
    }
  };
  const capture = () => {
    if (disposed) throw new Error("종료된 미니미입니다.");
    const output = document.createElement("canvas");
    output.width = 384;
    output.height = 512;
    const outputContext = output.getContext("2d", { alpha: true });
    if (!outputContext) throw new Error("미니미 이미지를 저장할 수 없습니다.");
    // Saved images keep the pet at rest and leave the backdrop out.
    drawMinimi(spriteContext, look);
    spriteDirty = true;
    paintScene(0);
    outputContext.imageSmoothingEnabled = false;
    // The figure stays at the same spot; its margin fits inside the image.
    outputContext.drawImage(
      scene,
      (384 - scene.width * 4) / 2,
      (512 - scene.height * 4) / 2,
      scene.width * 4,
      scene.height * 4,
    );
    return output.toDataURL("image/webp", 1);
  };
  const setLook = (candidate: Partial<AvatarLook>): AvatarApplyResult => {
    if (disposed) return { applied: false, reason: "disposed" };
    if (candidate.character && candidate.character !== character)
      return { applied: false, requiresReload: true };
    const unsupported = unsupportedKeys(candidate);
    if (unsupported.length) return { applied: false, unsupported };
    // A full look (with its character) replaces the optional keys it omits.
    look =
      candidate.character !== undefined
        ? { ...defaultAvatarLook(character), ...candidate, character }
        : { ...look, ...candidate };
    spriteDirty = true;
    stop();
    render();
    syncLoop();
    return { applied: true };
  };
  const animateOnce = (durationMs = 1200) => {
    stop();
    if (disposed || reducedMotion()) return;
    const duration = Math.max(150, Math.min(5000, durationMs));
    timers.push(
      setTimeout(
        () => {
          blink = true;
          spriteDirty = true;
          render();
        },
        Math.min(300, duration / 3),
      ),
    );
    timers.push(
      setTimeout(
        () => {
          blink = false;
          spriteDirty = true;
          render();
          timers = [];
        },
        Math.min(460, duration),
      ),
    );
  };
  const observer = new ResizeObserver(render);
  observer.observe(container);
  const dispose = () => {
    if (disposed) return;
    stop();
    disposed = true;
    if (loop) cancelAnimationFrame(loop);
    loop = 0;
    observer.disconnect();
    options.signal?.removeEventListener("abort", dispose);
    canvas.remove();
    sprite.width = sprite.height = 1;
    scene.width = scene.height = 1;
    backdrop.width = backdrop.height = 1;
  };
  options.signal?.addEventListener("abort", dispose, { once: true });
  render();
  syncLoop();
  return {
    modelKey: "westory-minimi-v2",
    character,
    get loaded() {
      return !disposed;
    },
    capabilities: {
      orbit: false,
      zoom: true,
      capture: true,
      wardrobe: true,
      colorways: true,
      wardrobeSlots: ["top", "bottom", "shoes", "accessory"],
      garmentShapes: true,
      appearance: true,
      skinTones: MINIMI_VALUES.skinTone,
      hairTones: MINIMI_VALUES.hairTone,
      hairStyles: MINIMI_VALUES.hairStyle,
      expressions: MINIMI_VALUES.expression,
      poses: MINIMI_VALUES.pose,
      faceShapes: MINIMI_VALUES.faceShape,
      accessories: MINIMI_VALUES.accessory,
    },
    get stats() {
      return {
        meshes: 0,
        triangles: 0,
        vertices: 0,
        drawCalls: 1,
        renderedTriangles: 0,
        geometries: 0,
        textures: 0,
        pixelRatio: 1,
        renderedFrames: frames,
      };
    },
    setLook,
    async prepareLook(candidate, preparation = {}) {
      if (disposed || options.signal?.aborted || preparation.signal?.aborted)
        throw abortError();
      const unsupported = unsupportedKeys(candidate);
      if (unsupported.length)
        throw new Error(`지원하지 않는 미니미 항목: ${unsupported.join(", ")}`);
    },
    setPose: (pose) => setLook({ pose }),
    rotate: () => {},
    zoom(direction) {
      zoom = Math.max(
        0.75,
        Math.min(
          2,
          zoom +
            (direction === "in"
              ? 0.25
              : direction === "out"
                ? -0.25
                : direction),
        ),
      );
      render();
    },
    resetView() {
      zoom = 1;
      face = false;
      render();
    },
    focusFace() {
      face = true;
      zoom = 1;
      render();
    },
    focusItem(slot) {
      face = [
        "hairStyle",
        "hairTone",
        "expression",
        "faceShape",
        "skinTone",
        "accessory",
      ].includes(slot);
      zoom = 1;
      render();
    },
    setAutoRotate() {},
    play: animateOnce,
    animateOnce,
    stop,
    capture,
    captureFrame: capture,
    dispose,
  };
}
