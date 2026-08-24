import { readFile, stat } from "node:fs/promises";

import type { EvidencePackageResponse } from "@artist-guild/contracts";
import { OpenSslRfc3161ArchivedProofVerifier } from "@artist-guild/infrastructure";

const HELP = `Usage:
  pnpm evidence:tsa:verify-archive -- \\
    --package <evidence-package.json> --ca-file <pem> \\
    [--openssl-path <path>] [--openssl-timeout-ms <100..120000>]

The command revalidates the manifest timestamp request/response, signer chain,
and archived CRL or OCSP proof. It never prints raw certificates or file paths.
`;

async function main(): Promise<void> {
  const values = process.argv.slice(2);
  if (values.includes("--help")) {
    process.stdout.write(HELP);
    return;
  }
  const args = parseArguments(values);
  const packagePath = required(args, "package");
  const packageStats = await stat(packagePath);
  if (!packageStats.isFile() || packageStats.size < 2 || packageStats.size > 16 * 1024 * 1024) {
    throw new Error("증거 패키지 JSON 파일 크기가 올바르지 않습니다.");
  }
  const parsed: unknown = JSON.parse(await readFile(packagePath, "utf8"));
  if (!isEvidencePackageShape(parsed) || !parsed.timestamp) {
    throw new Error("RFC 3161 timestamp가 있는 증거 패키지가 필요합니다.");
  }
  const verifier = new OpenSslRfc3161ArchivedProofVerifier({
    commandTimeoutMs: positiveInteger(
      optional(args, "openssl-timeout-ms"),
      15_000,
    ),
    ...(optional(args, "openssl-path")
      ? { opensslPath: optional(args, "openssl-path")! }
      : {}),
  });
  const result = await verifier.verify({
    caFile: required(args, "ca-file"),
    integrity: parsed.integrity,
    proof: parsed.timestamp,
  });
  process.stdout.write(`${JSON.stringify({
    ...result,
    event: "evidence_tsa_archive_verified",
  })}\n`);
}

function parseArguments(values: string[]): Map<string, string> {
  const allowed = new Set([
    "ca-file",
    "openssl-path",
    "openssl-timeout-ms",
    "package",
  ]);
  const parsed = new Map<string, string>();
  for (let index = 0; index < values.length; index += 2) {
    const token = values[index];
    const value = values[index + 1];
    if (!token?.startsWith("--") || !value || value.startsWith("--")) {
      throw new Error("TSA archive 검증 인자 형식이 올바르지 않습니다.");
    }
    const name = token.slice(2);
    if (!allowed.has(name) || parsed.has(name)) {
      throw new Error(`TSA archive 검증 option이 올바르지 않습니다: --${name}`);
    }
    parsed.set(name, value);
  }
  return parsed;
}

function required(args: Map<string, string>, name: string): string {
  const value = optional(args, name);
  if (!value) throw new Error(`--${name} 값이 필요합니다.`);
  return value;
}

function optional(args: Map<string, string>, name: string): string | undefined {
  return args.get(name)?.trim() || undefined;
}

function positiveInteger(value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 100 || parsed > 120_000) {
    throw new Error("OpenSSL 제한 시간은 100~120000ms여야 합니다.");
  }
  return parsed;
}

function isEvidencePackageShape(value: unknown): value is EvidencePackageResponse {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return Boolean(
    record.integrity &&
      typeof record.integrity === "object" &&
      record.manifest &&
      typeof record.manifest === "object" &&
      (!record.timestamp || typeof record.timestamp === "object"),
  );
}

void main().catch(() => {
  process.stderr.write(
    '{"event":"evidence_tsa_archive_verification_failed","code":"verification_failed"}\n',
  );
  process.exitCode = 1;
});
