import { createHash } from "node:crypto";

import type {
  CaseResponseInboundEmailParser,
  ParsedCaseResponseInboundAttachment,
  ParsedCaseResponseInboundEmail,
} from "@artist-guild/domain";

export interface BoundedRfc822InboundEmailParserOptions {
  maxAttachments?: number;
  maxBodyCharacters?: number;
  maxDecodedAttachmentBytes?: number;
  maxMimeDepth?: number;
  maxParts?: number;
  maxRawMessageBytes?: number;
  maxTotalAttachmentBytes?: number;
}

interface MimePart {
  body: Uint8Array;
  headers: Map<string, string>;
}

interface ParsedLeaf {
  attachment?: ParsedCaseResponseInboundAttachment;
  html?: string;
  plain?: string;
}

export class BoundedRfc822InboundEmailParser
  implements CaseResponseInboundEmailParser
{
  private readonly maxAttachments: number;
  private readonly maxBodyCharacters: number;
  private readonly maxDecodedAttachmentBytes: number;
  private readonly maxMimeDepth: number;
  private readonly maxParts: number;
  private readonly maxRawMessageBytes: number;
  private readonly maxTotalAttachmentBytes: number;

  constructor(options: BoundedRfc822InboundEmailParserOptions = {}) {
    this.maxAttachments = bounded(options.maxAttachments, 10, 0, 50);
    this.maxBodyCharacters = bounded(
      options.maxBodyCharacters,
      20_000,
      1,
      100_000,
    );
    this.maxDecodedAttachmentBytes = bounded(
      options.maxDecodedAttachmentBytes,
      25 * 1024 * 1024,
      1,
      100 * 1024 * 1024,
    );
    this.maxMimeDepth = bounded(options.maxMimeDepth, 4, 1, 10);
    this.maxParts = bounded(options.maxParts, 50, 1, 200);
    this.maxRawMessageBytes = bounded(
      options.maxRawMessageBytes,
      30 * 1024 * 1024,
      1,
      100 * 1024 * 1024,
    );
    this.maxTotalAttachmentBytes = bounded(
      options.maxTotalAttachmentBytes,
      30 * 1024 * 1024,
      1,
      200 * 1024 * 1024,
    );
  }

  async parse(rawMessageBase64: string): Promise<ParsedCaseResponseInboundEmail> {
    const rawMessage = strictBase64(rawMessageBase64, "원본 메일");
    if (
      rawMessage.byteLength < 1 ||
      rawMessage.byteLength > this.maxRawMessageBytes
    ) {
      throw new Error(
        `원본 메일 크기는 1~${this.maxRawMessageBytes}바이트여야 합니다.`,
      );
    }
    const root = splitMessage(rawMessage);
    const from = parseMailbox(requiredHeader(root.headers, "from"));
    const subjectHeader = root.headers.get("subject");
    const leaves: ParsedLeaf[] = [];
    const counter = { parts: 0 };
    this.collectLeaves(root, 0, counter, leaves);

    const attachments = leaves.flatMap((leaf) =>
      leaf.attachment ? [leaf.attachment] : [],
    );
    if (attachments.length > this.maxAttachments) {
      throw new Error(`수신 메일 첨부는 최대 ${this.maxAttachments}개까지 허용됩니다.`);
    }
    const attachmentBytes = attachments.reduce(
      (sum, attachment) => sum + attachment.sizeBytes,
      0,
    );
    if (attachmentBytes > this.maxTotalAttachmentBytes) {
      throw new Error(
        `수신 메일 첨부 전체 크기는 ${this.maxTotalAttachmentBytes}바이트를 넘을 수 없습니다.`,
      );
    }

    const plain = leaves.find((leaf) => leaf.plain !== undefined)?.plain;
    const html = leaves.find((leaf) => leaf.html !== undefined)?.html;
    const bodySource = plain !== undefined
      ? "text_plain" as const
      : html !== undefined
        ? "html_sanitized" as const
        : "empty" as const;
    const fullBody = plain ?? (html !== undefined ? htmlToText(html) : "(본문 없음)");
    const bodyTruncated = fullBody.length > this.maxBodyCharacters;
    const body = bodyTruncated
      ? `${fullBody.slice(0, this.maxBodyCharacters - 16)}\n[본문 잘림]`
      : fullBody;

    return {
      attachments,
      body: requiredText(body, "수신 메일 본문", this.maxBodyCharacters),
      bodySource,
      bodyTruncated,
      rawMessage,
      rawMessageSha256: sha256(rawMessage),
      senderAddress: from.address,
      ...(from.name ? { senderName: from.name } : {}),
      ...(subjectHeader
        ? { subject: requiredText(decodeHeader(subjectHeader), "수신 메일 제목", 300) }
        : {}),
    };
  }

  private collectLeaves(
    part: MimePart,
    depth: number,
    counter: { parts: number },
    output: ParsedLeaf[],
  ): void {
    counter.parts += 1;
    if (counter.parts > this.maxParts) {
      throw new Error(`수신 메일 MIME part는 최대 ${this.maxParts}개까지 허용됩니다.`);
    }
    if (depth > this.maxMimeDepth) {
      throw new Error(`수신 메일 MIME 중첩은 최대 ${this.maxMimeDepth}단계까지 허용됩니다.`);
    }

    const contentType = parseParameterizedHeader(
      part.headers.get("content-type") ?? "text/plain; charset=utf-8",
    );
    if (contentType.value.startsWith("multipart/")) {
      const boundary = contentType.parameters.get("boundary");
      if (!boundary) throw new Error("multipart 수신 메일에 boundary가 없습니다.");
      for (const child of splitMultipart(part.body, boundary)) {
        this.collectLeaves(child, depth + 1, counter, output);
      }
      return;
    }

    const transferEncoding = (
      part.headers.get("content-transfer-encoding") ?? "7bit"
    ).trim().toLowerCase();
    const decodedBody = decodeTransfer(part.body, transferEncoding);
    const disposition = parseParameterizedHeader(
      part.headers.get("content-disposition") ?? "",
    );
    const rawFileName =
      disposition.parameters.get("filename") ??
      contentType.parameters.get("name");
    const isAttachment =
      disposition.value === "attachment" ||
      Boolean(rawFileName) ||
      (!contentType.value.startsWith("text/") &&
        contentType.value !== "message/rfc822");

    if (isAttachment) {
      if (decodedBody.byteLength > this.maxDecodedAttachmentBytes) {
        throw new Error(
          `수신 메일 첨부 하나는 ${this.maxDecodedAttachmentBytes}바이트를 넘을 수 없습니다.`,
        );
      }
      const fileName = requiredText(
        decodeHeader(rawFileName ?? "attachment.bin"),
        "수신 메일 첨부 파일명",
        255,
      );
      output.push({
        attachment: {
          body: decodedBody,
          contentType: normalizedContentType(contentType.value),
          fileName,
          sha256: sha256(decodedBody),
          sizeBytes: decodedBody.byteLength,
        },
      });
      return;
    }

    if (contentType.value === "text/plain") {
      output.push({ plain: decodeText(decodedBody, contentType.parameters.get("charset")) });
    } else if (contentType.value === "text/html") {
      output.push({ html: decodeText(decodedBody, contentType.parameters.get("charset")) });
    }
  }
}

function splitMessage(bytes: Uint8Array): MimePart {
  const separator = findHeaderSeparator(bytes);
  if (!separator) throw new Error("수신 메일 header 경계를 찾을 수 없습니다.");
  if (separator.index > 64 * 1024) {
    throw new Error("수신 메일 header가 너무 큽니다.");
  }
  return {
    body: bytes.slice(separator.index + separator.length),
    headers: parseHeaders(bytes.slice(0, separator.index)),
  };
}

function findHeaderSeparator(bytes: Uint8Array): { index: number; length: number } | null {
  const text = Buffer.from(bytes).toString("latin1");
  const crlf = text.indexOf("\r\n\r\n");
  const lf = text.indexOf("\n\n");
  if (crlf >= 0 && (lf < 0 || crlf <= lf)) return { index: crlf, length: 4 };
  return lf >= 0 ? { index: lf, length: 2 } : null;
}

function parseHeaders(bytes: Uint8Array): Map<string, string> {
  const rawLines = Buffer.from(bytes).toString("latin1").split(/\r?\n/u);
  if (rawLines.length > 1_000) throw new Error("수신 메일 header 줄이 너무 많습니다.");
  const unfolded: string[] = [];
  for (const line of rawLines) {
    if (/^[ \t]/u.test(line)) {
      if (unfolded.length === 0) throw new Error("수신 메일 접힘 header가 올바르지 않습니다.");
      unfolded[unfolded.length - 1] += ` ${line.trim()}`;
    } else {
      unfolded.push(line);
    }
  }
  const headers = new Map<string, string>();
  for (const line of unfolded) {
    const separator = line.indexOf(":");
    if (separator < 1) throw new Error("수신 메일 header 형식이 올바르지 않습니다.");
    const name = line.slice(0, separator).trim().toLowerCase();
    if (!/^[a-z0-9-]{1,100}$/u.test(name)) {
      throw new Error("수신 메일 header 이름이 올바르지 않습니다.");
    }
    const value = line.slice(separator + 1).trim();
    const existing = headers.get(name);
    headers.set(name, existing ? `${existing}, ${value}` : value);
  }
  return headers;
}

function splitMultipart(body: Uint8Array, boundary: string): MimePart[] {
  if (
    !boundary ||
    boundary.length > 200 ||
    /[^\x20-\x7e]/u.test(boundary)
  ) {
    throw new Error("수신 메일 MIME boundary가 올바르지 않습니다.");
  }
  const source = Buffer.from(body).toString("latin1");
  const delimiter = new RegExp(
    `(?:^|\\r\\n|\\n)--${escapeRegularExpression(boundary)}(--)?[ \\t]*(?:\\r\\n|\\n|$)`,
    "g",
  );
  const parts: MimePart[] = [];
  let closed = false;
  let partStart: number | null = null;
  for (const match of source.matchAll(delimiter)) {
    if (partStart !== null) {
      const segment = source.slice(partStart, match.index);
      if (segment) {
        parts.push(splitMessage(Buffer.from(segment, "latin1")));
      }
    }
    if (match[1] === "--") {
      closed = true;
      break;
    }
    partStart = match.index + match[0].length;
  }
  if (!closed || parts.length === 0) {
    throw new Error("수신 메일 multipart 경계가 완전하지 않습니다.");
  }
  return parts;
}

function escapeRegularExpression(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function parseParameterizedHeader(raw: string): {
  parameters: Map<string, string>;
  value: string;
} {
  const pieces = splitHeaderParameters(raw);
  const value = (pieces.shift() ?? "").trim().toLowerCase();
  const parameters = new Map<string, string>();
  for (const piece of pieces) {
    const equals = piece.indexOf("=");
    if (equals < 1) continue;
    const name = piece.slice(0, equals).trim().toLowerCase();
    let parameter = piece.slice(equals + 1).trim();
    if (parameter.startsWith('"') && parameter.endsWith('"')) {
      parameter = parameter.slice(1, -1).replace(/\\(["\\])/gu, "$1");
    }
    if (name.endsWith("*")) {
      const encoded = parameter.split("''", 2)[1];
      if (encoded !== undefined) {
        try { parameter = decodeURIComponent(encoded); } catch { throw new Error("수신 메일 확장 parameter가 올바르지 않습니다."); }
      }
    }
    parameters.set(name.replace(/\*$/u, ""), parameter);
  }
  return { parameters, value };
}

function splitHeaderParameters(raw: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quoted = false;
  let escaped = false;
  for (const character of raw) {
    if (escaped) {
      current += character;
      escaped = false;
    } else if (character === "\\" && quoted) {
      current += character;
      escaped = true;
    } else if (character === '"') {
      current += character;
      quoted = !quoted;
    } else if (character === ";" && !quoted) {
      parts.push(current);
      current = "";
    } else {
      current += character;
    }
  }
  if (quoted) throw new Error("수신 메일 MIME parameter 인용이 닫히지 않았습니다.");
  parts.push(current);
  return parts;
}

function decodeTransfer(bytes: Uint8Array, encoding: string): Uint8Array {
  if (encoding === "base64") {
    return strictBase64(Buffer.from(bytes).toString("ascii").replace(/\s/gu, ""), "MIME part");
  }
  if (encoding === "quoted-printable") {
    const input = Buffer.from(bytes).toString("latin1").replace(/=\r?\n/gu, "");
    const output: number[] = [];
    for (let index = 0; index < input.length; index += 1) {
      if (input[index] === "=") {
        const hex = input.slice(index + 1, index + 3);
        if (!/^[0-9A-Fa-f]{2}$/u.test(hex)) throw new Error("quoted-printable 본문이 올바르지 않습니다.");
        output.push(Number.parseInt(hex, 16));
        index += 2;
      } else {
        output.push(input.charCodeAt(index));
      }
    }
    return Uint8Array.from(output);
  }
  if (["7bit", "8bit", "binary", ""].includes(encoding)) return Uint8Array.from(bytes);
  throw new Error("지원하지 않는 MIME transfer encoding입니다.");
}

function strictBase64(value: string, label: string): Uint8Array {
  const normalized = value.trim();
  if (
    !normalized ||
    normalized.length % 4 !== 0 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(normalized)
  ) {
    throw new Error(`${label} base64가 올바르지 않습니다.`);
  }
  const decoded = Buffer.from(normalized, "base64");
  if (decoded.toString("base64") !== normalized) {
    throw new Error(`${label} base64가 canonical 형식이 아닙니다.`);
  }
  return Uint8Array.from(decoded);
}

function decodeText(bytes: Uint8Array, rawCharset: string | undefined): string {
  const charset = rawCharset?.trim().toLowerCase() ?? "utf-8";
  if (["utf-8", "utf8", "us-ascii", "ascii"].includes(charset)) {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim();
  }
  if (["iso-8859-1", "latin1", "windows-1252"].includes(charset)) {
    return Buffer.from(bytes).toString("latin1").trim();
  }
  throw new Error(`지원하지 않는 수신 메일 charset입니다: ${charset}`);
}

function decodeHeader(value: string): string {
  return value.replace(
    /=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/gu,
    (_match, charset: string, encoding: string, payload: string) => {
      const bytes = encoding.toLowerCase() === "b"
        ? strictBase64(payload, "RFC 2047 header")
        : decodeTransfer(
            Buffer.from(payload.replaceAll("_", " "), "latin1"),
            "quoted-printable",
          );
      return decodeText(bytes, charset);
    },
  ).trim();
}

function parseMailbox(raw: string): { address: string; name?: string } {
  const decoded = decodeHeader(raw).trim();
  const match = /^(.*)<([^<>]+)>$/u.exec(decoded);
  const address = requiredText((match?.[2] ?? decoded).trim(), "수신 메일 발신 주소", 500);
  if (
    !/^[^\s<>@]+@[^\s<>@]+$/u.test(address) ||
    /[\u0000-\u001f\u007f]/u.test(address)
  ) {
    throw new Error("수신 메일 발신 주소가 올바르지 않습니다.");
  }
  const rawName = match?.[1]?.trim().replace(/^"|"$/gu, "");
  return {
    address,
    ...(rawName ? { name: requiredText(rawName, "수신 메일 발신자 이름", 300) } : {}),
  };
}

function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/giu, " ")
    .replace(/<br\s*\/?\s*>/giu, "\n")
    .replace(/<\/p\s*>/giu, "\n")
    .replace(/<[^>]+>/gu, " ")
    .replace(/&nbsp;/giu, " ")
    .replace(/&lt;/giu, "<")
    .replace(/&gt;/giu, ">")
    .replace(/&amp;/giu, "&")
    .replace(/&quot;/giu, '"')
    .replace(/&#39;/giu, "'")
    .replace(/[ \t]+/gu, " ")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

function normalizedContentType(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (!/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/u.test(normalized)) {
    return "application/octet-stream";
  }
  return normalized;
}

function requiredHeader(headers: Map<string, string>, name: string): string {
  const value = headers.get(name);
  if (!value) throw new Error(`수신 메일 ${name} header가 필요합니다.`);
  return value;
}

function requiredText(value: string, label: string, maximum: number): string {
  const normalized = value.trim();
  if (
    !normalized ||
    normalized.length > maximum ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(normalized)
  ) {
    throw new Error(`${label}이 올바르지 않습니다.`);
  }
  return normalized;
}

function sha256(value: Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function bounded(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const result = value ?? fallback;
  if (!Number.isSafeInteger(result) || result < minimum || result > maximum) {
    throw new Error("수신 메일 parser 제한값이 올바르지 않습니다.");
  }
  return result;
}
