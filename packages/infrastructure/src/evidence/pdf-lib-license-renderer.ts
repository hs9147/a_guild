import { readFile } from "node:fs/promises";

import fontkit from "@pdf-lib/fontkit";
import type {
  LicenseDocumentRenderInput,
  LicensePdfRenderer,
} from "@artist-guild/domain";
import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  rgb,
} from "pdf-lib";

export interface PdfLibLicenseRendererOptions {
  fontPath?: string;
  rendererVersion?: string;
}

const A4 = { height: 841.89, width: 595.28 };
const COLORS = {
  accent: rgb(0.07, 0.55, 0.52),
  border: rgb(0.83, 0.87, 0.91),
  ink: rgb(0.08, 0.13, 0.22),
  muted: rgb(0.38, 0.44, 0.52),
  navy: rgb(0.06, 0.16, 0.29),
  pale: rgb(0.94, 0.97, 0.98),
  white: rgb(1, 1, 1),
};

export class PdfLibLicenseRenderer implements LicensePdfRenderer {
  readonly rendererVersion: string;
  private readonly fontPath: string | undefined;

  constructor(options: PdfLibLicenseRendererOptions = {}) {
    this.fontPath = options.fontPath?.trim() || undefined;
    this.rendererVersion =
      options.rendererVersion?.trim() || "license-pdf-v1";
  }

  async render(document: LicenseDocumentRenderInput): Promise<Uint8Array> {
    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit);
    const font = await pdf.embedFont(
      await readLicenseFont(this.fontPath),
      { subset: true },
    );
    const createdAt = new Date(document.createdAt);
    pdf.setTitle(`Artist Guild License ${document.licenseId}`);
    pdf.setSubject("작품 이용 라이선스 문서");
    pdf.setAuthor("Artist Guild");
    pdf.setCreator(this.rendererVersion);
    pdf.setProducer(this.rendererVersion);
    pdf.setCreationDate(createdAt);
    pdf.setModificationDate(createdAt);

    new LicensePdfLayout(pdf, font, document).render();
    return pdf.save({ addDefaultPage: false, useObjectStreams: false });
  }
}

class LicensePdfLayout {
  private readonly contentWidth = A4.width - 92;
  private readonly margin = 46;
  private page!: PDFPage;
  private readonly pages: PDFPage[] = [];
  private y = 0;

  constructor(
    private readonly pdf: PDFDocument,
    private readonly font: PDFFont,
    private readonly document: LicenseDocumentRenderInput,
  ) {}

  render(): void {
    this.addPage(true);
    this.hero();
    this.notice();
    const license = this.document.licenseSnapshot;

    this.section("1", "라이선스와 작품");
    this.keyValue("라이선스 ID", license.id);
    this.keyValue("문서 ID", this.document.id);
    this.keyValue("리비전", String(this.document.licenseRevisionNumber));
    this.keyValue("작품명", this.document.workSnapshot.title);
    this.keyValue("작품 ID", this.document.workId);
    this.keyValue("상태", `${license.status} / ${license.effectivityStatus}`);

    this.section("2", "당사자와 기간");
    this.keyValue("라이선스 제공 기록", license.createdBySubject);
    this.keyValue("구매자 / 이용자", license.buyerName);
    this.keyValue("구매자 이메일", license.buyerEmail ?? "입력되지 않음");
    this.keyValue("유효 기간", `${license.validFrom} ~ ${license.validUntil}`);
    this.keyValue("외부 참조", license.externalReference ?? "입력되지 않음");

    this.section("3", "이용 범위와 대가");
    this.keyValue("이용 유형", license.terms.usageType);
    this.keyValue("매체", summarize(license.terms.media));
    this.keyValue("지역", summarize(license.terms.territories));
    this.keyValue(
      "금액 / 결제",
      `${formatMicros(license.terms.amountMicros)} ${license.terms.currency} / ${license.terms.paymentStatus}`,
    );
    this.keyValue("독점", yesNo(license.terms.exclusive));
    this.keyValue(
      "수량 / 노출 한도",
      `${license.terms.quantityLimit ?? "제한 없음"} / ${license.terms.impressionLimit ?? "제한 없음"}`,
    );

    this.section("4", "허용·제한 조건");
    this.condition("수정", license.terms.allowModification);
    this.condition("재배포", license.terms.allowRedistribution);
    this.condition("2차 라이선스", license.terms.allowSublicensing);
    this.condition("상품화", license.terms.allowMerchandise);
    this.condition("AI 학습", license.terms.allowAiTraining);
    this.condition("크레딧 필수", license.terms.creditRequired);
    this.keyValue("크레딧 문구", license.terms.creditText ?? "지정되지 않음");

    this.section("5", "허용 도메인");
    if (license.domains.length === 0) {
      this.paragraph("등록된 허용 도메인이 없습니다.", COLORS.muted);
    }
    for (const rule of license.domains) {
      this.paragraph(
        `${rule.domain}${rule.includeSubdomains ? " (명시적 하위 도메인 포함)" : " (exact)"}`,
      );
    }

    this.section("6", "발급·수락 기록");
    this.keyValue(
      "발급",
      license.issuedAt
        ? `${license.issuedAt} / ${license.issuedBySubject ?? "-"}`
        : "발급 기록 없음",
    );
    this.keyValue(
      "수락",
      license.acceptedAt
        ? `${license.acceptedAt} / ${license.acceptedBySubject ?? "-"}`
        : "수락 기록 없음",
    );
    this.keyValue("문서 생성", `${this.document.createdAt} / ${this.document.createdBySubject}`);
    this.keyValue("렌더러", this.document.rendererVersion);
    this.paragraph(
      "이 문서는 Artist Guild에 입력된 구조화 조건의 발급 시점 스냅샷입니다. 법률 자문을 대체하지 않으며, 별도의 서명·합의 요건은 적용 법률과 당사자 계약에 따릅니다.",
      COLORS.muted,
      8.5,
    );
    this.finishFooters();
  }

  private hero(): void {
    this.page.drawRectangle({
      color: COLORS.navy,
      height: 132,
      width: A4.width,
      x: 0,
      y: A4.height - 132,
    });
    this.page.drawText("ARTIST GUILD", {
      color: COLORS.accent,
      font: this.font,
      size: 10,
      x: this.margin,
      y: A4.height - 38,
    });
    this.page.drawText("작품 이용 라이선스", {
      color: COLORS.white,
      font: this.font,
      size: 24,
      x: this.margin,
      y: A4.height - 72,
    });
    this.page.drawText("License Document", {
      color: rgb(0.72, 0.79, 0.86),
      font: this.font,
      size: 11,
      x: this.margin,
      y: A4.height - 94,
    });
    this.page.drawText(
      `License ${this.document.licenseId}  |  Revision ${this.document.licenseRevisionNumber}`,
      {
        color: rgb(0.72, 0.79, 0.86),
        font: this.font,
        size: 7.8,
        x: this.margin,
        y: A4.height - 116,
      },
    );
    this.y = A4.height - 156;
  }

  private notice(): void {
    const text = "발급 시점의 라이선스 조건과 상태를 고정한 문서입니다. 문서 ID와 리비전을 기준으로 기록을 확인하십시오.";
    const lines = wrapText(text, this.font, 8.4, this.contentWidth - 24);
    const height = lines.length * 12 + 22;
    this.page.drawRectangle({
      borderColor: COLORS.border,
      borderWidth: 0.8,
      color: COLORS.pale,
      height,
      width: this.contentWidth,
      x: this.margin,
      y: this.y - height,
    });
    let lineY = this.y - 16;
    for (const line of lines) {
      this.page.drawText(line, {
        color: COLORS.muted,
        font: this.font,
        size: 8.4,
        x: this.margin + 12,
        y: lineY,
      });
      lineY -= 12;
    }
    this.y -= height + 12;
  }

  private section(number: string, title: string): void {
    this.ensureSpace(78);
    this.y -= 12;
    this.page.drawCircle({
      color: COLORS.accent,
      size: 10,
      x: this.margin + 10,
      y: this.y - 2,
    });
    this.page.drawText(number, {
      color: COLORS.white,
      font: this.font,
      size: 8,
      x: this.margin + 7.5,
      y: this.y - 5,
    });
    this.page.drawText(title, {
      color: COLORS.navy,
      font: this.font,
      size: 14,
      x: this.margin + 30,
      y: this.y - 7,
    });
    this.y -= 31;
  }

  private condition(label: string, allowed: boolean): void {
    this.keyValue(label, allowed ? "허용" : "허용되지 않음");
  }

  private keyValue(label: string, value: string): void {
    const labelWidth = 112;
    const lines = wrapText(value, this.font, 9, this.contentWidth - labelWidth - 12);
    const height = Math.max(25, lines.length * 12 + 10);
    this.ensureSpace(height);
    this.page.drawLine({
      color: COLORS.border,
      end: { x: this.margin + this.contentWidth, y: this.y - height },
      start: { x: this.margin, y: this.y - height },
      thickness: 0.6,
    });
    this.page.drawText(label, {
      color: COLORS.muted,
      font: this.font,
      size: 8.2,
      x: this.margin,
      y: this.y - 16,
    });
    let lineY = this.y - 16;
    for (const line of lines) {
      this.page.drawText(line, {
        color: COLORS.ink,
        font: this.font,
        size: 9,
        x: this.margin + labelWidth,
        y: lineY,
      });
      lineY -= 12;
    }
    this.y -= height;
  }

  private paragraph(text: string, color = COLORS.ink, size = 9): void {
    const lines = wrapText(text, this.font, size, this.contentWidth);
    const height = lines.length * (size + 4) + 8;
    this.ensureSpace(height);
    for (const line of lines) {
      this.page.drawText(line, {
        color,
        font: this.font,
        size,
        x: this.margin,
        y: this.y - size,
      });
      this.y -= size + 4;
    }
    this.y -= 8;
  }

  private ensureSpace(height: number): void {
    if (this.y - height < 56) {
      this.addPage(false);
    }
  }

  private addPage(first: boolean): void {
    this.page = this.pdf.addPage([A4.width, A4.height]);
    this.pages.push(this.page);
    this.y = A4.height - (first ? 0 : 54);
    if (!first) {
      this.page.drawText("ARTIST GUILD  /  LICENSE DOCUMENT", {
        color: COLORS.muted,
        font: this.font,
        size: 7.5,
        x: this.margin,
        y: A4.height - 30,
      });
      this.page.drawLine({
        color: COLORS.border,
        end: { x: A4.width - this.margin, y: A4.height - 38 },
        start: { x: this.margin, y: A4.height - 38 },
        thickness: 0.6,
      });
    }
  }

  private finishFooters(): void {
    for (const [index, page] of this.pages.entries()) {
      page.drawLine({
        color: COLORS.border,
        end: { x: A4.width - this.margin, y: 38 },
        start: { x: this.margin, y: 38 },
        thickness: 0.6,
      });
      page.drawText(`Document ${this.document.id}`, {
        color: COLORS.muted,
        font: this.font,
        size: 7,
        x: this.margin,
        y: 24,
      });
      page.drawText(`${index + 1} / ${this.pages.length}`, {
        color: COLORS.muted,
        font: this.font,
        size: 7,
        x: A4.width - this.margin - 38,
        y: 24,
      });
    }
  }
}

async function readLicenseFont(configuredPath?: string): Promise<Uint8Array> {
  const candidates = [
    configuredPath,
    "/System/Library/Fonts/Supplemental/AppleGothic.ttf",
    "/usr/share/fonts/truetype/noto/NotoSansKR-Regular.ttf",
    "/usr/share/fonts/opentype/noto/NotoSansCJKkr-Regular.otf",
  ].filter((candidate): candidate is string => Boolean(candidate));
  for (const candidate of candidates) {
    try {
      return await readFile(candidate);
    } catch {
      // 다음 알려진 한글 폰트 경로를 확인한다.
    }
  }
  throw new Error(
    "라이선스 PDF용 한글 폰트를 찾을 수 없습니다. LICENSE_PDF_FONT_PATH를 설정해야 합니다.",
  );
}

function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maximumWidth: number,
): string[] {
  const normalized = text.replaceAll(/\s+/gu, " ").trim();
  if (!normalized) return ["-"];
  const lines: string[] = [];
  let line = "";
  for (const token of normalized.split(" ")) {
    const candidate = line ? `${line} ${token}` : token;
    if (font.widthOfTextAtSize(candidate, size) <= maximumWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    let fragment = "";
    for (const character of token) {
      const next = `${fragment}${character}`;
      if (fragment && font.widthOfTextAtSize(next, size) > maximumWidth) {
        lines.push(fragment);
        fragment = character;
      } else {
        fragment = next;
      }
    }
    line = fragment;
  }
  if (line) lines.push(line);
  return lines;
}

function summarize(values: string[]): string {
  return values.join(", ") || "-";
}

function yesNo(value: boolean): string {
  return value ? "예" : "아니오";
}

function formatMicros(value: string): string {
  const micros = BigInt(value);
  const whole = micros / 1_000_000n;
  const fraction = (micros % 1_000_000n)
    .toString()
    .padStart(6, "0")
    .replace(/0+$/u, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}
