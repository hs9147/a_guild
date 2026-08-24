import { randomBytes } from "node:crypto";

import {
  HttpRfc3161EvidenceTimestampAuthority,
  OpenSslRfc3161CertificateStatusCollector,
  OpenSslRfc3161Processor,
} from "@artist-guild/infrastructure";

const HELP = `Usage:
  pnpm evidence:tsa:preflight -- \\
    --authority <id> --url <https-url> --ca-file <pem> \\
    [--policy-oid <oid>] [--status-mode crl --crl-file <path> ...] \\
    [--status-mode ocsp --ocsp-url <https-url>]

Authentication:
  Set EVIDENCE_TSA_AUTH_TOKEN in the environment. The token is never printed.

Test-only HTTP:
  --allow-http is rejected when NODE_ENV=production.
`;

async function main(): Promise<void> {
  if (process.argv.slice(2).includes("--help")) {
    process.stdout.write(HELP);
    return;
  }
  const args = parseArguments(process.argv.slice(2));
  const allowHttp = args.flags.has("allow-http");
  if (allowHttp && process.env.NODE_ENV === "production") {
    throw new Error("운영 환경에서는 HTTP TSA preflight를 허용하지 않습니다.");
  }
  const opensslPath = optionalSingle(args, "openssl-path");
  const commandTimeoutMs = positiveInteger(
    optionalSingle(args, "openssl-timeout-ms"),
    15_000,
  );
  const statusMode = optionalSingle(args, "status-mode");
  if (statusMode && statusMode !== "crl" && statusMode !== "ocsp") {
    throw new Error("--status-mode은 crl 또는 ocsp여야 합니다.");
  }
  const crlFiles = args.values.get("crl-file") ?? [];
  const ocspUrl = optionalSingle(args, "ocsp-url");
  if (statusMode === "crl" && crlFiles.length === 0) {
    throw new Error("CRL preflight에는 --crl-file이 필요합니다.");
  }
  if (statusMode === "ocsp" && !ocspUrl) {
    throw new Error("OCSP preflight에는 --ocsp-url이 필요합니다.");
  }
  if (!statusMode && (crlFiles.length > 0 || ocspUrl)) {
    throw new Error("상태 자료에는 --status-mode이 필요합니다.");
  }
  if (statusMode !== "crl" && crlFiles.length > 0) {
    throw new Error("--crl-file은 CRL mode에서만 사용할 수 있습니다.");
  }
  if (statusMode !== "ocsp" && ocspUrl) {
    throw new Error("--ocsp-url은 OCSP mode에서만 사용할 수 있습니다.");
  }
  const collector = statusMode === "crl"
    ? new OpenSslRfc3161CertificateStatusCollector({
        commandTimeoutMs,
        crlFiles,
        mode: "crl",
        ...(opensslPath ? { opensslPath } : {}),
      })
    : statusMode === "ocsp" && ocspUrl
      ? new OpenSslRfc3161CertificateStatusCollector({
          commandTimeoutMs,
          mode: "ocsp",
          ocspUrl,
          ...(opensslPath ? { opensslPath } : {}),
          requireHttps: !allowHttp,
        })
      : undefined;
  const policyOid = optionalSingle(args, "policy-oid");
  const authority = new HttpRfc3161EvidenceTimestampAuthority(
    requiredSingle(args, "authority"),
    requiredSingle(args, "url"),
    requiredSingle(args, "ca-file"),
    {
      ...(process.env.EVIDENCE_TSA_AUTH_TOKEN?.trim()
        ? { authToken: process.env.EVIDENCE_TSA_AUTH_TOKEN.trim() }
        : {}),
      ...(collector ? { certificateStatusCollector: collector } : {}),
      ...(policyOid ? { policyOid } : {}),
      processor: new OpenSslRfc3161Processor({
        commandTimeoutMs,
        ...(opensslPath ? { opensslPath } : {}),
      }),
      requireHttps: !allowHttp,
    },
  );
  const requestedAt = new Date().toISOString();
  const proof = await authority.timestamp(
    randomBytes(32).toString("hex"),
    requestedAt,
  );
  process.stdout.write(`${JSON.stringify({
    authority: proof.authority,
    certificateStatus: proof.certificateStatus
      ? {
          checkedAt: proof.certificateStatus.checkedAt,
          method: proof.certificateStatus.method,
          status: proof.certificateStatus.status,
        }
      : null,
    event: "evidence_tsa_preflight_succeeded",
    generatedAt: proof.generatedAt,
    policyOid: proof.policyOid,
    requestSha256: proof.requestSha256,
    responseSha256: proof.responseSha256,
    serialNumber: proof.serialNumber,
    verifiedAt: proof.verifiedAt,
  })}\n`);
}

interface ParsedArguments {
  flags: Set<string>;
  values: Map<string, string[]>;
}

function parseArguments(values: string[]): ParsedArguments {
  const allowedValues = new Set([
    "authority",
    "ca-file",
    "crl-file",
    "ocsp-url",
    "openssl-path",
    "openssl-timeout-ms",
    "policy-oid",
    "status-mode",
    "url",
  ]);
  const flags = new Set<string>();
  const parsed = new Map<string, string[]>();
  for (let index = 0; index < values.length; index += 1) {
    const token = values[index]!;
    if (token === "--allow-http") {
      flags.add("allow-http");
      continue;
    }
    if (!token.startsWith("--")) {
      throw new Error(`알 수 없는 TSA preflight 인자입니다: ${token}`);
    }
    const name = token.slice(2);
    if (!allowedValues.has(name)) {
      throw new Error(`알 수 없는 TSA preflight option입니다: --${name}`);
    }
    const value = values[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`--${name} 값이 필요합니다.`);
    }
    const previous = parsed.get(name) ?? [];
    previous.push(value);
    parsed.set(name, previous);
    index += 1;
  }
  return { flags, values: parsed };
}

function requiredSingle(args: ParsedArguments, name: string): string {
  const value = optionalSingle(args, name);
  if (!value) throw new Error(`--${name} 값이 필요합니다.`);
  return value;
}

function optionalSingle(
  args: ParsedArguments,
  name: string,
): string | undefined {
  const values = args.values.get(name);
  if (!values || values.length === 0) return undefined;
  if (values.length !== 1) {
    throw new Error(`--${name}은 한 번만 지정할 수 있습니다.`);
  }
  return values[0]!.trim() || undefined;
}

function positiveInteger(value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 100 || parsed > 120_000) {
    throw new Error("OpenSSL 제한 시간은 100~120000ms여야 합니다.");
  }
  return parsed;
}

void main().catch(() => {
  process.stderr.write(
    '{"event":"evidence_tsa_preflight_failed","code":"verification_failed"}\n',
  );
  process.exitCode = 1;
});
