import { createCanvas } from "@napi-rs/canvas";
import type {
  VaultDerivativeTransformer,
  VaultDerivativeTransformResult,
} from "@artist-guild/domain";
import {
  AnnotationMode,
  getDocument,
  VerbosityLevel,
  type PDFDocumentLoadingTask,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import sharp from "sharp";

export interface PdfDerivativeTransformerOptions {
  maxDimension?: number;
  maxEmbeddedImagePixels?: number;
  maxInputBytes?: number;
  maxOutputBytes?: number;
  maxPageDimension?: number;
  maxPages?: number;
  maxRenderPixels?: number;
  renderScale?: number;
  timeoutMs?: number;
  webpQuality?: number;
}

const PDF_CONTENT_TYPE = "application/pdf";

export class PdfDerivativeTransformer
  implements VaultDerivativeTransformer
{
  private readonly maxDimension: number;
  private readonly maxEmbeddedImagePixels: number;
  private readonly maxInputBytes: number;
  private readonly maxOutputBytes: number;
  private readonly maxPageDimension: number;
  private readonly maxPages: number;
  private readonly maxRenderPixels: number;
  private readonly renderScale: number;
  private readonly timeoutMs: number;
  private readonly webpQuality: number;

  constructor(options: PdfDerivativeTransformerOptions = {}) {
    this.maxDimension = positiveInteger(
      options.maxDimension,
      2_048,
      "PDF 파생본 최대 한 변",
    );
    this.maxEmbeddedImagePixels = positiveInteger(
      options.maxEmbeddedImagePixels,
      100_000_000,
      "PDF embedded image 최대 픽셀",
    );
    this.maxInputBytes = positiveInteger(
      options.maxInputBytes,
      100 * 1024 * 1024,
      "PDF 파생본 입력 크기",
    );
    this.maxOutputBytes = positiveInteger(
      options.maxOutputBytes,
      16 * 1024 * 1024,
      "PDF 파생본 출력 크기",
    );
    this.maxPageDimension = positiveInteger(
      options.maxPageDimension,
      20_000,
      "PDF 파생본 page 최대 한 변",
    );
    this.maxPages = positiveInteger(
      options.maxPages,
      500,
      "PDF 파생본 최대 page 수",
    );
    this.maxRenderPixels = positiveInteger(
      options.maxRenderPixels,
      16_777_216,
      "PDF 파생본 render 픽셀",
    );
    this.renderScale = positiveNumber(
      options.renderScale,
      2,
      "PDF 파생본 render 배율",
    );
    this.timeoutMs = positiveInteger(
      options.timeoutMs,
      30_000,
      "PDF 파생본 처리 timeout",
    );
    this.webpQuality = integerInRange(
      options.webpQuality,
      82,
      1,
      100,
      "PDF 파생본 WebP quality",
    );
  }

  supports(contentType: string): boolean {
    return normalizeContentType(contentType) === PDF_CONTENT_TYPE;
  }

  async transform(
    contentType: string,
    source: AsyncIterable<Uint8Array>,
  ): Promise<VaultDerivativeTransformResult> {
    if (!this.supports(contentType)) {
      throw new Error(
        "PDF 파생본 변환기가 지원하지 않는 Content-Type입니다.",
      );
    }

    const input = await readBounded(source, this.maxInputBytes);
    return this.renderFirstPage(input);
  }

  private async renderFirstPage(
    input: Uint8Array,
  ): Promise<VaultDerivativeTransformResult> {
    let loadingTask: PDFDocumentLoadingTask | undefined;
    let timeout: NodeJS.Timeout | undefined;

    try {
      const operation = (async () => {
        loadingTask = getDocument({
          canvasMaxAreaInBytes: this.maxRenderPixels * 4,
          data: Uint8Array.from(input),
          disableAutoFetch: true,
          disableFontFace: true,
          disableRange: true,
          disableStream: true,
          enableXfa: false,
          isImageDecoderSupported: false,
          isOffscreenCanvasSupported: false,
          maxImageSize: this.maxEmbeddedImagePixels,
          stopAtErrors: true,
          useSystemFonts: false,
          useWasm: false,
          useWorkerFetch: false,
          verbosity: VerbosityLevel.ERRORS,
        });
        const document = await loadingTask.promise;

        if (
          !Number.isSafeInteger(document.numPages) ||
          document.numPages < 1 ||
          document.numPages > this.maxPages ||
          document.isPureXfa
        ) {
          throw new Error("PDF 첫 페이지를 렌더링할 수 없습니다.");
        }

        const page = await document.getPage(1);
        const initialViewport = page.getViewport({ scale: 1 });
        const initialLargestDimension = Math.max(
          initialViewport.width,
          initialViewport.height,
        );

        if (
          initialViewport.width > this.maxPageDimension ||
          initialViewport.height > this.maxPageDimension ||
          !Number.isFinite(initialLargestDimension) ||
          initialLargestDimension <= 0
        ) {
          throw new Error("PDF 첫 페이지 크기가 올바르지 않습니다.");
        }

        const scale = Math.min(
          this.renderScale,
          this.maxDimension / initialLargestDimension,
        );
        const viewport = page.getViewport({ scale });
        const width = Math.max(1, Math.ceil(viewport.width));
        const height = Math.max(1, Math.ceil(viewport.height));
        const renderPixels = width * height;

        if (
          !Number.isSafeInteger(renderPixels) ||
          renderPixels > this.maxRenderPixels
        ) {
          throw new Error(
            "PDF 첫 페이지 render 픽셀 제한을 초과했습니다.",
          );
        }

        const canvas = createCanvas(width, height);

        try {
          await page.render({
            annotationMode: AnnotationMode.DISABLE,
            background: "#FFFFFF",
            canvas: canvas as never,
            intent: "display",
            viewport,
          }).promise;
          const renderedPng = await canvas.encode("png");
          const output = await sharp(renderedPng, {
            animated: false,
            failOn: "error",
            limitInputPixels: this.maxRenderPixels,
            pages: 1,
            sequentialRead: true,
          })
            .webp({
              alphaQuality: 90,
              effort: 4,
              quality: this.webpQuality,
            })
            .toBuffer();

          if (
            output.byteLength === 0 ||
            output.byteLength > this.maxOutputBytes
          ) {
            throw new Error(
              "PDF 파생본 출력 크기 제한을 초과했습니다.",
            );
          }

          return {
            body: Uint8Array.from(output),
            contentType: "image/webp",
            height,
            processor: "pdfjs-webp-v1",
            width,
          };
        } finally {
          page.cleanup();
          canvas.width = 0;
          canvas.height = 0;
        }
      })();
      const timeoutFailure = new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => {
          reject(new Error("PDF 파생본 처리 시간이 초과했습니다."));
        }, this.timeoutMs);
        timeout.unref();
      });

      return await Promise.race([operation, timeoutFailure]);
    } finally {
      if (timeout) {
        clearTimeout(timeout);
      }

      await loadingTask?.destroy().catch(() => undefined);
    }
  }
}

async function readBounded(
  source: AsyncIterable<Uint8Array>,
  maxBytes: number,
): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of source) {
    totalBytes += chunk.byteLength;

    if (totalBytes > maxBytes) {
      throw new Error("PDF 파생본 입력 크기 제한을 초과했습니다.");
    }

    chunks.push(
      Buffer.from(
        chunk.buffer,
        chunk.byteOffset,
        chunk.byteLength,
      ),
    );
  }

  if (totalBytes === 0) {
    throw new Error("PDF 파생본 입력이 비어 있습니다.");
  }

  return Uint8Array.from(Buffer.concat(chunks, totalBytes));
}

function normalizeContentType(value: string): string {
  return value.split(";", 1)[0]?.trim().toLowerCase() ?? "";
}

function positiveInteger(
  value: number | undefined,
  fallback: number,
  name: string,
): number {
  return integerInRange(
    value,
    fallback,
    1,
    Number.MAX_SAFE_INTEGER,
    name,
  );
}

function integerInRange(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
  name: string,
): number {
  const resolved = value ?? fallback;

  if (
    !Number.isSafeInteger(resolved) ||
    resolved < minimum ||
    resolved > maximum
  ) {
    throw new Error(
      `${name}는 ${minimum} 이상 ${maximum} 이하여야 합니다.`,
    );
  }

  return resolved;
}

function positiveNumber(
  value: number | undefined,
  fallback: number,
  name: string,
): number {
  const resolved = value ?? fallback;

  if (!Number.isFinite(resolved) || resolved <= 0) {
    throw new Error(`${name}은 0보다 커야 합니다.`);
  }

  return resolved;
}
