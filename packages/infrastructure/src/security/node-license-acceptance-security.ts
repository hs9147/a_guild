import {
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

import type {
  IssuedLicenseAcceptanceToken,
  LicenseAcceptanceSecurity,
} from "@artist-guild/domain";

export class NodeLicenseAcceptanceSecurity
  implements LicenseAcceptanceSecurity
{
  issueToken(): IssuedLicenseAcceptanceToken {
    const token = randomBytes(32).toString("base64url");
    return { token, tokenHash: this.sha256(token) };
  }

  sha256(value: string): string {
    return createHash("sha256").update(value, "utf8").digest("hex");
  }

  verifyToken(token: string, expectedHash: string): boolean {
    if (
      token.length < 32 ||
      token.length > 256 ||
      !/^[a-f0-9]{64}$/u.test(expectedHash)
    ) {
      return false;
    }
    const actual = Buffer.from(this.sha256(token), "hex");
    const expected = Buffer.from(expectedHash, "hex");
    return (
      actual.byteLength === expected.byteLength &&
      timingSafeEqual(actual, expected)
    );
  }
}
