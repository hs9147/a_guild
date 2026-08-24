import { readFile } from "node:fs/promises";

import fontkit from "@pdf-lib/fontkit";
import type { EvidencePackageResponse } from "@artist-guild/contracts";
import type { EvidencePdfRenderer } from "@artist-guild/domain";
import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  rgb,
} from "pdf-lib";

export interface PdfLibEvidenceRendererOptions {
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

export class PdfLibEvidenceRenderer implements EvidencePdfRenderer {
  private readonly fontPath: string | undefined;
  private readonly rendererVersion: string;

  constructor(options: PdfLibEvidenceRendererOptions = {}) {
    this.fontPath = options.fontPath?.trim() || undefined;
    this.rendererVersion =
      options.rendererVersion?.trim() || "evidence-pdf-v1";
  }

  async render(
    evidencePackage: EvidencePackageResponse,
  ): Promise<Uint8Array> {
    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit);
    const fontBytes = await readEvidenceFont(this.fontPath);
    const font = await pdf.embedFont(fontBytes, { subset: true });
    const createdAt = new Date(evidencePackage.createdAt);

    pdf.setTitle(`Artist Guild Evidence Package ${evidencePackage.id}`);
    pdf.setSubject("권리 관리 증거 패키지");
    pdf.setAuthor("Artist Guild");
    pdf.setCreator(this.rendererVersion);
    pdf.setProducer(this.rendererVersion);
    pdf.setCreationDate(createdAt);
    pdf.setModificationDate(createdAt);

    const layout = new EvidencePdfLayout(
      pdf,
      font,
      evidencePackage,
      this.rendererVersion,
    );
    layout.render();
    return pdf.save({ addDefaultPage: false, useObjectStreams: false });
  }
}

class EvidencePdfLayout {
  private page!: PDFPage;
  private readonly pages: PDFPage[] = [];
  private y = 0;
  private readonly margin = 46;
  private readonly contentWidth = A4.width - 92;

  constructor(
    private readonly pdf: PDFDocument,
    private readonly font: PDFFont,
    private readonly evidencePackage: EvidencePackageResponse,
    private readonly rendererVersion: string,
  ) {}

  render(): void {
    this.addPage(true);
    this.hero();
    this.disclaimer();
    this.section("1", "작품 기록");
    this.keyValue("작품 식별번호", this.evidencePackage.manifest.work.id);
    this.keyValue("작품명", this.evidencePackage.manifest.work.title);
    this.keyValue(
      "작가 계정",
      this.evidencePackage.manifest.work.createdBySubject ?? "legacy-unknown",
    );
    this.keyValue(
      "설명",
      this.evidencePackage.manifest.work.description ?? "입력되지 않음",
    );
    this.keyValue("작품 상태", this.evidencePackage.manifest.work.status);
    this.keyValue("시스템 등록", this.evidencePackage.manifest.work.createdAt);
    this.keyValue(
      "사용자 입력 창작일",
      this.evidencePackage.manifest.work.authoredAt ?? "입력되지 않음",
    );
    this.keyValue(
      "최초 공개일",
      this.evidencePackage.manifest.work.firstPublishedAt ?? "입력되지 않음",
    );
    this.keyValue(
      "공개 URL",
      summarizeList(this.evidencePackage.manifest.work.publicationUrls ?? []),
    );
    const aiDisclosure = this.evidencePackage.manifest.work.aiDisclosure;
    this.keyValue(
      "AI 관련 자기신고",
      aiDisclosure
        ? `${aiDisclosure.classification} · ${aiDisclosure.declaredBySubject} / ${aiDisclosure.declaredAt}`
        : "not_declared · 기존 기록",
    );
    this.keyValue("신고 도구", summarizeList(aiDisclosure?.tools ?? []));
    this.keyValue("신고 과정", aiDisclosure?.processNote ?? "입력되지 않음");
    for (const revision of this.evidencePackage.manifest.work.revisions ?? []) {
      this.card([
        [`메타데이터 리비전 ${revision.revisionNumber}`, revision.title],
        ["변경 주체 / 시각", `${revision.changedBySubject} / ${revision.changedAt}`],
        ["창작 / 최초 공개", `${revision.authoredAt ?? "-"} / ${revision.firstPublishedAt ?? "-"}`],
        ["공개 URL", summarizeList(revision.publicationUrls)],
        ["AI 자기신고", revision.aiDisclosure ? `${revision.aiDisclosure.classification} · ${revision.aiDisclosure.declaredBySubject} / ${revision.aiDisclosure.declaredAt}` : "not_declared · 기존 기록"],
      ]);
    }

    this.section("2", "원본 및 버전 무결성");
    if (this.evidencePackage.manifest.files.length === 0) {
      this.paragraph("연결된 파일 기록이 없습니다.", COLORS.muted);
    }
    for (const file of this.evidencePackage.manifest.files) {
      this.card([
        [`버전 ${file.versionNumber}`, file.fileName],
        ["상태 / 형식", `${file.status} / ${file.detectedContentType ?? file.contentType}`],
        ["크기", `${file.actualSizeBytes ?? file.expectedSizeBytes} bytes`],
        ["SHA-256", file.sha256 ?? "서버 해시 미확정"],
        ["수신 시각", file.receivedAt ?? "업로드 미완료"],
      ]);
    }

    this.section("3", "탐지 기록");
    const detection = this.evidencePackage.manifest.detection;
    this.keyValue("발견 URL", detection.sourceUrl);
    this.keyValue("도메인", detection.domain);
    this.keyValue("탐지 공급자", detection.provider);
    this.keyValue("일치 유형", detection.matchType);
    this.keyValue("최초 / 최근 발견", `${detection.firstSeenAt} / ${detection.lastSeenAt}`);
    this.keyValue("사용자 판정", detection.reviewStatus);
    this.keyValue("판정 메모", detection.reviewNote ?? "입력되지 않음");

    this.section("4", "공개 URL 캡처");
    const captures = this.evidencePackage.manifest.captures ?? [];
    if (captures.length === 0) {
      this.paragraph("생성 시점에 연결된 URL 캡처 기록이 없습니다.", COLORS.muted);
    }
    for (const capture of captures) {
      this.card([
        [`버전 ${capture.versionNumber}`, capture.sourceUrl],
        ["캡처 유형", capture.captureType ?? "http_snapshot"],
        ["상태", capture.status],
        ["최종 URL", capture.finalUrl ?? "캡처 미완료"],
        ["형식 / 크기", capture.contentType ? `${capture.contentType} / ${capture.sizeBytes} bytes` : "-"],
        ["SHA-256", capture.sha256 ?? "-"],
        ["완료 시각", capture.completedAt ?? "처리 대기"],
        [
          "브라우저 렌더러 / 화면",
          capture.browserRenderer
            ? `${capture.browserRenderer} / ${capture.screenshotWidth}×${capture.screenshotHeight}`
            : "-",
        ],
        ["결과 / 실패", capture.errorMessage ?? (capture.httpStatus ? `HTTP ${capture.httpStatus}` : "-")],
        [
          "로그인 세션 승인",
          capture.approvedBySubject
            ? `${capture.approvedBySubject} / ${capture.approvedAt} / ${capture.approvalConsumedAt ?? "미사용"}`
            : "-",
        ],
        ["승인 사유", capture.approvalReason ?? "-"],
        ["세션 참조 증명", capture.sessionSecretReferenceHash ?? "-"],
        [
          "보존 artifact",
          (capture.artifacts ?? []).length > 0
            ? (capture.artifacts ?? [])
                .map((artifact) =>
                  `${artifact.kind} ${artifact.sizeBytes}B ${artifact.sha256}`
                )
                .join("\n")
            : "-",
        ],
      ]);
    }

    this.section("5", "사건 증거 첨부");
    const attachments = this.evidencePackage.manifest.attachments ?? [];
    if (attachments.length === 0) {
      this.paragraph(
        "생성 시점에 검증 완료된 사건 증거 첨부가 없습니다.",
        COLORS.muted,
      );
    }
    for (const attachment of attachments) {
      this.card([
        [`버전 ${attachment.versionNumber}`, attachment.fileName],
        ["형식 / 크기", `${attachment.detectedContentType ?? attachment.contentType} / ${attachment.actualSizeBytes ?? attachment.expectedSizeBytes} bytes`],
        ["SHA-256", attachment.sha256 ?? "-"],
        ["출처", attachment.origin],
        ["수신 응답 연결", attachment.inboundResponseId ?? "-"],
        ["제출자", attachment.createdBySubject],
        ["증거 저장 시각", attachment.evidenceStoredAt ?? "-"],
        ["메모", attachment.note ?? "입력되지 않음"],
      ]);
    }

    this.section("6", "승인된 대응 문서");
    const responses = this.evidencePackage.manifest.responses ?? [];
    if (responses.length === 0) {
      this.paragraph(
        "생성 시점에 승인된 대응 문서가 없습니다.",
        COLORS.muted,
      );
    }
    for (const response of responses) {
      this.card([
        ["유형 / 리비전", `${response.responseType} / ${response.approvedRevision.revisionNumber}`],
        ["채널 / 수신처", `${response.approvedRevision.channel} / ${response.approvedRevision.recipientAddress}`],
        ["제목", response.approvedRevision.subject],
        ["승인", `${response.approvedBySubject} / ${response.approvedAt}`],
      ]);
    }

    this.section("7", "대응 발송 및 수신 이력");
    const deliveries = this.evidencePackage.manifest.deliveries ?? [];
    const inboundResponses =
      this.evidencePackage.manifest.inboundResponses ?? [];
    if (deliveries.length === 0) {
      this.paragraph(
        "생성 시점에 대응 문서 발송 기록이 없습니다.",
        COLORS.muted,
      );
    }
    for (const delivery of deliveries) {
      this.card([
        ["발송 / 대응 문서", `${delivery.id} / ${delivery.responseId}`],
        ["승인 리비전", String(delivery.approvedRevisionNumber)],
        ["공급자 / 메시지", `${delivery.provider} / ${delivery.providerMessageId ?? "-"}`],
        ["상태 / 시도", `${delivery.status} / ${delivery.attempts}`],
        ["제출 / 전달", `${delivery.submittedAt ?? "-"} / ${delivery.deliveredAt ?? delivery.bouncedAt ?? "-"}`],
        ["실패", delivery.failureMessage ?? "-"],
      ]);
    }
    for (const inbound of inboundResponses) {
      this.card([
        ["수신 응답 / 발송", `${inbound.id} / ${inbound.deliveryId}`],
        ["채널 / 발신자", `${inbound.channel} / ${inbound.senderAddress}`],
        ["제목", inbound.subject ?? "-"],
        ["수신 / 기록", `${inbound.receivedAt} / ${inbound.recordedBySubject}`],
        ["출처 / 첨부", `${inbound.source} / ${inbound.attachmentIds.length}`],
        ["원본 이벤트 SHA-256", inbound.providerProof?.originalMessageSha256 ?? "-"],
        ["공급자 payload SHA-256", inbound.providerProof?.payloadSha256 ?? "-"],
        ["본문", inbound.body],
      ]);
    }

    this.section("8", "사건 타임라인");
    const rightsCase = this.evidencePackage.manifest.case;
    this.keyValue("사건", `${rightsCase.title} (${rightsCase.status})`);
    for (const event of rightsCase.timeline) {
      this.timelineItem(
        event.at,
        `${event.fromStatus ? `${event.fromStatus} → ` : ""}${event.toStatus}`,
        event.note,
      );
    }

    this.section("9", "관련 라이선스");
    if (this.evidencePackage.manifest.licenses.length === 0) {
      this.paragraph(
        "탐지 도메인과 연결된 라이선스가 없습니다.",
        COLORS.muted,
      );
    }
    for (const license of this.evidencePackage.manifest.licenses) {
      this.card([
        ["라이선스 / 구매자", `${license.id} / ${license.buyerName}`],
        ["상태 / 유효성", `${license.status} / ${license.effectivityStatus}`],
        ["기간", `${license.validFrom} ~ ${license.validUntil}`],
        ["이용", `${license.terms.usageType} / ${summarizeList(license.terms.media)}`],
        ["지역", summarizeList(license.terms.territories)],
        ["허용 도메인", summarizeList(license.domains.map((item) => `${item.domain}${item.includeSubdomains ? " (+subdomains)" : ""}`))],
      ]);
    }

    this.section("10", "Manifest 무결성");
    this.keyValue("스키마", `v${this.evidencePackage.manifest.schemaVersion}`);
    this.keyValue("알고리즘", this.evidencePackage.integrity.algorithm);
    this.keyValue("서명 키", this.evidencePackage.integrity.keyId);
    this.keyValue("Manifest SHA-256", this.evidencePackage.integrity.manifestSha256);
    this.keyValue("서명", this.evidencePackage.integrity.signature);
    if (this.evidencePackage.timestamp) {
      this.keyValue("독립 TSA", this.evidencePackage.timestamp.authority);
      this.keyValue("TSA 생성 시각", this.evidencePackage.timestamp.generatedAt);
      this.keyValue("TSA 정책 OID", this.evidencePackage.timestamp.policyOid);
      this.keyValue("TSA 일련번호", this.evidencePackage.timestamp.serialNumber);
      this.keyValue(
        "TSA 응답 SHA-256",
        this.evidencePackage.timestamp.responseSha256,
      );
      const status = this.evidencePackage.timestamp.certificateStatus;
      if (status) {
        this.keyValue("TSA 인증서 상태 방식", status.method.toUpperCase());
        this.keyValue("TSA 인증서 상태", status.status);
        this.keyValue("TSA 상태 확인 시각", status.checkedAt);
        this.keyValue(
          "TSA signer 인증서 SHA-256",
          status.signerCertificateSha256,
        );
        this.keyValue(
          "TSA issuer 인증서 SHA-256",
          status.issuerCertificateSha256,
        );
        if (status.method === "crl") {
          for (const [index, crl] of status.crls.entries()) {
            this.keyValue(`TSA CRL ${index + 1} SHA-256`, crl.sha256);
          }
        } else {
          this.keyValue("TSA OCSP 응답 SHA-256", status.responseSha256);
          this.keyValue("TSA OCSP producedAt", status.producedAt);
        }
      }
    }
    this.paragraph(
      `렌더러 ${this.rendererVersion}. JSON manifest의 canonical form을 기준으로 검증합니다.`,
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
    this.page.drawText("권리 관리 증거 패키지", {
      color: COLORS.white,
      font: this.font,
      size: 24,
      x: this.margin,
      y: A4.height - 72,
    });
    this.page.drawText("Evidence Package", {
      color: rgb(0.72, 0.79, 0.86),
      font: this.font,
      size: 11,
      x: this.margin,
      y: A4.height - 94,
    });
    this.page.drawText(
      `Package ${this.evidencePackage.id}  |  ${this.evidencePackage.createdAt}`,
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

  private disclaimer(): void {
    const text = this.evidencePackage.manifest.disclosures.join(" ");
    const lines = wrapText(text, this.font, 8.4, this.contentWidth - 24);
    const height = lines.length * 12 + 22;
    this.ensureSpace(height + 12);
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

  private keyValue(label: string, value: string): void {
    const labelWidth = 104;
    const lines = wrapText(
      value,
      this.font,
      9,
      this.contentWidth - labelWidth - 12,
    );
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

  private card(rows: Array<[string, string]>): void {
    const labelWidth = 98;
    const prepared = rows.map(([label, value]) => ({
      label,
      lines: wrapText(
        value,
        this.font,
        8.5,
        this.contentWidth - labelWidth - 24,
      ),
    }));
    const height =
      prepared.reduce(
        (sum, row) => sum + Math.max(17, row.lines.length * 11),
        0,
      ) + 18;
    this.ensureSpace(Math.min(height, A4.height - 100));
    this.page.drawRectangle({
      borderColor: COLORS.border,
      borderWidth: 0.7,
      color: rgb(0.985, 0.99, 0.995),
      height,
      width: this.contentWidth,
      x: this.margin,
      y: this.y - height,
    });
    let rowY = this.y - 18;
    for (const row of prepared) {
      this.page.drawText(row.label, {
        color: COLORS.muted,
        font: this.font,
        size: 7.8,
        x: this.margin + 12,
        y: rowY,
      });
      for (const line of row.lines) {
        this.page.drawText(line, {
          color: COLORS.ink,
          font: this.font,
          size: 8.5,
          x: this.margin + labelWidth,
          y: rowY,
        });
        rowY -= 11;
      }
      rowY -= Math.max(6, 17 - row.lines.length * 11);
    }
    this.y -= height + 9;
  }

  private timelineItem(at: string, state: string, note?: string): void {
    const text = note ? `${state} - ${note}` : state;
    const valueOffset = 175;
    const lines = wrapText(
      text,
      this.font,
      8.8,
      this.contentWidth - valueOffset,
    );
    const height = Math.max(26, lines.length * 12 + 8);
    this.ensureSpace(height);
    this.page.drawCircle({
      color: COLORS.accent,
      size: 3,
      x: this.margin + 5,
      y: this.y - 12,
    });
    this.page.drawText(at, {
      color: COLORS.muted,
      font: this.font,
      size: 7.2,
      x: this.margin + 16,
      y: this.y - 15,
    });
    let lineY = this.y - 15;
    for (const line of lines) {
      this.page.drawText(line, {
        color: COLORS.ink,
        font: this.font,
        size: 8.8,
        x: this.margin + valueOffset,
        y: lineY,
      });
      lineY -= 12;
    }
    this.y -= height;
  }

  private paragraph(
    text: string,
    color = COLORS.ink,
    size = 9,
  ): void {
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
      this.page.drawText("ARTIST GUILD  /  EVIDENCE PACKAGE", {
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
      page.drawText(
        `Manifest ${this.evidencePackage.integrity.manifestSha256.slice(0, 16)}...`,
        {
          color: COLORS.muted,
          font: this.font,
          size: 7,
          x: this.margin,
          y: 24,
        },
      );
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

async function readEvidenceFont(configuredPath?: string): Promise<Uint8Array> {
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
      // 다음 알려진 폰트 경로를 시도한다.
    }
  }

  throw new Error(
    "증거 PDF용 한글 폰트를 찾을 수 없습니다. EVIDENCE_PDF_FONT_PATH를 설정해야 합니다.",
  );
}

function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maximumWidth: number,
): string[] {
  const normalized = text.replaceAll(/\s+/gu, " ").trim();

  if (!normalized) {
    return ["-"];
  }

  const lines: string[] = [];
  let line = "";

  for (const token of normalized.split(" ")) {
    const candidate = line ? `${line} ${token}` : token;

    if (font.widthOfTextAtSize(candidate, size) <= maximumWidth) {
      line = candidate;
      continue;
    }

    if (line) {
      lines.push(line);
      line = "";
    }

    let fragment = "";
    for (const character of token) {
      const next = `${fragment}${character}`;

      if (
        fragment &&
        font.widthOfTextAtSize(next, size) > maximumWidth
      ) {
        lines.push(fragment);
        fragment = character;
      } else {
        fragment = next;
      }
    }
    line = fragment;
  }

  if (line) {
    lines.push(line);
  }

  return lines;
}

function summarizeList(values: string[], maximumItems = 12): string {
  const visible = values.slice(0, maximumItems);
  const remainder = values.length - visible.length;
  const summary = visible.join(", ");

  return remainder > 0 ? `${summary} 외 ${remainder}개` : summary || "-";
}
