import { useEffect, useRef, type RefObject } from "react";
import { AVATAR_NONE } from "./catalog";

/**
 * Saved thumbnails leave the backdrop out (minimi/engine `capture`): the
 * 88×120 scene (the 80×112 figure with 4 px of margin) is drawn 4× into a
 * 384×512 image, centred, so the image is a 96×128 sprite-pixel grid with the
 * figure's origin 8 sprite pixels in. The backdrop is painted on that grid.
 */
const THUMBNAIL_WIDTH = 384;
const THUMBNAIL_HEIGHT = 512;
const UNIT = 4;
const COLUMNS = THUMBNAIL_WIDTH / UNIT;
const ROWS = THUMBNAIL_HEIGHT / UNIT;
const ORIGIN = 8;
/** The studio stage's rims around a figure on a backdrop (minimi/engine RIMS). */
const RIMS: ReadonlyArray<readonly [number, string]> = [
  [2, "rgba(17, 24, 52, 0.38)"],
  [1, "#ffffff"],
];

/**
 * A still of the avatar's backdrop behind a saved thumbnail shown with
 * `object-fit: contain` filling its positioned parent. Draws nothing for no
 * backdrop or an unknown one; the scene code loads only when one is worn.
 */
export default function AvatarThumbnailBackdrop({
  background,
  image,
  className,
}: {
  background?: string;
  image: RefObject<HTMLImageElement | null>;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const worn = Boolean(background && background !== AVATAR_NONE);

  useEffect(() => {
    const canvas = canvasRef.current;
    const frame = canvas?.parentElement;
    if (!worn || !canvas || !frame || !background) return;
    let cancelled = false;
    let release = () => {};
    void import("./minimi/backgrounds")
      .then(
        ({
          drawMinimiBackdropFocus,
          drawMinimiBackground,
          hasMinimiBackground,
        }) => {
          if (cancelled || !hasMinimiBackground(background)) return;
          const ctx = canvas.getContext("2d", { alpha: true });
          const scene = document.createElement("canvas");
          const sceneContext = scene.getContext("2d", { alpha: true });
          const figure = document.createElement("canvas");
          figure.width = COLUMNS;
          figure.height = ROWS;
          const figureContext = figure.getContext("2d", { alpha: true });
          const rim = document.createElement("canvas");
          rim.width = COLUMNS;
          rim.height = ROWS;
          const rimContext = rim.getContext("2d", { alpha: true });
          if (!ctx || !sceneContext || !figureContext || !rimContext) return;
          const paint = () => {
            const box = frame.getBoundingClientRect();
            if (!box.width || !box.height) return;
            const ratio = Math.min(window.devicePixelRatio || 1, 2);
            const width = Math.max(1, Math.round(box.width * ratio));
            const height = Math.max(1, Math.round(box.height * ratio));
            if (canvas.width !== width || canvas.height !== height) {
              canvas.width = width;
              canvas.height = height;
            }
            ctx.clearRect(0, 0, width, height);
            ctx.imageSmoothingEnabled = false;
            // Where `object-fit: contain` places the thumbnail, in device pixels.
            const fit = Math.min(
              width / THUMBNAIL_WIDTH,
              height / THUMBNAIL_HEIGHT,
            );
            const unit = UNIT * fit;
            const imageLeft = (width - THUMBNAIL_WIDTH * fit) / 2;
            const imageTop = (height - THUMBNAIL_HEIGHT * fit) / 2;
            const originX = imageLeft + ORIGIN * unit;
            const originY = imageTop + ORIGIN * unit;
            // The backdrop shares the thumbnail's pixel grid and fills the frame.
            const bounds = {
              left: -Math.ceil(originX / unit),
              top: -Math.ceil(originY / unit),
              right: 0,
              bottom: 0,
            };
            bounds.right = bounds.left + Math.ceil(width / unit) + 2;
            bounds.bottom = bounds.top + Math.ceil(height / unit) + 2;
            const columns = bounds.right - bounds.left;
            const rows = bounds.bottom - bounds.top;
            if (scene.width !== columns || scene.height !== rows) {
              scene.width = columns;
              scene.height = rows;
            }
            drawMinimiBackground(sceneContext, background, bounds);
            drawMinimiBackdropFocus(sceneContext, background, bounds);
            ctx.drawImage(
              scene,
              originX + bounds.left * unit,
              originY + bounds.top * unit,
              columns * unit,
              rows * unit,
            );
            const source = image.current;
            if (
              !source?.complete ||
              source.naturalWidth !== THUMBNAIL_WIDTH ||
              source.naturalHeight !== THUMBNAIL_HEIGHT
            )
              return;
            // Trace the figure as the studio does, so clothes in scenery colours stand apart.
            figureContext.clearRect(0, 0, COLUMNS, ROWS);
            figureContext.imageSmoothingEnabled = false;
            figureContext.drawImage(source, 0, 0, COLUMNS, ROWS);
            for (const [reach, color] of RIMS) {
              rimContext.globalCompositeOperation = "source-over";
              rimContext.clearRect(0, 0, COLUMNS, ROWS);
              for (let dy = -reach; dy <= reach; dy++)
                for (let dx = -reach; dx <= reach; dx++)
                  if (
                    (dx || dy) &&
                    Math.abs(dx) + Math.abs(dy) <= reach * 2 - 1
                  )
                    rimContext.drawImage(figure, dx, dy);
              rimContext.globalCompositeOperation = "source-in";
              rimContext.fillStyle = color;
              rimContext.fillRect(0, 0, COLUMNS, ROWS);
              ctx.drawImage(
                rim,
                imageLeft,
                imageTop,
                COLUMNS * unit,
                ROWS * unit,
              );
            }
            rimContext.globalCompositeOperation = "source-over";
          };
          const observer = new ResizeObserver(paint);
          observer.observe(frame);
          const source = image.current;
          source?.addEventListener("load", paint);
          paint();
          release = () => {
            observer.disconnect();
            source?.removeEventListener("load", paint);
            canvas.width = canvas.height = 1;
            scene.width = scene.height = 1;
          };
        },
      )
      .catch((error) => {
        console.warn("Failed to draw the avatar backdrop:", error);
      });
    return () => {
      cancelled = true;
      release();
    };
  }, [worn, background, image]);

  if (!worn) return null;
  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
