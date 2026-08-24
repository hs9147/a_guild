import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { createServer, type IncomingMessage } from "node:http";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import { evidenceTimestampCommitmentSha256 } from "@artist-guild/domain";

import {
  HttpRfc3161EvidenceTimestampAuthority,
  OpenSslRfc3161Processor,
  OpenSslRfc3161CertificateStatusCollector,
  OpenSslRfc3161ArchivedProofVerifier,
  InMemoryCryptographicOperations,
  type Rfc3161Processor,
} from "../src/index.js";

const servers: ReturnType<typeof createServer>[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        ),
    ),
  );
});

describe("RFC 3161 evidence timestamp authority", () => {
  it("posts a nonce-bearing query and returns only a locally verified proof", async () => {
    const query = Uint8Array.from([0x30, 0x03, 0x02, 0x01, 0x01]);
    const token = Uint8Array.from([0x30, 0x04, 0x02, 0x02, 0x12, 0x34]);
    const certificate = Uint8Array.from([0x30, 0x01, 0x02]);
    const crl = Uint8Array.from([0x30, 0x01, 0x03]);
    const requests: Array<{
      authorization?: string;
      body: Uint8Array;
      contentType?: string;
    }> = [];
    const url = await listen(async (request, response) => {
      requests.push({
        ...(request.headers.authorization
          ? { authorization: request.headers.authorization }
          : {}),
        body: await readRequest(request),
        ...(request.headers["content-type"]
          ? { contentType: request.headers["content-type"] }
          : {}),
      });
      response.writeHead(200, {
        "content-type": "application/timestamp-reply",
      });
      response.end(token);
    });
    const processor: Rfc3161Processor = {
      async createQuery(digest, policyOid) {
        expect(digest).toBe("a".repeat(64));
        expect(policyOid).toBe("1.2.3.4");
        return query;
      },
      async verifyResponse(receivedQuery, receivedToken, caFile) {
        expect(receivedQuery).toEqual(query);
        expect(receivedToken).toEqual(token);
        expect(caFile).toBe("/trusted/tsa-ca.pem");
        return {
          generatedAt: "2026-08-24T00:00:01.000Z",
          policyOid: "1.2.3.4",
          serialNumber: "0x1234",
        };
      },
    };
    const observed = new InMemoryCryptographicOperations({
      configured: { tsa: true },
    });
    const authority = new HttpRfc3161EvidenceTimestampAuthority(
      "tsa-test",
      url,
      "/trusted/tsa-ca.pem",
      {
        authToken: "private-token",
        certificateStatusCollector: {
          async collect(input) {
            expect(input).toMatchObject({
              caFile: "/trusted/tsa-ca.pem",
              query,
              response: token,
              timestampGeneratedAt: "2026-08-24T00:00:01.000Z",
            });
            return {
              checkedAt: "2026-08-24T00:00:02.000Z",
              crls: [{
                contentBase64: Buffer.from(crl).toString("base64"),
                nextUpdate: "2026-08-25T00:00:00.000Z",
                sha256: sha256(crl),
                thisUpdate: "2026-08-24T00:00:00.000Z",
              }],
              issuerCertificateBase64: Buffer.from(certificate).toString("base64"),
              issuerCertificateSha256: sha256(certificate),
              method: "crl",
              signerCertificateBase64: Buffer.from(certificate).toString("base64"),
              signerCertificateSha256: sha256(certificate),
              status: "good",
            };
          },
        },
        now: () => new Date("2026-08-24T00:00:02.000Z"),
        observer: observed,
        policyOid: "1.2.3.4",
        processor,
        requireHttps: false,
      },
    );

    const proof = await authority.timestamp(
      "a".repeat(64),
      "2026-08-24T00:00:00.000Z",
    );

    expect(requests).toEqual([
      {
        authorization: "Bearer private-token",
        body: query,
        contentType: "application/timestamp-query",
      },
    ]);
    expect(proof).toEqual({
      authority: "tsa-test",
      certificateStatus: {
        checkedAt: "2026-08-24T00:00:02.000Z",
        crls: [{
          contentBase64: Buffer.from(crl).toString("base64"),
          nextUpdate: "2026-08-25T00:00:00.000Z",
          sha256: sha256(crl),
          thisUpdate: "2026-08-24T00:00:00.000Z",
        }],
        issuerCertificateBase64: Buffer.from(certificate).toString("base64"),
        issuerCertificateSha256: sha256(certificate),
        method: "crl",
        signerCertificateBase64: Buffer.from(certificate).toString("base64"),
        signerCertificateSha256: sha256(certificate),
        status: "good",
      },
      commitmentSha256: "a".repeat(64),
      generatedAt: "2026-08-24T00:00:01.000Z",
      hashAlgorithm: "sha256",
      policyOid: "1.2.3.4",
      requestBase64: Buffer.from(query).toString("base64"),
      requestSha256: sha256(query),
      responseBase64: Buffer.from(token).toString("base64"),
      responseSha256: sha256(token),
      serialNumber: "0x1234",
      verifiedAt: "2026-08-24T00:00:02.000Z",
    });
    expect(observed.status().services.tsa.counts).toEqual({
      attempted: 4,
      failed: 0,
      succeeded: 4,
    });
  });

  it("rejects an untrusted response type before invoking cryptographic verification", async () => {
    let verificationCalls = 0;
    const url = await listen((_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end("{}");
    });
    const authority = new HttpRfc3161EvidenceTimestampAuthority(
      "tsa-test",
      url,
      "/trusted/tsa-ca.pem",
      {
        processor: {
          async createQuery() {
            return Uint8Array.from([1]);
          },
          async verifyResponse() {
            verificationCalls += 1;
            throw new Error("호출되면 안 됩니다.");
          },
        },
        requireHttps: false,
      },
    );

    await expect(
      authority.timestamp(
        "b".repeat(64),
        new Date().toISOString(),
      ),
    ).rejects.toThrow(/Content-Type/u);
    expect(verificationCalls).toBe(0);
  });

  it("rejects a cryptographically valid response whose trusted time is implausible", async () => {
    const url = await listen((_request, response) => {
      response.writeHead(200, {
        "content-type": "application/timestamp-reply",
      });
      response.end(Uint8Array.from([1, 2, 3]));
    });
    const authority = new HttpRfc3161EvidenceTimestampAuthority(
      "tsa-test",
      url,
      "/trusted/tsa-ca.pem",
      {
        maxClockSkewMs: 1_000,
        now: () => new Date("2026-08-24T00:00:02.000Z"),
        processor: {
          async createQuery() {
            return Uint8Array.from([1]);
          },
          async verifyResponse() {
            return {
              generatedAt: "2026-08-23T23:59:00.000Z",
              policyOid: "1.2.3.4",
              serialNumber: "1",
            };
          },
        },
        requireHttps: false,
      },
    );

    await expect(
      authority.timestamp(
        "c".repeat(64),
        "2026-08-24T00:00:00.000Z",
      ),
    ).rejects.toThrow(/생성 시각/u);
  });

  it("creates and verifies a real nonce-bound RFC 3161 response with OpenSSL", async () => {
    const directory = await mkdtemp(join(tmpdir(), "artist-guild-tsa-test-"));
    const caKey = join(directory, "ca.key");
    const caCert = join(directory, "ca.pem");
    const tsaKey = join(directory, "tsa.key");
    const tsaCsr = join(directory, "tsa.csr");
    const tsaCert = join(directory, "tsa.pem");
    const extensions = join(directory, "tsa.ext");
    const config = join(directory, "tsa.cnf");
    const serial = join(directory, "tsa-serial");
    const queryPath = join(directory, "request.tsq");
    const responsePath = join(directory, "response.tsr");
    const caConfig = join(directory, "ca.cnf");
    const caDatabase = join(directory, "index.txt");
    const caSerial = join(directory, "ca-serial");
    const crlNumber = join(directory, "crlnumber");
    const crlPath = join(directory, "ca.crl");
    const newCertsDirectory = join(directory, "newcerts");
    try {
      await run("openssl", [
        "req", "-x509", "-newkey", "rsa:2048", "-nodes",
        "-keyout", caKey, "-out", caCert, "-days", "1",
        "-subj", "/CN=Artist Guild Test TSA CA",
      ]);
      await run("openssl", [
        "req", "-new", "-newkey", "rsa:2048", "-nodes",
        "-keyout", tsaKey, "-out", tsaCsr,
        "-subj", "/CN=Artist Guild Test TSA",
      ]);
      await writeFile(
        extensions,
        [
          "basicConstraints=critical,CA:FALSE",
          "keyUsage=critical,digitalSignature",
          "extendedKeyUsage=critical,timeStamping",
          "subjectKeyIdentifier=hash",
          "authorityKeyIdentifier=keyid,issuer",
          "",
        ].join("\n"),
      );
      await run("openssl", [
        "x509", "-req", "-in", tsaCsr, "-CA", caCert,
        "-CAkey", caKey, "-CAcreateserial", "-out", tsaCert,
        "-days", "1", "-sha256", "-extfile", extensions,
      ]);
      await mkdir(newCertsDirectory);
      const tsaSerial = (await runOutput("openssl", [
        "x509", "-in", tsaCert, "-serial", "-noout",
      ])).trim().replace(/^serial=/u, "");
      const tsaExpiresAt = new Date(
        (await runOutput("openssl", [
          "x509", "-in", tsaCert, "-enddate", "-noout",
        ])).trim().replace(/^notAfter=/u, ""),
      );
      await writeFile(
        caDatabase,
        `V\t${opensslIndexTime(tsaExpiresAt)}\t\t${tsaSerial}\tunknown\t/CN=Artist Guild Test TSA\n`,
      );
      await writeFile(caSerial, "1000\n");
      await writeFile(crlNumber, "1000\n");
      await writeFile(
        caConfig,
        [
          "[ca]",
          "default_ca=CA_default",
          "[CA_default]",
          `database=${caDatabase}`,
          `new_certs_dir=${newCertsDirectory}`,
          `certificate=${caCert}`,
          `private_key=${caKey}`,
          `serial=${caSerial}`,
          `crlnumber=${crlNumber}`,
          "default_md=sha256",
          "default_days=1",
          "default_crl_days=1",
          "policy=policy_any",
          "[policy_any]",
          "commonName=supplied",
          "",
        ].join("\n"),
      );
      await run("openssl", [
        "ca", "-config", caConfig, "-gencrl", "-out", crlPath,
        "-batch",
      ]);
      await writeFile(serial, "01\n");
      await writeFile(
        config,
        [
          "[tsa]",
          "default_tsa=tsa_config",
          "[tsa_config]",
          `serial=${serial}`,
          "crypto_device=builtin",
          `signer_cert=${tsaCert}`,
          `certs=${caCert}`,
          `signer_key=${tsaKey}`,
          "signer_digest=sha256",
          "default_policy=1.2.3.4",
          "other_policies=1.2.3.5",
          "digests=sha256",
          "accuracy=secs:1",
          "ordering=yes",
          "tsa_name=yes",
          "ess_cert_id_chain=yes",
          "",
        ].join("\n"),
      );
      const processor = new OpenSslRfc3161Processor();
      const integrity = {
        algorithm: "hmac-sha256" as const,
        keyId: "archive-test-key",
        manifestSha256: "d".repeat(64),
        signature: "e".repeat(64),
      };
      const commitmentSha256 = evidenceTimestampCommitmentSha256(integrity);
      const query = await processor.createQuery(
        commitmentSha256,
        "1.2.3.4",
      );
      await writeFile(queryPath, query);
      await run("openssl", [
        "ts", "-reply", "-config", config, "-queryfile", queryPath,
        "-out", responsePath,
      ]);
      const response = new Uint8Array(await readFile(responsePath));

      const metadata = await processor.verifyResponse(
        query,
        response,
        caCert,
      );

      expect(metadata).toMatchObject({
        policyOid: "1.2.3.4",
        serialNumber: expect.stringMatching(/^0x[A-Fa-f0-9]+$/u),
      });
      expect(Date.parse(metadata.generatedAt)).toBeGreaterThan(0);
      const status =
        await new OpenSslRfc3161CertificateStatusCollector({
          crlFiles: [crlPath],
          mode: "crl",
        }).collect({
          caFile: caCert,
          query,
          response,
          timestampGeneratedAt: metadata.generatedAt,
        });
      expect(status).toMatchObject({
        crls: [
          {
            sha256: expect.stringMatching(/^[a-f0-9]{64}$/u),
          },
        ],
        method: "crl",
        status: "good",
      });
      const ocspRequestPath = join(directory, "responder-request.ocsp");
      const ocspResponsePath = join(directory, "responder-response.ocsp");
      const ocspUrl = await listen(async (request, responseMessage) => {
        await writeFile(ocspRequestPath, await readRequest(request));
        await run("openssl", [
          "ocsp",
          "-index",
          caDatabase,
          "-rsigner",
          caCert,
          "-rkey",
          caKey,
          "-CA",
          caCert,
          "-reqin",
          ocspRequestPath,
          "-respout",
          ocspResponsePath,
        ]);
        responseMessage.writeHead(200, {
          "content-type": "application/ocsp-response",
        });
        responseMessage.end(await readFile(ocspResponsePath));
      });
      const ocspStatus =
        await new OpenSslRfc3161CertificateStatusCollector({
          mode: "ocsp",
          ocspUrl,
          requireHttps: false,
        }).collect({
          caFile: caCert,
          query,
          response,
          timestampGeneratedAt: metadata.generatedAt,
        });
      expect(ocspStatus).toMatchObject({
        method: "ocsp",
        requestSha256: expect.stringMatching(/^[a-f0-9]{64}$/u),
        responseSha256: expect.stringMatching(/^[a-f0-9]{64}$/u),
        status: "good",
      });
      const archivedVerifier = new OpenSslRfc3161ArchivedProofVerifier();
      const commonProof = {
        authority: "archive-test-tsa",
        commitmentSha256,
        generatedAt: metadata.generatedAt,
        hashAlgorithm: "sha256" as const,
        policyOid: metadata.policyOid,
        requestBase64: Buffer.from(query).toString("base64"),
        requestSha256: sha256(query),
        responseBase64: Buffer.from(response).toString("base64"),
        responseSha256: sha256(response),
        serialNumber: metadata.serialNumber,
        verifiedAt: metadata.generatedAt,
      };
      await expect(archivedVerifier.verify({
        caFile: caCert,
        integrity,
        proof: { ...commonProof, certificateStatus: status },
      })).resolves.toMatchObject({
        certificateStatusMethod: "crl",
        certificateStatusVerified: true,
        verified: true,
      });
      await expect(archivedVerifier.verify({
        caFile: caCert,
        integrity,
        proof: { ...commonProof, certificateStatus: ocspStatus },
      })).resolves.toMatchObject({
        certificateStatusMethod: "ocsp",
        certificateStatusVerified: true,
        verified: true,
      });
      await expect(archivedVerifier.verify({
        caFile: tsaCert,
        integrity,
        proof: { ...commonProof, certificateStatus: status },
      })).rejects.toThrow();
      const archivedPackagePath = join(directory, "archived-package.json");
      await writeFile(
        archivedPackagePath,
        JSON.stringify({
          integrity,
          manifest: {},
          timestamp: { ...commonProof, certificateStatus: status },
        }),
      );
      const archiveCliOutput = await runOutput("pnpm", [
        "exec",
        "tsx",
        join(process.cwd(), "../../scripts/evidence-tsa-verify-archive.ts"),
        "--package",
        archivedPackagePath,
        "--ca-file",
        caCert,
      ]);
      expect(JSON.parse(archiveCliOutput)).toMatchObject({
        certificateStatusMethod: "crl",
        event: "evidence_tsa_archive_verified",
        verified: true,
      });
      expect(archiveCliOutput).not.toContain(directory);

      const preflightQueryPath = join(directory, "preflight-request.tsq");
      const preflightResponsePath = join(directory, "preflight-response.tsr");
      const preflightUrl = await listen(async (request, responseMessage) => {
        await writeFile(preflightQueryPath, await readRequest(request));
        await run("openssl", [
          "ts",
          "-reply",
          "-config",
          config,
          "-queryfile",
          preflightQueryPath,
          "-out",
          preflightResponsePath,
        ]);
        responseMessage.writeHead(200, {
          "content-type": "application/timestamp-reply",
        });
        responseMessage.end(await readFile(preflightResponsePath));
      });
      const preflightCliOutput = await runOutput("pnpm", [
        "exec",
        "tsx",
        join(process.cwd(), "../../scripts/evidence-tsa-preflight.ts"),
        "--authority",
        "rotation-test-tsa",
        "--url",
        preflightUrl,
        "--ca-file",
        caCert,
        "--policy-oid",
        "1.2.3.4",
        "--status-mode",
        "crl",
        "--crl-file",
        crlPath,
        "--allow-http",
      ]);
      expect(JSON.parse(preflightCliOutput)).toMatchObject({
        authority: "rotation-test-tsa",
        certificateStatus: { method: "crl", status: "good" },
        event: "evidence_tsa_preflight_succeeded",
        policyOid: "1.2.3.4",
      });
      expect(preflightCliOutput).not.toContain(directory);
    } finally {
      await rm(directory, { force: true, recursive: true });
    }
  }, 30_000);
});

async function listen(
  handler: Parameters<typeof createServer>[0],
): Promise<string> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("listen failed");
  return `http://127.0.0.1:${address.port}/timestamp`;
}

async function readRequest(request: IncomingMessage): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return Uint8Array.from(Buffer.concat(chunks));
}

function sha256(value: Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function run(file: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 15_000 }, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function runOutput(file: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 15_000 }, (error, stdout) => {
      if (error) reject(error);
      else resolve(stdout);
    });
  });
}

function opensslIndexTime(value: Date): string {
  const two = (part: number) => String(part).padStart(2, "0");
  return [
    two(value.getUTCFullYear() % 100),
    two(value.getUTCMonth() + 1),
    two(value.getUTCDate()),
    two(value.getUTCHours()),
    two(value.getUTCMinutes()),
    two(value.getUTCSeconds()),
    "Z",
  ].join("");
}
