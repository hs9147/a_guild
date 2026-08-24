import type {
  VaultFileFailureCode,
  VaultFileKind,
  VaultFileVisibility,
  VaultFileResponse,
} from "@artist-guild/contracts";

import { DomainValidationError } from "../errors.js";
import type { MalwareScanResult } from "../ports/malware-scanner.js";
import type { VaultFormatValidationResult } from "../ports/vault-format-validator.js";
import type { WorkDependencies } from "./work.js";

export interface CreateVaultFileCommand {
  clientSha256?: string;
  contentType: string;
  expectedSizeBytes: number;
  expiresAt: string;
  fileKind: VaultFileKind;
  fileName: string;
  objectKey: string;
  versionNumber: number;
  visibility?: VaultFileVisibility;
  visibilityChangedBySubject?: string;
  workId: string;
  workspaceId: string;
}

export interface VaultFileInspection {
  contentType: string;
  detectedContentType: string | null;
  sha256: string;
  sizeBytes: number;
}

export interface VaultFileSnapshot extends VaultFileResponse {
  derivativeObjectKey?: string;
  objectKey: string;
}

export interface VaultDerivativeRecord {
  contentType: string;
  height: number;
  objectKey: string;
  processor: string;
  sha256: string;
  sizeBytes: number;
  width: number;
}

export type VaultFileDependencies = WorkDependencies;

export class VaultFile {
  private constructor(private readonly state: VaultFileSnapshot) {}

  static create(
    command: CreateVaultFileCommand,
    dependencies: VaultFileDependencies,
  ): VaultFile {
    const now = dependencies.clock.now().toISOString();
    const fileName = normalizeFileName(command.fileName);
    const contentType = normalizeContentType(command.contentType);
    const clientSha256 = command.clientSha256?.trim().toLowerCase();

    if (
      !Number.isSafeInteger(command.expectedSizeBytes) ||
      command.expectedSizeBytes <= 0
    ) {
      throw new DomainValidationError(
        "파일 크기는 안전한 정수여야 합니다.",
      );
    }

    if (
      !Number.isSafeInteger(command.versionNumber) ||
      command.versionNumber <= 0
    ) {
      throw new DomainValidationError(
        "파일 버전은 안전한 정수여야 합니다.",
      );
    }

    if (clientSha256 && !SHA256_PATTERN.test(clientSha256)) {
      throw new DomainValidationError(
        "클라이언트 SHA-256은 64자리 16진수여야 합니다.",
      );
    }

    const expiresAt = new Date(command.expiresAt);

    if (Number.isNaN(expiresAt.getTime())) {
      throw new DomainValidationError(
        "업로드 만료 시각이 올바르지 않습니다.",
      );
    }

    const state: VaultFileSnapshot = {
      contentType,
      createdAt: now,
      expectedSizeBytes: command.expectedSizeBytes,
      expiresAt: expiresAt.toISOString(),
      fileKind: command.fileKind,
      fileName,
      id: dependencies.ids.next(),
      objectKey: requiredText(command.objectKey, "객체 키"),
      status: "pending_upload",
      updatedAt: now,
      versionNumber: command.versionNumber,
      visibility: command.visibility ?? "monitoring",
      visibilityChangedAt: now,
      visibilityChangedBySubject: requiredText(
        command.visibilityChangedBySubject ?? "system",
        "공개 범위 변경 주체",
      ),
      workId: requiredText(command.workId, "작품 식별자"),
      workspaceId: requiredText(
        command.workspaceId,
        "작업공간 식별자",
      ),
    };

    if (clientSha256) {
      state.clientSha256 = clientSha256;
    }

    return new VaultFile(state);
  }

  static restore(snapshot: VaultFileSnapshot): VaultFile {
    const restored = structuredClone(snapshot);
    restored.visibility ??= "monitoring";
    restored.visibilityChangedAt ??= restored.createdAt;
    restored.visibilityChangedBySubject ??= "legacy-migration";
    return new VaultFile(restored);
  }

  changeVisibility(
    visibility: VaultFileVisibility,
    changedBySubject: string,
    dependencies: VaultFileDependencies,
  ): boolean {
    if (!(["private", "monitoring", "public"] as const).includes(visibility)) {
      throw new DomainValidationError("파일 공개 범위가 올바르지 않습니다.");
    }
    if (this.state.visibility === visibility) return false;
    const changedAt = dependencies.clock.now().toISOString();
    this.state.visibility = visibility;
    this.state.visibilityChangedAt = changedAt;
    this.state.visibilityChangedBySubject = requiredText(
      changedBySubject,
      "공개 범위 변경 주체",
    );
    this.state.updatedAt = changedAt;
    return true;
  }

  isPending(): boolean {
    return this.state.status === "pending_upload";
  }

  isQuarantined(): boolean {
    return this.state.status === "quarantined";
  }

  isVerified(): boolean {
    return this.state.status === "verified";
  }

  isValidated(): boolean {
    return this.state.status === "validated";
  }

  isAvailable(): boolean {
    return this.state.status === "available";
  }

  rejectIfExpired(dependencies: VaultFileDependencies): boolean {
    const now = dependencies.clock.now();

    if (
      this.isPending() &&
      now.getTime() > new Date(this.state.expiresAt).getTime()
    ) {
      this.state.updatedAt = now.toISOString();
      this.reject("upload_expired");
      return true;
    }

    return false;
  }

  recordInspection(
    inspection: VaultFileInspection,
    dependencies: VaultFileDependencies,
  ): void {
    if (!this.isPending()) {
      return;
    }

    const now = dependencies.clock.now();
    const receivedAt = now.toISOString();
    const actualContentType = normalizeContentType(
      inspection.contentType,
    );
    const detectedContentType = inspection.detectedContentType
      ? normalizeContentType(inspection.detectedContentType)
      : null;
    const sha256 = inspection.sha256.trim().toLowerCase();

    if (
      !Number.isSafeInteger(inspection.sizeBytes) ||
      inspection.sizeBytes < 0
    ) {
      throw new DomainValidationError(
        "저장소 파일 크기가 올바르지 않습니다.",
      );
    }

    if (!SHA256_PATTERN.test(sha256)) {
      throw new DomainValidationError(
        "저장소 SHA-256 값이 올바르지 않습니다.",
      );
    }

    this.state.actualSizeBytes = inspection.sizeBytes;

    if (detectedContentType) {
      this.state.detectedContentType = detectedContentType;
    }

    this.state.receivedAt = receivedAt;
    this.state.sha256 = sha256;
    this.state.updatedAt = receivedAt;

    if (
      inspection.sizeBytes !== this.state.expectedSizeBytes
    ) {
      this.reject("size_mismatch");
    } else if (actualContentType !== this.state.contentType) {
      this.reject("content_type_mismatch");
    } else if (
      this.state.clientSha256 &&
      this.state.clientSha256 !== sha256
    ) {
      this.reject("checksum_mismatch");
    } else if (!detectedContentType) {
      this.reject("file_signature_unrecognized");
    } else if (detectedContentType !== this.state.contentType) {
      this.reject("file_signature_mismatch");
    } else {
      this.state.status = "quarantined";
    }
  }

  recordMalwareScan(
    result: MalwareScanResult,
    dependencies: VaultFileDependencies,
  ): boolean {
    if (!this.isQuarantined()) {
      return false;
    }

    const completedAt = dependencies.clock.now().toISOString();
    const scanner = normalizedScannerName(result.scanner);

    this.state.malwareScanCompletedAt = completedAt;
    this.state.malwareScanner = scanner;
    this.state.updatedAt = completedAt;

    if (result.verdict === "infected") {
      this.state.failureCode = "malware_detected";
      this.state.malwareThreatName = normalizedThreatName(
        result.threatName,
      );
      this.state.status = "rejected";
    } else {
      this.state.status = "verified";
    }

    return true;
  }

  recordFormatValidation(
    result: VaultFormatValidationResult,
    dependencies: VaultFileDependencies,
  ): boolean {
    if (!this.isVerified()) {
      return false;
    }

    const completedAt = dependencies.clock.now().toISOString();

    this.state.formatValidationCompletedAt = completedAt;
    this.state.formatValidator = normalizedFormatValidator(
      result.validator,
    );
    this.state.updatedAt = completedAt;

    if (result.verdict === "invalid") {
      this.reject(result.failureCode);
    } else {
      this.state.status = "validated";
    }

    return true;
  }

  recordSourceStorage(
    objectKey: string,
    dependencies: VaultFileDependencies,
  ): boolean {
    if (!this.isValidated() || this.state.sourceStoredAt) {
      return false;
    }

    if (this.state.fileKind !== "source" || !this.state.sha256) {
      throw new DomainValidationError(
        "검증된 source 파일만 불변 위치에 저장할 수 있습니다.",
      );
    }

    const normalizedObjectKey = requiredText(objectKey, "source 객체 키");

    if (!normalizedObjectKey.startsWith("source/")) {
      throw new DomainValidationError(
        "source 객체 키는 source/ prefix를 사용해야 합니다.",
      );
    }

    const storedAt = dependencies.clock.now().toISOString();
    this.state.objectKey = normalizedObjectKey;
    this.state.sourceStoredAt = storedAt;
    this.state.updatedAt = storedAt;
    return true;
  }

  recordDerivative(
    derivative: VaultDerivativeRecord,
    dependencies: VaultFileDependencies,
  ): boolean {
    if (this.isAvailable()) {
      return false;
    }

    if (
      !this.isValidated() ||
      !this.state.sourceStoredAt ||
      this.state.fileKind !== "source"
    ) {
      throw new DomainValidationError(
        "불변 저장된 source만 공개 파생본을 기록할 수 있습니다.",
      );
    }

    const objectKey = requiredText(
      derivative.objectKey,
      "공개 파생본 객체 키",
    );
    const contentType = normalizeContentType(derivative.contentType);
    const processor = normalizedProcessorName(derivative.processor);
    const sha256 = derivative.sha256.trim().toLowerCase();

    if (!objectKey.startsWith("public/")) {
      throw new DomainValidationError(
        "공개 파생본 객체 키는 public/ prefix를 사용해야 합니다.",
      );
    }

    if (contentType !== "image/webp") {
      throw new DomainValidationError(
        "공개 파생본은 image/webp 형식이어야 합니다.",
      );
    }

    if (!SHA256_PATTERN.test(sha256)) {
      throw new DomainValidationError(
        "공개 파생본 SHA-256이 올바르지 않습니다.",
      );
    }

    for (const [name, value] of [
      ["크기", derivative.sizeBytes],
      ["너비", derivative.width],
      ["높이", derivative.height],
    ] as const) {
      if (!Number.isSafeInteger(value) || value <= 0) {
        throw new DomainValidationError(
          `공개 파생본 ${name}는 1 이상의 정수여야 합니다.`,
        );
      }
    }

    const createdAt = dependencies.clock.now().toISOString();
    this.state.derivativeContentType = contentType;
    this.state.derivativeCreatedAt = createdAt;
    this.state.derivativeHeight = derivative.height;
    this.state.derivativeObjectKey = objectKey;
    this.state.derivativeProcessor = processor;
    this.state.derivativeSha256 = sha256;
    this.state.derivativeSizeBytes = derivative.sizeBytes;
    this.state.derivativeWidth = derivative.width;
    this.state.status = "available";
    this.state.updatedAt = createdAt;
    return true;
  }

  snapshot(): VaultFileSnapshot {
    return structuredClone(this.state);
  }

  response(): VaultFileResponse {
    const {
      derivativeObjectKey: _derivativeObjectKey,
      objectKey: _objectKey,
      ...response
    } = this.snapshot();
    return response;
  }

  private reject(failureCode: VaultFileFailureCode): void {
    this.state.failureCode = failureCode;
    this.state.status = "rejected";
  }
}

const SHA256_PATTERN = /^[a-f0-9]{64}$/;

function normalizeFileName(value: string): string {
  const segments = value.trim().replaceAll("\\", "/").split("/");
  const fileName = segments.at(-1)?.trim() ?? "";

  if (
    fileName.length === 0 ||
    fileName.length > 255 ||
    /[\u0000-\u001f\u007f]/.test(fileName)
  ) {
    throw new DomainValidationError("파일명이 올바르지 않습니다.");
  }

  return fileName;
}

function normalizeContentType(value: string): string {
  const contentType = value.split(";", 1)[0]?.trim().toLowerCase() ?? "";

  if (contentType.length === 0 || contentType.length > 255) {
    throw new DomainValidationError(
      "파일 Content-Type이 올바르지 않습니다.",
    );
  }

  return contentType;
}

function requiredText(value: string, field: string): string {
  const normalized = value.trim();

  if (normalized.length === 0) {
    throw new DomainValidationError(`${field}가 필요합니다.`);
  }

  return normalized;
}

function normalizedScannerName(value: string): string {
  const scanner = value.trim();

  if (scanner.length === 0 || scanner.length > 100) {
    throw new DomainValidationError(
      "악성 파일 검사기 이름이 올바르지 않습니다.",
    );
  }

  return scanner;
}

function normalizedThreatName(value: string): string {
  const threatName = value.trim();

  if (threatName.length === 0 || threatName.length > 255) {
    throw new DomainValidationError(
      "악성 파일 탐지명이 올바르지 않습니다.",
    );
  }

  return threatName;
}

function normalizedFormatValidator(value: string): string {
  const validator = value.trim();

  if (validator.length === 0 || validator.length > 100) {
    throw new DomainValidationError(
      "파일 형식 검사기 이름이 올바르지 않습니다.",
    );
  }

  return validator;
}

function normalizedProcessorName(value: string): string {
  const processor = value.trim();

  if (processor.length === 0 || processor.length > 100) {
    throw new DomainValidationError(
      "파생본 처리기 이름이 올바르지 않습니다.",
    );
  }

  return processor;
}
