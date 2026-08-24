export const VAULT_ACCEPTED_CONTENT_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/tiff",
  "image/vnd.adobe.photoshop",
  "image/webp",
] as const;

export const MAX_VAULT_FILE_SIZE_BYTES = 100 * 1024 * 1024;

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
}

export function resolveVaultUploadUrl(targetUrl: string): string {
  if (targetUrl.startsWith("/") && !targetUrl.startsWith("//")) {
    return `/backend${targetUrl}`;
  }
  const parsed = new URL(targetUrl);
  const localDevelopmentTarget =
    parsed.protocol === "http:" &&
    (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
  if (parsed.protocol !== "https:" && !localDevelopmentTarget) {
    throw new Error("안전한 HTTPS 업로드 주소가 필요합니다.");
  }
  return targetUrl;
}

export function vaultContentType(file: Pick<File, "name" | "type">): string {
  const normalized = file.type.split(";", 1)[0]?.trim().toLowerCase();
  if (normalized && VAULT_ACCEPTED_CONTENT_TYPES.includes(
    normalized as (typeof VAULT_ACCEPTED_CONTENT_TYPES)[number],
  )) {
    return normalized;
  }
  const extension = file.name.toLowerCase().split(".").pop();
  const inferred = {
    jpeg: "image/jpeg",
    jpg: "image/jpeg",
    pdf: "application/pdf",
    png: "image/png",
    psd: "image/vnd.adobe.photoshop",
    tif: "image/tiff",
    tiff: "image/tiff",
    webp: "image/webp",
  }[extension ?? ""];
  if (!inferred) throw new Error("PDF, JPEG, PNG, WebP, TIFF, PSD만 업로드할 수 있습니다.");
  return inferred;
}
