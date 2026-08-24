import { DomainForbiddenError, type CaseResponseDeliveryWebhookVerifier, type VerifyCaseResponseDeliveryWebhookInput } from "@artist-guild/domain";
import { HmacLicenseSignatureWebhookVerifier, canonicalLicenseSignatureWebhookJson, type HmacLicenseSignatureWebhookVerifierOptions, type LicenseSignatureSecretSource } from "../license-signature/hmac-license-signature-webhook-verifier.js";
import type { RuntimeSecretResolver } from "../secrets/runtime-secret-resolver.js";

export class HmacCaseResponseDeliveryWebhookVerifier implements CaseResponseDeliveryWebhookVerifier {
  private readonly delegate: HmacLicenseSignatureWebhookVerifier;
  constructor(providerId: string, secret: string | Uint8Array, options: HmacLicenseSignatureWebhookVerifierOptions = {}) {
    this.delegate = new HmacLicenseSignatureWebhookVerifier(providerId, secret, options);
  }
  async verify(input: VerifyCaseResponseDeliveryWebhookInput) {
    try { return await this.delegate.verify(input); }
    catch { throw new DomainForbiddenError("대응 발송 webhook 인증 정보가 올바르지 않습니다."); }
  }
}

export class SecretResolvingCaseResponseDeliveryWebhookVerifier implements CaseResponseDeliveryWebhookVerifier {
  constructor(
    private readonly providerId: string,
    private readonly activeSecret: LicenseSignatureSecretSource,
    private readonly verificationSecrets: readonly LicenseSignatureSecretSource[],
    private readonly secrets: RuntimeSecretResolver,
    private readonly options: Omit<HmacLicenseSignatureWebhookVerifierOptions, "verificationSecrets"> = {},
  ) {}
  async verify(input: VerifyCaseResponseDeliveryWebhookInput) {
    try {
      const resolved = await Promise.all([this.activeSecret, ...this.verificationSecrets].map((source) => "reference" in source ? this.secrets.resolve(source.reference) : source.value));
      const [active, ...previous] = resolved;
      if (!active) throw new Error("missing active secret");
      return new HmacCaseResponseDeliveryWebhookVerifier(this.providerId, active, { ...this.options, verificationSecrets: previous }).verify(input);
    } catch { throw new DomainForbiddenError("대응 발송 webhook 인증 정보가 올바르지 않습니다."); }
  }
}

export class DisabledCaseResponseDeliveryWebhookVerifier implements CaseResponseDeliveryWebhookVerifier {
  async verify(): Promise<never> { throw new DomainForbiddenError("대응 발송 webhook 검증기가 구성되지 않았습니다."); }
}

export const canonicalCaseResponseDeliveryWebhookJson = canonicalLicenseSignatureWebhookJson;
