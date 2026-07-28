const PNG_SIGNATURE = [
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
] as const;
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff] as const;
const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d] as const;
const TIFF_LITTLE_ENDIAN_SIGNATURE = [0x49, 0x49, 0x2a, 0x00] as const;
const TIFF_BIG_ENDIAN_SIGNATURE = [0x4d, 0x4d, 0x00, 0x2a] as const;
const PSD_SIGNATURE = [0x38, 0x42, 0x50, 0x53] as const;
const RIFF_SIGNATURE = [0x52, 0x49, 0x46, 0x46] as const;
const WEBP_SIGNATURE = [0x57, 0x45, 0x42, 0x50] as const;

export type DetectedVaultContentType =
  | "application/pdf"
  | "image/jpeg"
  | "image/png"
  | "image/tiff"
  | "image/vnd.adobe.photoshop"
  | "image/webp";

export function detectVaultContentType(
  headBytes: Uint8Array,
): DetectedVaultContentType | null {
  if (startsWith(headBytes, PNG_SIGNATURE)) {
    return "image/png";
  }

  if (startsWith(headBytes, JPEG_SIGNATURE)) {
    return "image/jpeg";
  }

  if (startsWith(headBytes, PDF_SIGNATURE)) {
    return "application/pdf";
  }

  if (
    startsWith(headBytes, TIFF_LITTLE_ENDIAN_SIGNATURE) ||
    startsWith(headBytes, TIFF_BIG_ENDIAN_SIGNATURE)
  ) {
    return "image/tiff";
  }

  if (
    startsWith(headBytes, PSD_SIGNATURE) &&
    (matchesAt(headBytes, 4, [0x00, 0x01]) ||
      matchesAt(headBytes, 4, [0x00, 0x02]))
  ) {
    return "image/vnd.adobe.photoshop";
  }

  if (
    startsWith(headBytes, RIFF_SIGNATURE) &&
    matchesAt(headBytes, 8, WEBP_SIGNATURE)
  ) {
    return "image/webp";
  }

  return null;
}

function startsWith(
  value: Uint8Array,
  prefix: readonly number[],
): boolean {
  return matchesAt(value, 0, prefix);
}

function matchesAt(
  value: Uint8Array,
  offset: number,
  expected: readonly number[],
): boolean {
  if (value.byteLength < offset + expected.length) {
    return false;
  }

  return expected.every(
    (byte, index) => value[offset + index] === byte,
  );
}
