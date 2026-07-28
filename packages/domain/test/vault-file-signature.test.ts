import { describe, expect, it } from "vitest";

import { detectVaultContentType } from "../src/index.js";

const signatures = [
  {
    bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    label: "PNG",
    type: "image/png",
  },
  {
    bytes: [0xff, 0xd8, 0xff, 0xe0],
    label: "JPEG",
    type: "image/jpeg",
  },
  {
    bytes: [...Buffer.from("%PDF-1.7")],
    label: "PDF",
    type: "application/pdf",
  },
  {
    bytes: [0x49, 0x49, 0x2a, 0x00],
    label: "little-endian TIFF",
    type: "image/tiff",
  },
  {
    bytes: [0x4d, 0x4d, 0x00, 0x2a],
    label: "big-endian TIFF",
    type: "image/tiff",
  },
  {
    bytes: [0x38, 0x42, 0x50, 0x53, 0x00, 0x01],
    label: "PSD",
    type: "image/vnd.adobe.photoshop",
  },
  {
    bytes: [
      0x52, 0x49, 0x46, 0x46, 0x08, 0x00, 0x00, 0x00, 0x57,
      0x45, 0x42, 0x50,
    ],
    label: "WebP",
    type: "image/webp",
  },
] as const;

describe("detectVaultContentType", () => {
  it.each(signatures)("detects $label", ({ bytes, type }) => {
    expect(detectVaultContentType(Uint8Array.from(bytes))).toBe(type);
  });

  it("returns null for unsupported or truncated signatures", () => {
    expect(
      detectVaultContentType(Uint8Array.from([0x89, 0x50, 0x4e])),
    ).toBeNull();
    expect(
      detectVaultContentType(Uint8Array.from(Buffer.from("plain text"))),
    ).toBeNull();
  });
});
