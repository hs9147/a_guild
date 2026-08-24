import { describe, expect, it } from "vitest";

import {
  resolveVaultUploadUrl,
  sha256Hex,
  vaultContentType,
} from "../app/vault-upload";

describe("Vault browser upload helpers", () => {
  it("hashes the exact browser bytes and maps relative upload targets", async () => {
    const bytes = new TextEncoder().encode("abc");
    await expect(sha256Hex(bytes.buffer)).resolves.toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(resolveVaultUploadUrl("/v1/vault/uploads/file-1/content"))
      .toBe("/backend/v1/vault/uploads/file-1/content");
    expect(resolveVaultUploadUrl("https://uploads.example.test/file-1"))
      .toBe("https://uploads.example.test/file-1");
    expect(() => resolveVaultUploadUrl("//uploads.example.test/file-1"))
      .toThrow();
    expect(() => resolveVaultUploadUrl("http://uploads.example.test/file-1"))
      .toThrow(/HTTPS/u);
  });

  it("accepts supported MIME or infers it from a known extension", () => {
    expect(vaultContentType({ name: "work.bin", type: "image/png" }))
      .toBe("image/png");
    expect(vaultContentType({ name: "work.psd", type: "" }))
      .toBe("image/vnd.adobe.photoshop");
    expect(() => vaultContentType({ name: "work.exe", type: "" }))
      .toThrow(/PDF, JPEG/u);
  });
});
