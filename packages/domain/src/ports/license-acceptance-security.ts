export interface IssuedLicenseAcceptanceToken {
  token: string;
  tokenHash: string;
}

export interface LicenseAcceptanceSecurity {
  issueToken(): IssuedLicenseAcceptanceToken;
  sha256(value: string): string;
  verifyToken(token: string, expectedHash: string): boolean;
}
