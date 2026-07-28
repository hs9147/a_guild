async function pdfSandboxMain(): Promise<void> {
  interface SandboxLimits {
    maxImagePixels: number;
    maxInputBytes: number;
    maxOperators: number;
    maxPageDimension: number;
    maxPages: number;
  }

  let loadingTask:
    | {
        destroy(): Promise<void>;
        promise: Promise<unknown>;
      }
    | undefined;

  try {
    const pdfJsModuleUrl = process.argv[1];
    const limitsJson = process.argv[2];

    if (!pdfJsModuleUrl || !limitsJson) {
      throw new Error("PDF sandbox arguments are missing.");
    }

    const limits = JSON.parse(limitsJson) as SandboxLimits;
    const chunks: Uint8Array[] = [];
    let inputBytes = 0;

    for await (const chunk of process.stdin) {
      const bytes =
        chunk instanceof Uint8Array
          ? chunk
          : new Uint8Array(chunk as ArrayBuffer);
      inputBytes += bytes.byteLength;

      if (inputBytes > limits.maxInputBytes) {
        writeResult("invalid");
        return;
      }

      chunks.push(bytes);
    }

    const input = Buffer.concat(chunks);
    chunks.length = 0;

    if (!hasValidXrefStart(input)) {
      writeResult("invalid");
      return;
    }

    const loadModule = Function(
      "specifier",
      "return import(specifier)",
    ) as (specifier: string) => Promise<Record<string, any>>;
    const pdfjs = await loadModule(pdfJsModuleUrl);
    const unsafeAnnotationTypes = new Set([
      pdfjs.AnnotationType.FILEATTACHMENT,
      pdfjs.AnnotationType.MOVIE,
      pdfjs.AnnotationType.RICHMEDIA,
      pdfjs.AnnotationType.SCREEN,
      pdfjs.AnnotationType.SOUND,
      pdfjs.AnnotationType.THREED,
    ]);
    const task = pdfjs.getDocument({
      data: new Uint8Array(
        input.buffer,
        input.byteOffset,
        input.byteLength,
      ),
      disableFontFace: true,
      enableXfa: false,
      isImageDecoderSupported: false,
      isOffscreenCanvasSupported: false,
      maxImageSize: limits.maxImagePixels,
      stopAtErrors: true,
      useSystemFonts: false,
      useWasm: false,
      useWorkerFetch: false,
      verbosity: pdfjs.VerbosityLevel.ERRORS,
    }) as {
      destroy(): Promise<void>;
      promise: Promise<unknown>;
    };
    loadingTask = task;

    const document = (await task.promise) as {
      getAttachments(): Promise<Map<string, unknown> | null>;
      getJSActions(): Promise<object | null>;
      getPage(pageNumber: number): Promise<{
        cleanup(): boolean;
        getAnnotations(options: {
          intent: string;
        }): Promise<Array<{ annotationType?: number }>>;
        getJSActions(): Promise<object>;
        getOperatorList(options: {
          intent: string;
        }): Promise<{ fnArray: unknown[] }>;
        userUnit: number;
        view: number[];
      }>;
      getPermissions(): Promise<number[] | null>;
      hasJSActions(): Promise<boolean>;
      isPureXfa: boolean;
      numPages: number;
    };

    if (
      !Number.isSafeInteger(document.numPages) ||
      document.numPages < 1 ||
      document.numPages > limits.maxPages ||
      document.isPureXfa
    ) {
      writeResult("invalid");
      return;
    }

    const [attachments, documentActions, fieldActions, permissions] =
      await Promise.all([
        document.getAttachments(),
        document.getJSActions(),
        document.hasJSActions(),
        document.getPermissions(),
      ]);

    if (
      (attachments !== null && attachments.size > 0) ||
      hasEntries(documentActions) ||
      fieldActions ||
      permissions !== null
    ) {
      writeResult("invalid");
      return;
    }

    let operatorCount = 0;

    for (
      let pageNumber = 1;
      pageNumber <= document.numPages;
      pageNumber += 1
    ) {
      const page = await document.getPage(pageNumber);
      const [x1, y1, x2, y2] = page.view;
      const width = Math.abs((x2 ?? 0) - (x1 ?? 0)) * page.userUnit;
      const height = Math.abs((y2 ?? 0) - (y1 ?? 0)) * page.userUnit;

      if (
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width <= 0 ||
        height <= 0 ||
        width > limits.maxPageDimension ||
        height > limits.maxPageDimension
      ) {
        writeResult("invalid");
        return;
      }

      const [pageActions, annotations, operatorList] =
        await Promise.all([
          page.getJSActions(),
          page.getAnnotations({ intent: "display" }),
          page.getOperatorList({ intent: "display" }),
        ]);

      if (
        hasEntries(pageActions) ||
        annotations.some(
          (annotation) =>
            annotation.annotationType !== undefined &&
            unsafeAnnotationTypes.has(annotation.annotationType),
        )
      ) {
        writeResult("invalid");
        return;
      }

      operatorCount += operatorList.fnArray.length;

      if (
        !Number.isSafeInteger(operatorCount) ||
        operatorCount > limits.maxOperators
      ) {
        writeResult("invalid");
        return;
      }

      page.cleanup();
    }

    writeResult("valid");
  } catch {
    writeResult("invalid");
  } finally {
    await loadingTask?.destroy().catch(() => undefined);
  }

  function hasEntries(value: object | null): boolean {
    if (!value) {
      return false;
    }

    return value instanceof Map
      ? value.size > 0
      : Object.keys(value).length > 0;
  }

  function hasValidXrefStart(input: Buffer): boolean {
    const tail = input
      .subarray(Math.max(0, input.byteLength - 4 * 1024))
      .toString("latin1");
    const eofIndex = tail.lastIndexOf("%%EOF");

    if (eofIndex < 0) {
      return false;
    }

    const startXref =
      /startxref[\x00\x09\x0a\x0c\x0d\x20]+([0-9]+)[\x00\x09\x0a\x0c\x0d\x20]*$/.exec(
        tail.slice(0, eofIndex),
      );
    const offset = startXref ? Number(startXref[1]) : NaN;

    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset >= input.byteLength
    ) {
      return false;
    }

    const candidate = input
      .subarray(offset, Math.min(input.byteLength, offset + 64 * 1024))
      .toString("latin1");

    if (/^xref(?:[\x00\x09\x0a\x0c\x0d\x20])/.test(candidate)) {
      return true;
    }

    const streamIndex = candidate.indexOf("stream");

    return (
      streamIndex > 0 &&
      /^[0-9]+[\x00\x09\x0a\x0c\x0d\x20]+[0-9]+[\x00\x09\x0a\x0c\x0d\x20]+obj\b/.test(
        candidate,
      ) &&
      /\/Type[\x00\x09\x0a\x0c\x0d\x20]*\/XRef\b/.test(
        candidate.slice(0, streamIndex),
      )
    );
  }

  function writeResult(verdict: "invalid" | "valid"): void {
    process.stdout.write(JSON.stringify({ verdict }));
  }
}

export const PDF_SANDBOX_PROGRAM =
  `(${pdfSandboxMain.toString()})()`;
