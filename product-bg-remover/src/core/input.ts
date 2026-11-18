// File validation before decoding. Decoding itself happens in main.ts with createImageBitmap.

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_PIXELS = 16_000_000;
export const WORK_MAX_SIDE = 1200;

export type SniffedType = 'image/png' | 'image/jpeg' | 'image/webp' | null;

/** Identify the real image format from magic bytes (the extension or MIME label may lie). */
export function sniffImageType(head: Uint8Array): SniffedType {
  if (head.length >= 8 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47 &&
      head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a) return 'image/png';
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head.length >= 12 && head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
      head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50) return 'image/webp';
  return null;
}

/** Checks that need only the size and first bytes. Returns a Korean error message or null. */
export function precheckFile(size: number, head: Uint8Array): string | null {
  if (size === 0) return '빈 파일입니다. 다른 사진을 선택해 주세요.';
  if (size > MAX_FILE_BYTES) {
    return `파일이 너무 큽니다 (${(size / 1048576).toFixed(1)} MB). 15 MB 이하의 사진을 사용해 주세요.`;
  }
  if (!sniffImageType(head)) return 'JPG, PNG, WebP 이미지가 아닙니다. 확장자만 바꾼 파일은 열 수 없습니다.';
  return null;
}

export function checkDecodedSize(w: number, h: number): string | null {
  if (w < 16 || h < 16) return `이미지가 너무 작습니다 (${w}×${h}). 가로·세로 16 px 이상이어야 합니다.`;
  if (w * h > MAX_PIXELS) return `픽셀 수가 너무 많습니다 (${w}×${h}). 1600만 픽셀 이하로 줄여 주세요.`;
  return null;
}
