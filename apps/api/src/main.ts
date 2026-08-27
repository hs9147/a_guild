import {
  AwsKmsEd25519EvidenceManifestIntegrity,
  createPostgresPool,
  createPostgresRepositories,
  DocuSignLicenseSignatureProvider,
  DocuSignJwtAccessTokenResolver,
  DocuSignLicenseSignatureWebhookVerifier,
  Ed25519EvidenceManifestIntegrity,
  EnvironmentAndAwsRuntimeSecretResolver,
  EvidenceManifestIntegrityKeyRing,
  HmacEvidenceManifestIntegrity,
  HmacCaseResponseDeliveryWebhookVerifier,
  HmacLicenseSignatureWebhookVerifier,
  HmacSubscriptionWebhookVerifier,
  InMemoryCryptographicOperations,
  HttpJsonCaseResponseDeliveryProvider,
  HttpJsonWorkspaceEmailInvitationProvider,
  HttpRfc3161EvidenceTimestampAuthority,
  HttpJsonLicenseSignatureProvider,
  PdfLibEvidenceRenderer,
  PdfLibLicenseRenderer,
  OpenSslRfc3161Processor,
  OpenSslRfc3161CertificateStatusCollector,
  S3VaultObjectStore,
  S3CaseCaptureObjectStore,
  S3MonitoringProviderBillingSourceStore,
  S3LicenseSignatureArtifactStore,
  SecretResolvingLicenseSignatureWebhookVerifier,
  SecretResolvingDocuSignLicenseSignatureWebhookVerifier,
  SecretResolvingCaseResponseDeliveryWebhookVerifier,
  SecretResolvingSubscriptionWebhookVerifier,
  SecretResolvingStripeSubscriptionWebhookVerifier,
  StripeSubscriptionWebhookVerifier,
  type StripeSubscriptionPricePlan,
  runPostgresMigrations,
  preparePostgresRuntime,
  SqsJobQueue,
} from "@artist-guild/infrastructure";

import { createAppContext } from "./app-context.js";
import { createOidcAuthenticatorFromEnvironment } from "./auth/oidc-authenticator.js";
import { createTrustedIssuerRegistryFromEnvironment } from "./auth/issuer-registry.js";
import { createServer } from "./server.js";

const host = process.env.API_HOST ?? "127.0.0.1";
const port = Number.parseInt(process.env.API_PORT ?? "4000", 10);
const cursorSigningSecret = process.env.API_CURSOR_SIGNING_SECRET?.trim();
const cursorSigningKeys = cursorSigningKeyRing(
  process.env.API_CURSOR_SIGNING_KEYS_JSON,
);
const cursorTtlMs = positiveInteger(process.env.API_CURSOR_TTL_SECONDS, 86_400) * 1_000;
const cursorMaximumClockSkewMs =
  positiveIntegerOrZero(process.env.API_CURSOR_MAXIMUM_CLOCK_SKEW_SECONDS, 60) * 1_000;
const subscriptionProviderId =
  process.env.SUBSCRIPTION_PROVIDER_ID?.trim();
const subscriptionWebhookAdapter =
  process.env.SUBSCRIPTION_WEBHOOK_ADAPTER?.trim().toLowerCase() ||
  "generic";
if (
  subscriptionWebhookAdapter !== "generic" &&
  subscriptionWebhookAdapter !== "stripe"
) {
  throw new Error(
    "SUBSCRIPTION_WEBHOOK_ADAPTER는 generic 또는 stripe여야 합니다.",
  );
}
const stripeSubscriptionPricePlans = stripePricePlans(
  process.env.SUBSCRIPTION_STRIPE_PRICE_PLANS_JSON,
);
const stripeExpectedLivemode =
  subscriptionWebhookAdapter === "stripe"
    ? requiredBoolean(
        process.env.SUBSCRIPTION_STRIPE_EXPECTED_LIVEMODE,
        "SUBSCRIPTION_STRIPE_EXPECTED_LIVEMODE",
      )
    : false;
const subscriptionWebhookSecret =
  process.env.SUBSCRIPTION_WEBHOOK_SECRET?.trim();
const subscriptionWebhookActiveSecretReference =
  process.env.SUBSCRIPTION_WEBHOOK_ACTIVE_SECRET_REFERENCE?.trim();
const subscriptionWebhookVerificationSecretReferences = stringArray(
  process.env.SUBSCRIPTION_WEBHOOK_VERIFICATION_SECRET_REFERENCES_JSON,
  "SUBSCRIPTION_WEBHOOK_VERIFICATION_SECRET_REFERENCES_JSON",
);
if (cursorSigningSecret && cursorSigningKeys.length > 0) {
  throw new Error("API_CURSOR_SIGNING_SECRET과 API_CURSOR_SIGNING_KEYS_JSON은 동시에 설정할 수 없습니다.");
}
if (
  process.env.NODE_ENV === "production" &&
  ((!cursorSigningSecret || cursorSigningSecret.length < 32) && cursorSigningKeys.length === 0)
) {
  throw new Error("운영 API에는 API_CURSOR_SIGNING_SECRET 또는 API_CURSOR_SIGNING_KEYS_JSON이 필요합니다.");
}
const databaseUrl = process.env.DATABASE_URL;
const apiJobQueue = process.env.JOB_QUEUE_URL
  ? new SqsJobQueue(process.env.JOB_QUEUE_URL, {
      ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}),
      ...(process.env.SQS_ENDPOINT ? { endpoint: process.env.SQS_ENDPOINT } : {}),
    })
  : undefined;
const authenticator = createOidcAuthenticatorFromEnvironment(process.env);
// A2A 표면의 문. 사용자 API의 발급자와 **별개다** — 문이 둘, 회원 표는 하나.
const a2aAuthenticator = createTrustedIssuerRegistryFromEnvironment(process.env);
const agentCardUrl = process.env.AGENT_CARD_URL?.trim();
const agentCardAnsName = process.env.AGENT_CARD_ANS_NAME?.trim();
// 카드의 `version`은 **배포가 말해야 한다** — 소스에 박으면 올릴 때마다
// 잊고, 카드를 읽는 쪽은 낡은 값을 보고도 최신인 줄 안다.
const agentCardVersion = process.env.AGENT_CARD_VERSION?.trim() || "0.1.0";
const vaultBucket = process.env.VAULT_SOURCE_BUCKET?.trim();
const caseEvidenceBucket = process.env.CASE_EVIDENCE_BUCKET?.trim();
const caseCaptureBucket = process.env.CASE_CAPTURE_BUCKET?.trim();
const liveCaptureSessionSecretPrefix =
  process.env.LIVE_PAGE_CAPTURE_SESSION_SECRET_PREFIX?.trim();
const vaultPublicBucket = process.env.VAULT_PUBLIC_BUCKET?.trim();
const monitoringBillingSourceBucket =
  process.env.MONITORING_BILLING_SOURCE_BUCKET?.trim();
const workspaceInvitationEmailProviderId =
  process.env.WORKSPACE_INVITATION_EMAIL_PROVIDER_ID?.trim();
const workspaceInvitationEmailProviderUrl =
  process.env.WORKSPACE_INVITATION_EMAIL_PROVIDER_URL?.trim();
const workspaceInvitationEmailProviderAuthToken =
  process.env.WORKSPACE_INVITATION_EMAIL_PROVIDER_AUTH_TOKEN?.trim();
const workspaceInvitationEmailProviderAuthSecretReference =
  process.env.WORKSPACE_INVITATION_EMAIL_PROVIDER_AUTH_SECRET_REFERENCE?.trim();
const workspaceInvitationAcceptanceBaseUrl =
  process.env.WORKSPACE_INVITATION_ACCEPTANCE_BASE_URL?.trim();
const caseResponseDeliveryProviderId =
  process.env.CASE_RESPONSE_DELIVERY_PROVIDER_ID?.trim();
const caseResponseDeliveryProviderUrl =
  process.env.CASE_RESPONSE_DELIVERY_PROVIDER_URL?.trim();
const caseResponseDeliveryProviderAuthToken =
  process.env.CASE_RESPONSE_DELIVERY_PROVIDER_AUTH_TOKEN?.trim();
const caseResponseDeliveryProviderAuthSecretReference =
  process.env.CASE_RESPONSE_DELIVERY_PROVIDER_AUTH_SECRET_REFERENCE?.trim();
const caseResponseDeliveryWebhookSecret =
  process.env.CASE_RESPONSE_DELIVERY_WEBHOOK_SECRET?.trim();
const caseResponseDeliveryWebhookActiveSecretReference =
  process.env.CASE_RESPONSE_DELIVERY_WEBHOOK_ACTIVE_SECRET_REFERENCE?.trim();
const caseResponseDeliveryWebhookVerificationSecretReferences = stringArray(
  process.env.CASE_RESPONSE_DELIVERY_WEBHOOK_VERIFICATION_SECRET_REFERENCES_JSON,
  "CASE_RESPONSE_DELIVERY_WEBHOOK_VERIFICATION_SECRET_REFERENCES_JSON",
);
const hasCaseResponseDeliveryConfiguration = Boolean(
  caseResponseDeliveryProviderId ||
    caseResponseDeliveryProviderUrl ||
    caseResponseDeliveryProviderAuthToken ||
    caseResponseDeliveryProviderAuthSecretReference ||
    caseResponseDeliveryWebhookSecret ||
    caseResponseDeliveryWebhookActiveSecretReference ||
    caseResponseDeliveryWebhookVerificationSecretReferences.length > 0,
);
const hasWorkspaceInvitationEmailConfiguration = Boolean(
  workspaceInvitationEmailProviderId ||
    workspaceInvitationEmailProviderUrl ||
    workspaceInvitationEmailProviderAuthToken ||
    workspaceInvitationEmailProviderAuthSecretReference ||
    workspaceInvitationAcceptanceBaseUrl,
);
const hasS3VaultConfiguration = Boolean(
  vaultBucket ||
    process.env.VAULT_S3_ENDPOINT ||
    process.env.VAULT_KMS_KEY_ID ||
    process.env.VAULT_EXPECTED_BUCKET_OWNER,
);
const hasS3CaseEvidenceConfiguration = Boolean(
  caseEvidenceBucket ||
    process.env.CASE_EVIDENCE_S3_ENDPOINT ||
    process.env.CASE_EVIDENCE_KMS_KEY_ID ||
    process.env.CASE_EVIDENCE_EXPECTED_BUCKET_OWNER,
);
const hasMonitoringBillingSourceConfiguration = Boolean(
  monitoringBillingSourceBucket ||
    process.env.MONITORING_BILLING_SOURCE_S3_ENDPOINT ||
    process.env.MONITORING_BILLING_SOURCE_KMS_KEY_ID ||
    process.env.MONITORING_BILLING_SOURCE_EXPECTED_BUCKET_OWNER,
);
const evidenceSigningSecret =
  process.env.EVIDENCE_SIGNING_SECRET?.trim();
const evidenceEd25519PrivateKey = base64Pem(
  process.env.EVIDENCE_ED25519_PRIVATE_KEY_BASE64,
  "EVIDENCE_ED25519_PRIVATE_KEY_BASE64",
);
const evidenceKmsKeyId = process.env.EVIDENCE_KMS_KEY_ID?.trim();
const hasEvidenceKmsConfiguration = Boolean(
  evidenceKmsKeyId ||
    process.env.EVIDENCE_KMS_ENDPOINT?.trim() ||
    process.env.EVIDENCE_KMS_SIGNING_KEY_ID?.trim(),
);
const evidenceTsaId = process.env.EVIDENCE_TSA_ID?.trim();
const evidenceTsaUrl = process.env.EVIDENCE_TSA_URL?.trim();
const evidenceTsaCaFile = process.env.EVIDENCE_TSA_CA_FILE?.trim();
const evidenceTsaAuthToken = process.env.EVIDENCE_TSA_AUTH_TOKEN?.trim();
const evidenceTsaAuthSecretReference =
  process.env.EVIDENCE_TSA_AUTH_SECRET_REFERENCE?.trim();
const evidenceTsaCertificateStatusModeRaw =
  process.env.EVIDENCE_TSA_CERTIFICATE_STATUS_MODE?.trim().toLowerCase();
const evidenceTsaCertificateStatusMode =
  evidenceTsaCertificateStatusModeRaw === "crl" ||
  evidenceTsaCertificateStatusModeRaw === "ocsp"
    ? evidenceTsaCertificateStatusModeRaw
    : undefined;
const evidenceTsaCrlFiles = stringArray(
  process.env.EVIDENCE_TSA_CRL_FILES_JSON,
  "EVIDENCE_TSA_CRL_FILES_JSON",
);
const evidenceTsaOcspUrl = process.env.EVIDENCE_TSA_OCSP_URL?.trim();
const hasEvidenceTsaConfiguration = Boolean(
  evidenceTsaId ||
    evidenceTsaUrl ||
    evidenceTsaCaFile ||
    evidenceTsaAuthToken ||
    evidenceTsaAuthSecretReference ||
    evidenceTsaCertificateStatusModeRaw ||
    evidenceTsaCrlFiles.length > 0 ||
    evidenceTsaOcspUrl ||
    process.env.EVIDENCE_TSA_POLICY_OID?.trim(),
);
const evidencePdfFontPath =
  process.env.EVIDENCE_PDF_FONT_PATH?.trim();
const licensePdfFontPath =
  process.env.LICENSE_PDF_FONT_PATH?.trim() || evidencePdfFontPath;
const licenseSignatureAdapter =
  process.env.LICENSE_SIGNATURE_ADAPTER?.trim().toLowerCase() || "generic";
if (
  licenseSignatureAdapter !== "generic" &&
  licenseSignatureAdapter !== "docusign"
) {
  throw new Error(
    "LICENSE_SIGNATURE_ADAPTER는 generic 또는 docusign이어야 합니다.",
  );
}
const licenseSignatureProviderId =
  process.env.LICENSE_SIGNATURE_PROVIDER_ID?.trim();
const licenseSignatureProviderUrl =
  process.env.LICENSE_SIGNATURE_PROVIDER_URL?.trim();
const licenseSignatureProviderCompletionUrl =
  process.env.LICENSE_SIGNATURE_PROVIDER_COMPLETION_URL?.trim();
const licenseSignatureDocuSignAccountId =
  process.env.LICENSE_SIGNATURE_DOCUSIGN_ACCOUNT_ID?.trim();
const licenseSignatureDocuSignRestBaseUrl =
  process.env.LICENSE_SIGNATURE_DOCUSIGN_REST_BASE_URL?.trim();
const licenseSignatureDocuSignJwtIntegrationKey =
  process.env.LICENSE_SIGNATURE_DOCUSIGN_JWT_INTEGRATION_KEY?.trim();
const licenseSignatureDocuSignJwtUserId =
  process.env.LICENSE_SIGNATURE_DOCUSIGN_JWT_USER_ID?.trim();
const licenseSignatureDocuSignOauthBaseUrl =
  process.env.LICENSE_SIGNATURE_DOCUSIGN_OAUTH_BASE_URL?.trim();
const licenseSignatureDocuSignPrivateKeySecretReference =
  process.env
    .LICENSE_SIGNATURE_DOCUSIGN_PRIVATE_KEY_SECRET_REFERENCE?.trim();
const hasLicenseSignatureDocuSignJwtConfiguration = Boolean(
  licenseSignatureDocuSignJwtIntegrationKey ||
    licenseSignatureDocuSignJwtUserId ||
    licenseSignatureDocuSignOauthBaseUrl ||
    licenseSignatureDocuSignPrivateKeySecretReference,
);
const licenseSignatureArtifactBucket =
  process.env.LICENSE_SIGNATURE_ARTIFACT_BUCKET?.trim();
const licenseSignatureProviderAuthToken =
  process.env.LICENSE_SIGNATURE_PROVIDER_AUTH_TOKEN?.trim();
const licenseSignatureProviderAuthSecretReference =
  process.env.LICENSE_SIGNATURE_PROVIDER_AUTH_SECRET_REFERENCE?.trim();
const licenseSignatureWebhookSecret =
  process.env.LICENSE_SIGNATURE_WEBHOOK_SECRET?.trim();
const licenseSignatureWebhookActiveSecretReference =
  process.env.LICENSE_SIGNATURE_WEBHOOK_ACTIVE_SECRET_REFERENCE?.trim();
const licenseSignatureWebhookVerificationSecretReferences = stringArray(
  process.env
    .LICENSE_SIGNATURE_WEBHOOK_VERIFICATION_SECRET_REFERENCES_JSON,
  "LICENSE_SIGNATURE_WEBHOOK_VERIFICATION_SECRET_REFERENCES_JSON",
);
const hasLicenseSignatureConfiguration = Boolean(
  licenseSignatureProviderId ||
    licenseSignatureProviderUrl ||
    licenseSignatureProviderCompletionUrl ||
    licenseSignatureDocuSignAccountId ||
    licenseSignatureDocuSignRestBaseUrl ||
    hasLicenseSignatureDocuSignJwtConfiguration ||
    licenseSignatureProviderAuthToken ||
    licenseSignatureProviderAuthSecretReference ||
    licenseSignatureWebhookSecret ||
    licenseSignatureWebhookActiveSecretReference ||
    licenseSignatureWebhookVerificationSecretReferences.length > 0,
);
const hasLicenseSignatureSecretReferences = Boolean(
  licenseSignatureProviderAuthSecretReference ||
    licenseSignatureDocuSignPrivateKeySecretReference ||
    licenseSignatureWebhookActiveSecretReference ||
    licenseSignatureWebhookVerificationSecretReferences.length > 0,
);
const hasLicenseSignatureArtifactConfiguration = Boolean(
  licenseSignatureArtifactBucket ||
    process.env.LICENSE_SIGNATURE_ARTIFACT_S3_ENDPOINT ||
    process.env.LICENSE_SIGNATURE_ARTIFACT_KMS_KEY_ID ||
    process.env.LICENSE_SIGNATURE_ARTIFACT_EXPECTED_BUCKET_OWNER,
);

if (!databaseUrl && process.env.NODE_ENV === "production") {
  throw new Error("운영 API에는 DATABASE_URL 설정이 필요합니다.");
}

if (
  (subscriptionWebhookSecret ||
    subscriptionWebhookActiveSecretReference ||
    subscriptionWebhookVerificationSecretReferences.length > 0 ||
    subscriptionWebhookAdapter === "stripe") &&
  !subscriptionProviderId
) {
  throw new Error(
    "구독 webhook 설정에는 SUBSCRIPTION_PROVIDER_ID가 필요합니다.",
  );
}
if (
  subscriptionWebhookAdapter === "stripe" &&
  Object.keys(stripeSubscriptionPricePlans).length === 0
) {
  throw new Error(
    "Stripe 구독 adapter에는 SUBSCRIPTION_STRIPE_PRICE_PLANS_JSON이 필요합니다.",
  );
}
if (
  subscriptionWebhookAdapter === "stripe" &&
  !subscriptionWebhookSecret &&
  !subscriptionWebhookActiveSecretReference
) {
  throw new Error(
    "Stripe 구독 adapter에는 webhook secret 또는 활성 secret 참조가 필요합니다.",
  );
}
if (subscriptionWebhookSecret && subscriptionWebhookActiveSecretReference) {
  throw new Error(
    "구독 webhook raw secret과 활성 secret 참조는 동시에 설정할 수 없습니다.",
  );
}
if (
  process.env.NODE_ENV === "production" &&
  subscriptionProviderId &&
  !subscriptionWebhookSecret &&
  !subscriptionWebhookActiveSecretReference
) {
  throw new Error(
    "운영 구독 webhook에는 secret 또는 활성 secret 참조가 필요합니다.",
  );
}

if (
  hasCaseResponseDeliveryConfiguration &&
  (!caseResponseDeliveryProviderId || !caseResponseDeliveryProviderUrl)
) {
  throw new Error(
    "대응 발송 연동에는 CASE_RESPONSE_DELIVERY_PROVIDER_ID와 CASE_RESPONSE_DELIVERY_PROVIDER_URL이 필요합니다.",
  );
}

if (
  hasWorkspaceInvitationEmailConfiguration &&
  (!workspaceInvitationEmailProviderId ||
    !workspaceInvitationEmailProviderUrl ||
    !workspaceInvitationAcceptanceBaseUrl)
) {
  throw new Error(
    "이메일 초대 전달에는 공급자 ID·URL과 수락 기준 URL이 필요합니다.",
  );
}
if (
  workspaceInvitationAcceptanceBaseUrl &&
  process.env.NODE_ENV === "production" &&
  !workspaceInvitationAcceptanceBaseUrl.toLowerCase().startsWith("https://")
) {
  throw new Error("운영 이메일 초대 수락 기준 URL은 HTTPS여야 합니다.");
}
if (
  workspaceInvitationEmailProviderAuthToken &&
  workspaceInvitationEmailProviderAuthSecretReference
) {
  throw new Error(
    "이메일 초대 공급자 인증 token과 secret 참조는 동시에 설정할 수 없습니다.",
  );
}
if (
  hasWorkspaceInvitationEmailConfiguration &&
  process.env.NODE_ENV === "production" &&
  !workspaceInvitationEmailProviderAuthToken &&
  !workspaceInvitationEmailProviderAuthSecretReference
) {
  throw new Error(
    "운영 이메일 초대 전달에는 인증 token 또는 secret 참조가 필요합니다.",
  );
}

if (
  caseResponseDeliveryProviderAuthToken &&
  caseResponseDeliveryProviderAuthSecretReference
) {
  throw new Error(
    "대응 발송 공급자 인증 token과 secret 참조는 동시에 설정할 수 없습니다.",
  );
}

if (caseResponseDeliveryWebhookSecret && caseResponseDeliveryWebhookActiveSecretReference) {
  throw new Error("대응 발송 webhook raw secret과 활성 secret 참조는 동시에 설정할 수 없습니다.");
}

if (
  hasCaseResponseDeliveryConfiguration &&
  process.env.NODE_ENV === "production" &&
  !caseResponseDeliveryProviderAuthToken &&
  !caseResponseDeliveryProviderAuthSecretReference
) {
  throw new Error(
    "운영 대응 발송 연동에는 인증 token 또는 secret 참조가 필요합니다.",
  );
}


if (
  hasCaseResponseDeliveryConfiguration &&
  process.env.NODE_ENV === "production" &&
  !caseResponseDeliveryWebhookSecret &&
  !caseResponseDeliveryWebhookActiveSecretReference
) {
  throw new Error("운영 대응 발송 연동에는 webhook secret 또는 활성 secret 참조가 필요합니다.");
}

if (hasS3VaultConfiguration && !vaultBucket) {
  throw new Error(
    "S3 Vault 설정에는 VAULT_SOURCE_BUCKET이 필요합니다.",
  );
}

if (!vaultBucket && process.env.NODE_ENV === "production") {
  throw new Error(
    "운영 환경에는 VAULT_SOURCE_BUCKET 설정이 필요합니다.",
  );
}

if (hasS3CaseEvidenceConfiguration && !caseEvidenceBucket) {
  throw new Error(
    "S3 사건 증거 설정에는 CASE_EVIDENCE_BUCKET이 필요합니다.",
  );
}

if (!caseEvidenceBucket && process.env.NODE_ENV === "production") {
  throw new Error(
    "운영 환경에는 CASE_EVIDENCE_BUCKET 설정이 필요합니다.",
  );
}

if (
  hasMonitoringBillingSourceConfiguration &&
  !monitoringBillingSourceBucket
) {
  throw new Error(
    "S3 청구 원문 설정에는 MONITORING_BILLING_SOURCE_BUCKET이 필요합니다.",
  );
}

if (a2aAuthenticator && !(agentCardUrl && agentCardAnsName)) {
  throw new Error(
    "A2A 표면에는 AGENT_CARD_URL, AGENT_CARD_ANS_NAME이 함께 필요합니다.",
  );
}

if (!authenticator && process.env.NODE_ENV === "production") {
  throw new Error(
    "운영 환경에는 OIDC_ISSUER, OIDC_AUDIENCE, OIDC_JWKS_URL 설정이 필요합니다.",
  );
}

if (
  hasEvidenceKmsConfiguration &&
  !evidenceKmsKeyId
) {
  throw new Error(
    "AWS KMS 증거 서명 설정에는 EVIDENCE_KMS_KEY_ID가 필요합니다.",
  );
}

if (evidenceKmsKeyId && evidenceEd25519PrivateKey) {
  throw new Error(
    "EVIDENCE_KMS_KEY_ID와 EVIDENCE_ED25519_PRIVATE_KEY_BASE64는 동시에 설정할 수 없습니다.",
  );
}

if (
  hasEvidenceTsaConfiguration &&
  (!evidenceTsaId || !evidenceTsaUrl || !evidenceTsaCaFile)
) {
  throw new Error(
    "RFC 3161 증거 타임스탬프에는 EVIDENCE_TSA_ID, EVIDENCE_TSA_URL, EVIDENCE_TSA_CA_FILE이 필요합니다.",
  );
}
if (evidenceTsaAuthToken && evidenceTsaAuthSecretReference) {
  throw new Error(
    "RFC 3161 TSA 인증 token과 secret 참조는 동시에 설정할 수 없습니다.",
  );
}
if (
  evidenceTsaCertificateStatusModeRaw &&
  !evidenceTsaCertificateStatusMode
) {
  throw new Error(
    "EVIDENCE_TSA_CERTIFICATE_STATUS_MODE는 crl 또는 ocsp여야 합니다.",
  );
}
if (
  evidenceTsaCertificateStatusMode === "crl" &&
  evidenceTsaCrlFiles.length === 0
) {
  throw new Error(
    "TSA CRL 상태 증명에는 EVIDENCE_TSA_CRL_FILES_JSON이 필요합니다.",
  );
}
if (
  evidenceTsaCertificateStatusMode === "ocsp" &&
  !evidenceTsaOcspUrl
) {
  throw new Error(
    "TSA OCSP 상태 증명에는 EVIDENCE_TSA_OCSP_URL이 필요합니다.",
  );
}
if (
  !evidenceTsaCertificateStatusMode &&
  (evidenceTsaCrlFiles.length > 0 || evidenceTsaOcspUrl)
) {
  throw new Error(
    "TSA 인증서 상태 설정에는 EVIDENCE_TSA_CERTIFICATE_STATUS_MODE가 필요합니다.",
  );
}

if (
  process.env.NODE_ENV === "production" &&
  process.env.EVIDENCE_KMS_ENDPOINT?.trim() &&
  !process.env.EVIDENCE_KMS_ENDPOINT.trim().toLowerCase().startsWith(
    "https://",
  )
) {
  throw new Error(
    "운영 EVIDENCE_KMS_ENDPOINT는 HTTPS URL이어야 합니다.",
  );
}

if (
  !evidenceSigningSecret &&
  !evidenceEd25519PrivateKey &&
  !evidenceKmsKeyId &&
  process.env.NODE_ENV === "production"
) {
  throw new Error(
    "운영 환경에는 EVIDENCE_KMS_KEY_ID, EVIDENCE_ED25519_PRIVATE_KEY_BASE64 또는 EVIDENCE_SIGNING_SECRET 설정이 필요합니다.",
  );
}

if (!evidencePdfFontPath && process.env.NODE_ENV === "production") {
  throw new Error(
    "운영 환경에는 EVIDENCE_PDF_FONT_PATH 설정이 필요합니다.",
  );
}

if (
  hasLicenseSignatureConfiguration &&
  (!licenseSignatureProviderId ||
    (!licenseSignatureWebhookSecret &&
      !licenseSignatureWebhookActiveSecretReference) ||
    (licenseSignatureAdapter === "generic" &&
      (!licenseSignatureProviderUrl ||
        !licenseSignatureProviderCompletionUrl)) ||
    (licenseSignatureAdapter === "docusign" &&
      (!licenseSignatureDocuSignAccountId ||
        !licenseSignatureDocuSignRestBaseUrl)))
) {
  throw new Error(
    "전자서명 연동의 공급자 ID, adapter별 endpoint/account와 webhook secret 설정이 완전하지 않습니다.",
  );
}

if (
  licenseSignatureProviderAuthToken &&
  licenseSignatureProviderAuthSecretReference
) {
  throw new Error(
    "전자서명 공급자 인증 token과 secret 참조는 동시에 설정할 수 없습니다.",
  );
}

if (
  hasLicenseSignatureDocuSignJwtConfiguration &&
  (licenseSignatureAdapter !== "docusign" ||
    !licenseSignatureDocuSignJwtIntegrationKey ||
    !licenseSignatureDocuSignJwtUserId ||
    !licenseSignatureDocuSignOauthBaseUrl ||
    !licenseSignatureDocuSignPrivateKeySecretReference)
) {
  throw new Error(
    "DocuSign JWT grant에는 docusign adapter와 integration key, user ID, OAuth base URL, private key secret 참조가 모두 필요합니다.",
  );
}

if (
  hasLicenseSignatureDocuSignJwtConfiguration &&
  (licenseSignatureProviderAuthToken ||
    licenseSignatureProviderAuthSecretReference)
) {
  throw new Error(
    "DocuSign JWT grant와 고정 access token 설정은 동시에 사용할 수 없습니다.",
  );
}

if (
  licenseSignatureWebhookSecret &&
  licenseSignatureWebhookActiveSecretReference
) {
  throw new Error(
    "전자서명 webhook 활성 secret과 secret 참조는 동시에 설정할 수 없습니다.",
  );
}

if (
  hasLicenseSignatureArtifactConfiguration &&
  !licenseSignatureArtifactBucket
) {
  throw new Error(
    "전자서명 산출물 S3 설정에는 LICENSE_SIGNATURE_ARTIFACT_BUCKET이 필요합니다.",
  );
}

if (
  hasLicenseSignatureConfiguration &&
  process.env.NODE_ENV === "production" &&
  !licenseSignatureArtifactBucket
) {
  throw new Error(
    "운영 전자서명 연동에는 LICENSE_SIGNATURE_ARTIFACT_BUCKET 설정이 필요합니다.",
  );
}

if (
  hasLicenseSignatureConfiguration &&
  process.env.NODE_ENV === "production" &&
  !licenseSignatureProviderAuthToken &&
  !licenseSignatureProviderAuthSecretReference &&
  !hasLicenseSignatureDocuSignJwtConfiguration
) {
  throw new Error(
    "운영 전자서명 연동에는 access token 참조 또는 DocuSign JWT grant 설정이 필요합니다.",
  );
}
const licenseSignatureSecretResolver = hasLicenseSignatureSecretReferences
  ? new EnvironmentAndAwsRuntimeSecretResolver({
      cacheTtlMs: positiveIntegerOrZero(
        process.env.LICENSE_SIGNATURE_SECRET_CACHE_TTL_MS,
        30_000,
      ),
      ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}),
      ...(process.env.LICENSE_SIGNATURE_SECRETS_MANAGER_ENDPOINT
        ? {
            endpoint:
              process.env.LICENSE_SIGNATURE_SECRETS_MANAGER_ENDPOINT,
          }
        : {}),
    })
  : null;
const licenseSignatureDocuSignJwtAccessTokenResolver =
  hasLicenseSignatureDocuSignJwtConfiguration &&
  licenseSignatureSecretResolver
    ? new DocuSignJwtAccessTokenResolver(
        licenseSignatureDocuSignJwtIntegrationKey!,
        licenseSignatureDocuSignJwtUserId!,
        licenseSignatureDocuSignOauthBaseUrl!,
        () =>
          licenseSignatureSecretResolver.resolve(
            licenseSignatureDocuSignPrivateKeySecretReference!,
          ),
        {
          maximumResponseBytes: positiveInteger(
            process.env.LICENSE_SIGNATURE_DOCUSIGN_OAUTH_MAX_RESPONSE_BYTES,
            64 * 1024,
          ),
          refreshLeewaySeconds: positiveInteger(
            process.env.LICENSE_SIGNATURE_DOCUSIGN_TOKEN_REFRESH_LEEWAY_SECONDS,
            300,
          ),
          requireHttps: process.env.NODE_ENV === "production",
          timeoutMs: positiveInteger(
            process.env.LICENSE_SIGNATURE_DOCUSIGN_OAUTH_TIMEOUT_MS,
            15_000,
          ),
        },
      )
    : null;
const configuredLicenseSignatureProvider = !hasLicenseSignatureConfiguration
  ? undefined
  : licenseSignatureAdapter === "docusign"
    ? new DocuSignLicenseSignatureProvider(
        licenseSignatureProviderId!,
        licenseSignatureDocuSignAccountId!,
        licenseSignatureDocuSignRestBaseUrl!,
        {
          ...(licenseSignatureProviderAuthToken
            ? { accessToken: licenseSignatureProviderAuthToken }
            : {}),
          ...(licenseSignatureProviderAuthSecretReference &&
          licenseSignatureSecretResolver
            ? {
                accessTokenResolver: () =>
                  licenseSignatureSecretResolver.resolve(
                    licenseSignatureProviderAuthSecretReference,
                  ),
              }
            : {}),
          ...(licenseSignatureDocuSignJwtAccessTokenResolver
            ? {
                accessTokenResolver: () =>
                  licenseSignatureDocuSignJwtAccessTokenResolver.resolve(),
              }
            : {}),
          maximumCertificateBytes: positiveInteger(
            process.env.LICENSE_SIGNATURE_DOCUSIGN_MAX_CERTIFICATE_BYTES,
            5 * 1024 * 1024,
          ),
          maximumDocumentBytes: positiveInteger(
            process.env.LICENSE_SIGNATURE_PROVIDER_MAX_DOCUMENT_BYTES,
            20 * 1024 * 1024,
          ),
          maximumResponseBytes: positiveInteger(
            process.env.LICENSE_SIGNATURE_PROVIDER_MAX_RESPONSE_BYTES,
            64 * 1024,
          ),
          requireAccessToken: process.env.NODE_ENV === "production",
          requireHttps: process.env.NODE_ENV === "production",
          timeoutMs: positiveInteger(
            process.env.LICENSE_SIGNATURE_PROVIDER_TIMEOUT_MS,
            30_000,
          ),
        },
      )
    : new HttpJsonLicenseSignatureProvider(
        licenseSignatureProviderId!,
        licenseSignatureProviderUrl!,
        {
          ...(licenseSignatureProviderAuthToken
            ? { authToken: licenseSignatureProviderAuthToken }
            : {}),
          ...(licenseSignatureProviderAuthSecretReference &&
          licenseSignatureSecretResolver
            ? {
                authTokenResolver: () =>
                  licenseSignatureSecretResolver.resolve(
                    licenseSignatureProviderAuthSecretReference,
                  ),
              }
            : {}),
          completionEndpointUrl: licenseSignatureProviderCompletionUrl!,
          maximumArtifactResponseBytes: positiveInteger(
            process.env.LICENSE_SIGNATURE_PROVIDER_MAX_ARTIFACT_RESPONSE_BYTES,
            35 * 1024 * 1024,
          ),
          maximumDocumentBytes: positiveInteger(
            process.env.LICENSE_SIGNATURE_PROVIDER_MAX_DOCUMENT_BYTES,
            20 * 1024 * 1024,
          ),
          maximumResponseBytes: positiveInteger(
            process.env.LICENSE_SIGNATURE_PROVIDER_MAX_RESPONSE_BYTES,
            64 * 1024,
          ),
          requireAuthToken: process.env.NODE_ENV === "production",
          requireHttps: process.env.NODE_ENV === "production",
          timeoutMs: positiveInteger(
            process.env.LICENSE_SIGNATURE_PROVIDER_TIMEOUT_MS,
            30_000,
          ),
        },
      );
const configuredLicenseSignatureWebhookVerifier =
  !hasLicenseSignatureConfiguration
    ? undefined
    : licenseSignatureAdapter === "docusign"
      ? licenseSignatureSecretResolver
        ? new SecretResolvingDocuSignLicenseSignatureWebhookVerifier(
            licenseSignatureProviderId!,
            licenseSignatureDocuSignAccountId!,
            licenseSignatureWebhookActiveSecretReference
              ? { reference: licenseSignatureWebhookActiveSecretReference }
              : { value: licenseSignatureWebhookSecret! },
            licenseSignatureWebhookVerificationSecretReferences.map(
              (reference) => ({ reference }),
            ),
            licenseSignatureSecretResolver,
            {
              maximumAgeSeconds: positiveInteger(
                process.env.LICENSE_SIGNATURE_WEBHOOK_MAX_AGE_SECONDS,
                30 * 24 * 60 * 60,
              ),
            },
          )
        : new DocuSignLicenseSignatureWebhookVerifier(
            licenseSignatureProviderId!,
            licenseSignatureDocuSignAccountId!,
            licenseSignatureWebhookSecret!,
            {
              maximumAgeSeconds: positiveInteger(
                process.env.LICENSE_SIGNATURE_WEBHOOK_MAX_AGE_SECONDS,
                30 * 24 * 60 * 60,
              ),
            },
          )
      : licenseSignatureSecretResolver
        ? new SecretResolvingLicenseSignatureWebhookVerifier(
            licenseSignatureProviderId!,
            licenseSignatureWebhookActiveSecretReference
              ? { reference: licenseSignatureWebhookActiveSecretReference }
              : { value: licenseSignatureWebhookSecret! },
            licenseSignatureWebhookVerificationSecretReferences.map(
              (reference) => ({ reference }),
            ),
            licenseSignatureSecretResolver,
            {
              maximumAgeSeconds: positiveInteger(
                process.env.LICENSE_SIGNATURE_WEBHOOK_MAX_AGE_SECONDS,
                300,
              ),
            },
          )
        : new HmacLicenseSignatureWebhookVerifier(
            licenseSignatureProviderId!,
            licenseSignatureWebhookSecret!,
            {
              maximumAgeSeconds: positiveInteger(
                process.env.LICENSE_SIGNATURE_WEBHOOK_MAX_AGE_SECONDS,
                300,
              ),
            },
          );
const caseResponseDeliverySecretResolver =
  caseResponseDeliveryProviderAuthSecretReference ||
  caseResponseDeliveryWebhookActiveSecretReference ||
  caseResponseDeliveryWebhookVerificationSecretReferences.length > 0
    ? new EnvironmentAndAwsRuntimeSecretResolver({
        cacheTtlMs: positiveIntegerOrZero(
          process.env.CASE_RESPONSE_DELIVERY_SECRET_CACHE_TTL_MS,
          30_000,
        ),
        ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}),
        ...(process.env.CASE_RESPONSE_DELIVERY_SECRETS_MANAGER_ENDPOINT
          ? {
              endpoint:
                process.env.CASE_RESPONSE_DELIVERY_SECRETS_MANAGER_ENDPOINT,
            }
          : {}),
      })
    : null;
const workspaceInvitationEmailSecretResolver =
  workspaceInvitationEmailProviderAuthSecretReference
    ? new EnvironmentAndAwsRuntimeSecretResolver({
        cacheTtlMs: positiveIntegerOrZero(
          process.env.WORKSPACE_INVITATION_EMAIL_SECRET_CACHE_TTL_MS,
          30_000,
        ),
        ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}),
        ...(process.env.WORKSPACE_INVITATION_EMAIL_SECRETS_MANAGER_ENDPOINT
          ? {
              endpoint:
                process.env
                  .WORKSPACE_INVITATION_EMAIL_SECRETS_MANAGER_ENDPOINT,
            }
          : {}),
      })
    : null;
const evidenceTsaSecretResolver = evidenceTsaAuthSecretReference
  ? new EnvironmentAndAwsRuntimeSecretResolver({
      cacheTtlMs: positiveIntegerOrZero(
        process.env.EVIDENCE_TSA_SECRET_CACHE_TTL_MS,
        30_000,
      ),
      ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}),
      ...(process.env.EVIDENCE_TSA_SECRETS_MANAGER_ENDPOINT
        ? { endpoint: process.env.EVIDENCE_TSA_SECRETS_MANAGER_ENDPOINT }
        : {}),
    })
  : null;
const cryptographicOperations = new InMemoryCryptographicOperations({
  configured: {
    kms: Boolean(evidenceKmsKeyId),
    tsa: Boolean(evidenceTsaId && evidenceTsaUrl && evidenceTsaCaFile),
  },
  criticalConsecutiveFailures: positiveInteger(
    process.env.CRYPTO_OPERATIONS_CRITICAL_CONSECUTIVE_FAILURES,
    3,
  ),
  failureWindowMs:
    positiveInteger(
      process.env.CRYPTO_OPERATIONS_FAILURE_WINDOW_SECONDS,
      900,
    ) * 1_000,
  maxEntries: positiveInteger(
    process.env.CRYPTO_OPERATIONS_MAX_ENTRIES,
    1_000,
  ),
});
const evidenceTsaCertificateStatusCollector =
  evidenceTsaCertificateStatusMode === "crl"
    ? new OpenSslRfc3161CertificateStatusCollector({
        commandTimeoutMs: positiveInteger(
          process.env.EVIDENCE_TSA_OPENSSL_TIMEOUT_MS,
          15_000,
        ),
        crlFiles: evidenceTsaCrlFiles,
        mode: "crl",
        ...(process.env.EVIDENCE_TSA_OPENSSL_PATH?.trim()
          ? { opensslPath: process.env.EVIDENCE_TSA_OPENSSL_PATH.trim() }
          : {}),
      })
    : evidenceTsaCertificateStatusMode === "ocsp" && evidenceTsaOcspUrl
      ? new OpenSslRfc3161CertificateStatusCollector({
          commandTimeoutMs: positiveInteger(
            process.env.EVIDENCE_TSA_OPENSSL_TIMEOUT_MS,
            15_000,
          ),
          maximumResponseBytes: positiveInteger(
            process.env.EVIDENCE_TSA_OCSP_MAX_RESPONSE_BYTES,
            1024 * 1024,
          ),
          maximumStatusAgeSeconds: positiveInteger(
            process.env.EVIDENCE_TSA_OCSP_MAX_STATUS_AGE_SECONDS,
            86_400,
          ),
          mode: "ocsp",
          ocspUrl: evidenceTsaOcspUrl,
          ...(process.env.EVIDENCE_TSA_OPENSSL_PATH?.trim()
            ? { opensslPath: process.env.EVIDENCE_TSA_OPENSSL_PATH.trim() }
            : {}),
          requireHttps: process.env.NODE_ENV === "production",
          timeoutMs: positiveInteger(
            process.env.EVIDENCE_TSA_OCSP_TIMEOUT_MS,
            15_000,
          ),
          validityPeriodSeconds: positiveIntegerOrZero(
            process.env.EVIDENCE_TSA_OCSP_VALIDITY_PERIOD_SECONDS,
            300,
          ),
        })
      : undefined;
const evidenceTimestampAuthority =
  evidenceTsaId && evidenceTsaUrl && evidenceTsaCaFile
    ? new HttpRfc3161EvidenceTimestampAuthority(
        evidenceTsaId,
        evidenceTsaUrl,
        evidenceTsaCaFile,
        {
          ...(evidenceTsaCertificateStatusCollector
            ? {
                certificateStatusCollector:
                  evidenceTsaCertificateStatusCollector,
              }
            : {}),
          ...(evidenceTsaAuthToken
            ? { authToken: evidenceTsaAuthToken }
            : {}),
          ...(evidenceTsaAuthSecretReference && evidenceTsaSecretResolver
            ? {
                authTokenResolver: () =>
                  evidenceTsaSecretResolver.resolve(
                    evidenceTsaAuthSecretReference,
                  ),
              }
            : {}),
          maxClockSkewMs:
            positiveIntegerOrZero(
              process.env.EVIDENCE_TSA_MAX_CLOCK_SKEW_SECONDS,
              300,
            ) * 1_000,
          maximumResponseBytes: positiveInteger(
            process.env.EVIDENCE_TSA_MAX_RESPONSE_BYTES,
            1024 * 1024,
          ),
          observer: cryptographicOperations,
          ...(process.env.EVIDENCE_TSA_POLICY_OID?.trim()
            ? { policyOid: process.env.EVIDENCE_TSA_POLICY_OID.trim() }
            : {}),
          processor: new OpenSslRfc3161Processor({
            commandTimeoutMs: positiveInteger(
              process.env.EVIDENCE_TSA_OPENSSL_TIMEOUT_MS,
              15_000,
            ),
            ...(process.env.EVIDENCE_TSA_OPENSSL_PATH?.trim()
              ? { opensslPath: process.env.EVIDENCE_TSA_OPENSSL_PATH.trim() }
              : {}),
          }),
          requireAuthToken: false,
          requireHttps: process.env.NODE_ENV === "production",
          timeoutMs: positiveInteger(
            process.env.EVIDENCE_TSA_TIMEOUT_MS,
            15_000,
          ),
        },
      )
    : undefined;
const subscriptionSecretResolver =
  subscriptionWebhookActiveSecretReference ||
  subscriptionWebhookVerificationSecretReferences.length > 0
    ? new EnvironmentAndAwsRuntimeSecretResolver({
        cacheTtlMs: positiveIntegerOrZero(
          process.env.SUBSCRIPTION_SECRET_CACHE_TTL_MS,
          30_000,
        ),
        ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}),
        ...(process.env.SUBSCRIPTION_SECRETS_MANAGER_ENDPOINT
          ? { endpoint: process.env.SUBSCRIPTION_SECRETS_MANAGER_ENDPOINT }
          : {}),
      })
    : null;
const pool = databaseUrl
  ? createPostgresPool({ connectionString: databaseUrl })
  : null;
const shouldRunMigrations =
  process.env.RUN_DATABASE_MIGRATIONS === "true" ||
  process.env.NODE_ENV !== "production";

if (pool) {
  await preparePostgresRuntime(pool, runPostgresMigrations, {
    ...(process.env.DATABASE_EXPECTED_RUNTIME_ROLE?.trim()
      ? { expectedRole: process.env.DATABASE_EXPECTED_RUNTIME_ROLE }
      : {}),
    ...(process.env.NODE_ENV ? { nodeEnv: process.env.NODE_ENV } : {}),
    runMigrations: shouldRunMigrations,
    verifyRole:
      process.env.VERIFY_DATABASE_RUNTIME_ROLE === "true",
  });
}

const context = createAppContext({
  ...(authenticator ? { authenticator } : {}),
  ...(a2aAuthenticator ? { a2aAuthenticator } : {}),
  ...(agentCardUrl && agentCardAnsName
    ? {
        agentCardConfig: {
          ansName: agentCardAnsName,
          url: agentCardUrl,
          version: agentCardVersion,
        },
      }
    : {}),
  cursorMaximumClockSkewMs,
  cursorTtlMs,
  ...(apiJobQueue ? { jobQueue: apiJobQueue } : {}),
  ...(cursorSigningKeys.length > 0
    ? { cursorSigningKeys }
    : cursorSigningSecret
      ? { cursorSigningSecret }
      : {}),
  cryptographicOperations,
  eventOperationsOptions: {
    criticalDelayMs: positiveInteger(
      process.env.EVENT_CRITICAL_DELAY_MS,
      30 * 60_000,
    ),
    warningDelayMs: positiveInteger(
      process.env.EVENT_WARNING_DELAY_MS,
      5 * 60_000,
    ),
  },
  caseCaptureOperationsOptions: {
    criticalDelayMs: positiveInteger(
      process.env.CASE_CAPTURE_CRITICAL_DELAY_MS,
      15 * 60_000,
    ),
    recentWindowMs: positiveInteger(
      process.env.CASE_CAPTURE_RECENT_WINDOW_MS,
      86_400_000,
    ),
    warningDelayMs: positiveInteger(
      process.env.CASE_CAPTURE_WARNING_DELAY_MS,
      5 * 60_000,
    ),
  },
  subjectActivityDisclosureOptions: {
    maximumTtlMs: positiveInteger(
      process.env.SUBJECT_ACTIVITY_DISCLOSURE_MAX_TTL_MS,
      7 * 86_400_000,
    ),
  },
  ...(workspaceInvitationEmailProviderId &&
  workspaceInvitationEmailProviderUrl &&
  workspaceInvitationAcceptanceBaseUrl
    ? {
        workspaceEmailInvitationAcceptanceBaseUrl:
          workspaceInvitationAcceptanceBaseUrl,
        workspaceEmailInvitationProvider:
          new HttpJsonWorkspaceEmailInvitationProvider(
            workspaceInvitationEmailProviderId,
            workspaceInvitationEmailProviderUrl,
            {
              ...(workspaceInvitationEmailProviderAuthToken
                ? { authToken: workspaceInvitationEmailProviderAuthToken }
                : {}),
              ...(workspaceInvitationEmailProviderAuthSecretReference &&
              workspaceInvitationEmailSecretResolver
                ? {
                    authTokenResolver: () =>
                      workspaceInvitationEmailSecretResolver.resolve(
                        workspaceInvitationEmailProviderAuthSecretReference,
                      ),
                  }
                : {}),
              requireAuthToken: process.env.NODE_ENV === "production",
              requireHttps: process.env.NODE_ENV === "production",
              timeoutMs: positiveInteger(
                process.env.WORKSPACE_INVITATION_EMAIL_PROVIDER_TIMEOUT_MS,
                30_000,
              ),
            },
          ),
      }
    : {}),
  ...(subscriptionProviderId &&
  (subscriptionWebhookSecret || subscriptionWebhookActiveSecretReference)
    ? {
        subscriptionWebhookVerifier:
          subscriptionWebhookAdapter === "stripe"
            ? subscriptionWebhookActiveSecretReference &&
              subscriptionSecretResolver
              ? new SecretResolvingStripeSubscriptionWebhookVerifier(
                  subscriptionProviderId,
                  { reference: subscriptionWebhookActiveSecretReference },
                  subscriptionWebhookVerificationSecretReferences.map(
                    (reference) => ({ reference }),
                  ),
                  stripeSubscriptionPricePlans,
                  subscriptionSecretResolver,
                  {
                    expectedLivemode: stripeExpectedLivemode,
                    maximumAgeSeconds: positiveInteger(
                      process.env.SUBSCRIPTION_WEBHOOK_MAX_AGE_SECONDS,
                      300,
                    ),
                    ...(process.env.SUBSCRIPTION_STRIPE_WORKSPACE_METADATA_KEY?.trim()
                      ? {
                          workspaceMetadataKey:
                            process.env.SUBSCRIPTION_STRIPE_WORKSPACE_METADATA_KEY.trim(),
                        }
                      : {}),
                  },
                )
              : new StripeSubscriptionWebhookVerifier(
                  subscriptionProviderId,
                  subscriptionWebhookSecret!,
                  stripeSubscriptionPricePlans,
                  {
                    expectedLivemode: stripeExpectedLivemode,
                    maximumAgeSeconds: positiveInteger(
                      process.env.SUBSCRIPTION_WEBHOOK_MAX_AGE_SECONDS,
                      300,
                    ),
                    ...(process.env.SUBSCRIPTION_STRIPE_WORKSPACE_METADATA_KEY?.trim()
                      ? {
                          workspaceMetadataKey:
                            process.env.SUBSCRIPTION_STRIPE_WORKSPACE_METADATA_KEY.trim(),
                        }
                      : {}),
                  },
                )
            : subscriptionWebhookActiveSecretReference &&
                subscriptionSecretResolver
              ? new SecretResolvingSubscriptionWebhookVerifier(
                subscriptionProviderId,
                { reference: subscriptionWebhookActiveSecretReference },
                subscriptionWebhookVerificationSecretReferences.map(
                  (reference) => ({ reference }),
                ),
                subscriptionSecretResolver,
                {
                  maximumAgeSeconds: positiveInteger(
                    process.env.SUBSCRIPTION_WEBHOOK_MAX_AGE_SECONDS,
                    300,
                  ),
                },
                )
              : new HmacSubscriptionWebhookVerifier(
                subscriptionProviderId,
                subscriptionWebhookSecret!,
                {
                  maximumAgeSeconds: positiveInteger(
                    process.env.SUBSCRIPTION_WEBHOOK_MAX_AGE_SECONDS,
                    300,
                  ),
                },
              ),
      }
    : {}),
  ...(caseResponseDeliveryProviderId && caseResponseDeliveryProviderUrl
    ? {
        caseResponseDeliveryProvider:
          new HttpJsonCaseResponseDeliveryProvider(
            caseResponseDeliveryProviderId,
            caseResponseDeliveryProviderUrl,
            {
              ...(caseResponseDeliveryProviderAuthToken
                ? { authToken: caseResponseDeliveryProviderAuthToken }
                : {}),
              ...(caseResponseDeliveryProviderAuthSecretReference &&
              caseResponseDeliverySecretResolver
                ? {
                    authTokenResolver: () =>
                      caseResponseDeliverySecretResolver.resolve(
                        caseResponseDeliveryProviderAuthSecretReference,
                      ),
                  }
                : {}),
              maximumResponseBytes: positiveInteger(
                process.env.CASE_RESPONSE_DELIVERY_PROVIDER_MAX_RESPONSE_BYTES,
                64 * 1024,
              ),
              requireAuthToken: process.env.NODE_ENV === "production",
              requireHttps: process.env.NODE_ENV === "production",
              timeoutMs: positiveInteger(
                process.env.CASE_RESPONSE_DELIVERY_PROVIDER_TIMEOUT_MS,
                30_000,
              ),
            },
          ),
      }
    : {}),
  ...(caseResponseDeliveryProviderId &&
  (caseResponseDeliveryWebhookSecret || caseResponseDeliveryWebhookActiveSecretReference)
    ? {
        caseResponseDeliveryWebhookVerifier:
          caseResponseDeliveryWebhookActiveSecretReference && caseResponseDeliverySecretResolver
            ? new SecretResolvingCaseResponseDeliveryWebhookVerifier(
                caseResponseDeliveryProviderId,
                { reference: caseResponseDeliveryWebhookActiveSecretReference },
                caseResponseDeliveryWebhookVerificationSecretReferences.map((reference) => ({ reference })),
                caseResponseDeliverySecretResolver,
                { maximumAgeSeconds: positiveInteger(process.env.CASE_RESPONSE_DELIVERY_WEBHOOK_MAX_AGE_SECONDS, 300) },
              )
            : new HmacCaseResponseDeliveryWebhookVerifier(
                caseResponseDeliveryProviderId,
                caseResponseDeliveryWebhookSecret!,
                { maximumAgeSeconds: positiveInteger(process.env.CASE_RESPONSE_DELIVERY_WEBHOOK_MAX_AGE_SECONDS, 300) },
              ),
      }
    : {}),
  evidenceIntegrity: await evidenceManifestIntegrity(),
  ...(evidenceTimestampAuthority
    ? { evidenceTimestampAuthority }
    : {}),
  evidencePdfRenderer: new PdfLibEvidenceRenderer({
    ...(evidencePdfFontPath ? { fontPath: evidencePdfFontPath } : {}),
  }),
  ...(caseCaptureBucket
    ? {
        caseCaptureDownloadObjectStore: new S3VaultObjectStore(
          caseCaptureBucket,
          {
            ...(process.env.AWS_REGION
              ? { region: process.env.AWS_REGION }
              : {}),
            ...(process.env.CASE_CAPTURE_EXPECTED_BUCKET_OWNER
              ? {
                  expectedBucketOwner:
                    process.env.CASE_CAPTURE_EXPECTED_BUCKET_OWNER,
                }
              : {}),
            ...(process.env.CASE_CAPTURE_KMS_KEY_ID
              ? { kmsKeyId: process.env.CASE_CAPTURE_KMS_KEY_ID }
              : {}),
            ...(process.env.CASE_CAPTURE_S3_ENDPOINT
              ? { endpoint: process.env.CASE_CAPTURE_S3_ENDPOINT }
              : {}),
            ...(process.env.CASE_CAPTURE_S3_FORCE_PATH_STYLE === "true"
              ? { forcePathStyle: true }
              : {}),
          },
        ),
        caseCaptureDownloadTtlMs: positiveInteger(
          process.env.CASE_CAPTURE_DOWNLOAD_TTL_MS,
          5 * 60_000,
        ),
      }
    : {}),
  ...(liveCaptureSessionSecretPrefix
    ? {
        caseCaptureServiceOptions: {
          liveCaptureSecretReferencePrefix: liveCaptureSessionSecretPrefix,
          maximumLiveCaptureApprovalTtlMs: positiveInteger(
            process.env.LIVE_PAGE_CAPTURE_MAX_APPROVAL_TTL_MS,
            15 * 60_000,
          ),
        },
      }
    : {}),
  licensePdfRenderer: new PdfLibLicenseRenderer({
    ...(licensePdfFontPath ? { fontPath: licensePdfFontPath } : {}),
  }),
  ...(configuredLicenseSignatureProvider &&
  configuredLicenseSignatureWebhookVerifier
    ? {
        licenseSignatureProvider: configuredLicenseSignatureProvider,
        licenseSignatureWebhookVerifier:
          configuredLicenseSignatureWebhookVerifier,
        ...(licenseSignatureArtifactBucket
          ? {
              licenseSignatureArtifactStore:
                new S3LicenseSignatureArtifactStore(
                  licenseSignatureArtifactBucket,
                  {
                    ...(process.env.AWS_REGION
                      ? { region: process.env.AWS_REGION }
                      : {}),
                    ...(process.env
                      .LICENSE_SIGNATURE_ARTIFACT_EXPECTED_BUCKET_OWNER
                      ? {
                          expectedBucketOwner:
                            process.env
                              .LICENSE_SIGNATURE_ARTIFACT_EXPECTED_BUCKET_OWNER,
                        }
                      : {}),
                    ...(process.env.LICENSE_SIGNATURE_ARTIFACT_KMS_KEY_ID
                      ? {
                          kmsKeyId:
                            process.env.LICENSE_SIGNATURE_ARTIFACT_KMS_KEY_ID,
                        }
                      : {}),
                    ...(process.env.LICENSE_SIGNATURE_ARTIFACT_S3_ENDPOINT
                      ? {
                          endpoint:
                            process.env.LICENSE_SIGNATURE_ARTIFACT_S3_ENDPOINT,
                        }
                      : {}),
                    ...(process.env
                      .LICENSE_SIGNATURE_ARTIFACT_S3_FORCE_PATH_STYLE === "true"
                      ? { forcePathStyle: true }
                      : {}),
                    retentionDays: positiveInteger(
                      process.env
                        .LICENSE_SIGNATURE_ARTIFACT_RETENTION_DAYS,
                      2_555,
                    ),
                  },
                ),
            }
          : {}),
      }
    : {}),
  workspaceDeletionObjectStores: {
    ...(vaultBucket
      ? {
          vault_source: new S3VaultObjectStore(vaultBucket, {
            ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}),
            ...(process.env.VAULT_EXPECTED_BUCKET_OWNER
              ? { expectedBucketOwner: process.env.VAULT_EXPECTED_BUCKET_OWNER }
              : {}),
            ...(process.env.VAULT_S3_ENDPOINT
              ? { endpoint: process.env.VAULT_S3_ENDPOINT }
              : {}),
            ...(process.env.VAULT_S3_FORCE_PATH_STYLE === "true"
              ? { forcePathStyle: true }
              : {}),
          }),
        }
      : {}),
    ...(vaultPublicBucket
      ? {
          vault_public: new S3VaultObjectStore(vaultPublicBucket, {
            ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}),
            ...(process.env.VAULT_EXPECTED_BUCKET_OWNER
              ? { expectedBucketOwner: process.env.VAULT_EXPECTED_BUCKET_OWNER }
              : {}),
            ...(process.env.VAULT_S3_ENDPOINT
              ? { endpoint: process.env.VAULT_S3_ENDPOINT }
              : {}),
            ...(process.env.VAULT_S3_FORCE_PATH_STYLE === "true"
              ? { forcePathStyle: true }
              : {}),
          }),
        }
      : {}),
    ...(caseEvidenceBucket
      ? {
          case_evidence: new S3VaultObjectStore(caseEvidenceBucket, {
            ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}),
            ...(process.env.CASE_EVIDENCE_EXPECTED_BUCKET_OWNER
              ? {
                  expectedBucketOwner:
                    process.env.CASE_EVIDENCE_EXPECTED_BUCKET_OWNER,
                }
              : {}),
            ...(process.env.CASE_EVIDENCE_S3_ENDPOINT
              ? { endpoint: process.env.CASE_EVIDENCE_S3_ENDPOINT }
              : {}),
            ...(process.env.CASE_EVIDENCE_S3_FORCE_PATH_STYLE === "true"
              ? { forcePathStyle: true }
              : {}),
          }),
        }
      : {}),
    ...(caseCaptureBucket
      ? {
          case_capture: new S3CaseCaptureObjectStore(caseCaptureBucket, {
            ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}),
            ...(process.env.CASE_CAPTURE_EXPECTED_BUCKET_OWNER
              ? {
                  expectedBucketOwner:
                    process.env.CASE_CAPTURE_EXPECTED_BUCKET_OWNER,
                }
              : {}),
            ...(process.env.CASE_CAPTURE_S3_ENDPOINT
              ? { endpoint: process.env.CASE_CAPTURE_S3_ENDPOINT }
              : {}),
            ...(process.env.CASE_CAPTURE_S3_FORCE_PATH_STYLE === "true"
              ? { forcePathStyle: true }
              : {}),
          }),
        }
      : {}),
    ...(monitoringBillingSourceBucket
      ? {
          monitoring_billing_source:
            new S3MonitoringProviderBillingSourceStore(
              monitoringBillingSourceBucket,
              {
                ...(process.env.AWS_REGION
                  ? { region: process.env.AWS_REGION }
                  : {}),
                ...(process.env.MONITORING_BILLING_SOURCE_EXPECTED_BUCKET_OWNER
                  ? {
                      expectedBucketOwner:
                        process.env
                          .MONITORING_BILLING_SOURCE_EXPECTED_BUCKET_OWNER,
                    }
                  : {}),
                ...(process.env.MONITORING_BILLING_SOURCE_S3_ENDPOINT
                  ? {
                      endpoint:
                        process.env.MONITORING_BILLING_SOURCE_S3_ENDPOINT,
                    }
                  : {}),
                ...(process.env.MONITORING_BILLING_SOURCE_S3_FORCE_PATH_STYLE ===
                "true"
                  ? { forcePathStyle: true }
                  : {}),
              },
            ),
        }
      : {}),
  },
  ...(caseEvidenceBucket
    ? {
        caseEvidenceObjectStore: new S3VaultObjectStore(
          caseEvidenceBucket,
          {
            ...(process.env.AWS_REGION
              ? { region: process.env.AWS_REGION }
              : {}),
            ...(process.env.CASE_EVIDENCE_EXPECTED_BUCKET_OWNER
              ? {
                  expectedBucketOwner:
                    process.env.CASE_EVIDENCE_EXPECTED_BUCKET_OWNER,
                }
              : {}),
            ...(process.env.CASE_EVIDENCE_KMS_KEY_ID
              ? {
                  kmsKeyId:
                    process.env.CASE_EVIDENCE_KMS_KEY_ID,
                }
              : {}),
            ...(process.env.CASE_EVIDENCE_S3_ENDPOINT
              ? {
                  endpoint:
                    process.env.CASE_EVIDENCE_S3_ENDPOINT,
                }
              : {}),
            ...(process.env.CASE_EVIDENCE_S3_FORCE_PATH_STYLE ===
            "true"
              ? { forcePathStyle: true }
              : {}),
          },
        ),
        caseEvidenceOptions: {
          downloadTtlMs: positiveInteger(
            process.env.CASE_EVIDENCE_DOWNLOAD_TTL_MS,
            5 * 60_000,
          ),
          maxFileSizeBytes: positiveInteger(
            process.env.CASE_EVIDENCE_MAX_FILE_SIZE_BYTES,
            25 * 1024 * 1024,
          ),
        },
      }
    : {}),
  ...(pool
    ? { repositories: createPostgresRepositories(pool) }
    : {}),
  vaultOptions: {
    publicDownloadTtlMs: positiveInteger(
      process.env.VAULT_PUBLIC_DOWNLOAD_TTL_MS,
      5 * 60_000,
    ),
  },
  ...(vaultBucket
    ? {
        vaultObjectStore: new S3VaultObjectStore(vaultBucket, {
          ...(process.env.AWS_REGION
            ? { region: process.env.AWS_REGION }
            : {}),
          ...(process.env.VAULT_EXPECTED_BUCKET_OWNER
            ? {
                expectedBucketOwner:
                  process.env.VAULT_EXPECTED_BUCKET_OWNER,
              }
            : {}),
          ...(process.env.VAULT_KMS_KEY_ID
            ? { kmsKeyId: process.env.VAULT_KMS_KEY_ID }
            : {}),
          ...(process.env.VAULT_S3_ENDPOINT
            ? { endpoint: process.env.VAULT_S3_ENDPOINT }
            : {}),
          ...(process.env.VAULT_S3_FORCE_PATH_STYLE === "true"
            ? { forcePathStyle: true }
            : {}),
        }),
      }
    : {}),
  ...(vaultPublicBucket
    ? {
        vaultPublicObjectStore: new S3VaultObjectStore(vaultPublicBucket, {
          ...(process.env.AWS_REGION
            ? { region: process.env.AWS_REGION }
            : {}),
          ...(process.env.VAULT_EXPECTED_BUCKET_OWNER
            ? { expectedBucketOwner: process.env.VAULT_EXPECTED_BUCKET_OWNER }
            : {}),
          ...(process.env.VAULT_PUBLIC_KMS_KEY_ID
            ? { kmsKeyId: process.env.VAULT_PUBLIC_KMS_KEY_ID }
            : {}),
          ...(process.env.VAULT_S3_ENDPOINT
            ? { endpoint: process.env.VAULT_S3_ENDPOINT }
            : {}),
          ...(process.env.VAULT_S3_FORCE_PATH_STYLE === "true"
            ? { forcePathStyle: true }
            : {}),
        }),
      }
    : {}),
});
const app = createServer({ context, logger: true });

if (pool) {
  app.addHook("onClose", async () => {
    await pool.end();
  });
}
if (apiJobQueue) app.addHook("onClose", async () => apiJobQueue.close());

await app.listen({ host, port });

const shutdown = async (signal: string): Promise<void> => {
  app.log.info({ signal }, "Shutting down API");
  await app.close();
  process.exit(0);
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

function evidenceVerificationKeys(
  value: string | undefined,
  variableName: string,
): Record<string, string> {
  const normalized = value?.trim();

  if (!normalized) {
    return {};
  }

  const parsed: unknown = JSON.parse(normalized);

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    Array.isArray(parsed) ||
    Object.values(parsed).some((secret) => typeof secret !== "string")
  ) {
    throw new Error(
      `${variableName}은 key ID와 키 문자열의 JSON 객체여야 합니다.`,
    );
  }

  return parsed as Record<string, string>;
}

async function evidenceManifestIntegrity() {
  const hmac = evidenceSigningSecret
    ? new HmacEvidenceManifestIntegrity(evidenceSigningSecret, {
        keyId:
          process.env.EVIDENCE_SIGNING_KEY_ID?.trim() ||
          "evidence-hmac-v1",
        verificationKeys: evidenceVerificationKeys(
          process.env.EVIDENCE_VERIFICATION_KEYS_JSON,
          "EVIDENCE_VERIFICATION_KEYS_JSON",
        ),
      })
    : null;

  if (evidenceKmsKeyId) {
    const kms = await AwsKmsEd25519EvidenceManifestIntegrity.create(
      evidenceKmsKeyId,
      {
        keyId:
          process.env.EVIDENCE_KMS_SIGNING_KEY_ID?.trim() ||
          "evidence-kms-ed25519-v1",
        legacyDirectVerificationPublicKeys: evidenceVerificationKeys(
          process.env.EVIDENCE_ED25519_VERIFICATION_PUBLIC_KEYS_JSON,
          "EVIDENCE_ED25519_VERIFICATION_PUBLIC_KEYS_JSON",
        ),
        maxAttempts: positiveInteger(
          process.env.EVIDENCE_KMS_MAX_ATTEMPTS,
          3,
        ),
        observer: cryptographicOperations,
        verificationPublicKeys: evidenceVerificationKeys(
          process.env.EVIDENCE_KMS_VERIFICATION_PUBLIC_KEYS_JSON,
          "EVIDENCE_KMS_VERIFICATION_PUBLIC_KEYS_JSON",
        ),
        ...(process.env.AWS_REGION
          ? { region: process.env.AWS_REGION }
          : {}),
        ...(process.env.EVIDENCE_KMS_ENDPOINT?.trim()
          ? { endpoint: process.env.EVIDENCE_KMS_ENDPOINT.trim() }
          : {}),
      },
    );
    return hmac
      ? new EvidenceManifestIntegrityKeyRing(kms, [hmac])
      : kms;
  }

  if (evidenceEd25519PrivateKey) {
    const ed25519 = new Ed25519EvidenceManifestIntegrity(
      evidenceEd25519PrivateKey,
      {
        keyId:
          process.env.EVIDENCE_ED25519_SIGNING_KEY_ID?.trim() ||
          "evidence-ed25519-v1",
        verificationPublicKeys: evidenceVerificationKeys(
          process.env.EVIDENCE_ED25519_VERIFICATION_PUBLIC_KEYS_JSON,
          "EVIDENCE_ED25519_VERIFICATION_PUBLIC_KEYS_JSON",
        ),
      },
    );
    return hmac
      ? new EvidenceManifestIntegrityKeyRing(ed25519, [hmac])
      : ed25519;
  }

  return (
    hmac ??
    new HmacEvidenceManifestIntegrity(
      "development-only-evidence-signing-secret-change-me",
      { keyId: "development-evidence-hmac-v1" },
    )
  );
}

function base64Pem(
  value: string | undefined,
  variableName: string,
): string | undefined {
  const normalized = value?.trim();
  if (!normalized) return undefined;

  const decoded = Buffer.from(normalized, "base64").toString("utf8");
  if (!decoded.includes("-----BEGIN") || !decoded.includes("KEY-----")) {
    throw new Error(`${variableName}은 base64 인코딩 PEM 키여야 합니다.`);
  }
  return decoded;
}

function positiveInteger(
  value: string | undefined,
  fallback: number,
): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isSafeInteger(parsed) && parsed > 0
    ? parsed
    : fallback;
}

function positiveIntegerOrZero(
  value: string | undefined,
  fallback: number,
): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error("0 이상의 정수 환경 변수가 필요합니다.");
  }
  return parsed;
}

function stringArray(value: string | undefined, label: string): string[] {
  if (!value?.trim()) return [];
  const parsed = JSON.parse(value) as unknown;
  if (
    !Array.isArray(parsed) ||
    parsed.length > 20 ||
    parsed.some(
      (item) =>
        typeof item !== "string" ||
        !item.trim() ||
        item.length > 500,
    )
  ) {
    throw new Error(`${label}은 secret 참조 문자열 JSON 배열이어야 합니다.`);
  }
  return [...new Set(parsed.map((item) => item.trim()))];
}

function stripePricePlans(
  value: string | undefined,
): Record<string, StripeSubscriptionPricePlan> {
  if (!value?.trim()) return {};
  const parsed: unknown = JSON.parse(value);
  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    Object.keys(parsed).length > 1_000 ||
    Object.values(parsed).some(
      (item) => !item || typeof item !== "object" || Array.isArray(item),
    )
  ) {
    throw new Error(
      "SUBSCRIPTION_STRIPE_PRICE_PLANS_JSON은 price별 plan·limits JSON 객체여야 합니다.",
    );
  }
  return parsed as Record<string, StripeSubscriptionPricePlan>;
}

function requiredBoolean(value: string | undefined, label: string): boolean {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  throw new Error(`${label}은 true 또는 false여야 합니다.`);
}

function cursorSigningKeyRing(
  value: string | undefined,
): Array<{ id: string; secret: string }> {
  if (!value?.trim()) return [];
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > 10) {
    throw new Error("API_CURSOR_SIGNING_KEYS_JSON은 1~10개 키의 JSON 배열이어야 합니다.");
  }
  if (parsed.some((item) =>
    typeof item !== "object" || item === null || Array.isArray(item) ||
    typeof (item as Record<string, unknown>).id !== "string" ||
    typeof (item as Record<string, unknown>).secret !== "string",
  )) {
    throw new Error("API_CURSOR_SIGNING_KEYS_JSON 항목에는 id와 secret 문자열이 필요합니다.");
  }
  return parsed.map((item) => ({
    id: (item as { id: string }).id,
    secret: (item as { secret: string }).secret,
  }));
}
