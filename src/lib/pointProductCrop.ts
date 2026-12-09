export interface ProductImageCrop {
  zoom: number;
  x: number;
  y: number;
}

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.min(maximum, Math.max(minimum, value));

/** 상품 사진 틀: 세로형 4:5(가로 ÷ 세로). 상점 카드·상세 화면이 같은 비율을 쓴다. */
export const PRODUCT_IMAGE_ASPECT = 4 / 5;
/** 저장하는 사진의 최대 세로 길이(가로는 960). */
export const PRODUCT_IMAGE_MAX_HEIGHT = 1200;

// x/y describe the available travel: 0 is the start, 0.5 the center, 1 the end.
export const getProductCropRect = (
  width: number,
  height: number,
  crop: ProductImageCrop,
): { x: number; y: number; width: number; height: number } => {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 1 ||
    height < 1
  )
    throw new Error("상품 이미지 크기가 올바르지 않습니다.");
  if (
    !crop ||
    !Number.isFinite(crop.zoom) ||
    !Number.isFinite(crop.x) ||
    !Number.isFinite(crop.y)
  )
    throw new Error("이미지 자르기 위치가 올바르지 않습니다.");

  // The largest 4:5 frame inside the photo, then narrowed by the zoom.
  const zoom = clamp(crop.zoom, 1, 3);
  const fitHeight = Math.min(height, width / PRODUCT_IMAGE_ASPECT);
  const frameHeight = Math.max(1, fitHeight / zoom);
  const frameWidth = Math.min(
    width,
    Math.max(1, frameHeight * PRODUCT_IMAGE_ASPECT),
  );
  return {
    x: (width - frameWidth) * clamp(crop.x, 0, 1),
    y: (height - frameHeight) * clamp(crop.y, 0, 1),
    width: frameWidth,
    height: frameHeight,
  };
};

export const getProductCropOutputSize = (rectangle: { height: number }) => {
  const height = Math.max(
    1,
    Math.floor(Math.min(rectangle.height, PRODUCT_IMAGE_MAX_HEIGHT)),
  );
  return {
    width: Math.max(1, Math.round(height * PRODUCT_IMAGE_ASPECT)),
    height,
  };
};

export const cropProductImage = async (
  file: File,
  crop: ProductImageCrop,
): Promise<File> => {
  if (!file.type.startsWith("image/") || file.size > 20 * 1024 * 1024)
    throw new Error("20MB 이하의 이미지 파일을 선택해 주세요.");

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new Error("상품 이미지를 읽지 못했습니다.");
    }
    if (image.naturalWidth * image.naturalHeight > 40_000_000)
      throw new Error("이미지 해상도를 4천만 화소 이하로 줄여 주세요.");

    const rectangle = getProductCropRect(
      image.naturalWidth,
      image.naturalHeight,
      crop,
    );
    const output = getProductCropOutputSize(rectangle);
    const canvas = document.createElement("canvas");
    canvas.width = output.width;
    canvas.height = output.height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("이미지를 준비하지 못했습니다.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, output.width, output.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(
      image,
      rectangle.x,
      rectangle.y,
      rectangle.width,
      rectangle.height,
      0,
      0,
      output.width,
      output.height,
    );
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) =>
          result
            ? resolve(result)
            : reject(new Error("상품 이미지를 저장하지 못했습니다.")),
        "image/png",
      );
    });
    const name = file.name.replace(/\.[^/.]+$/, "") || "product";
    return new File([blob], `${name}-cropped.png`, { type: "image/png" });
  } finally {
    URL.revokeObjectURL(url);
  }
};
