import {
  CaseResponseDeliveryProviderError,
  type CaseResponseDeliveryProvider,
} from "@artist-guild/domain";

export class DisabledCaseResponseDeliveryProvider
  implements CaseResponseDeliveryProvider
{
  readonly providerId = "disabled";

  async send(): Promise<never> {
    throw new CaseResponseDeliveryProviderError(
      "provider_not_configured",
      "대응 문서 발송 공급자가 구성되지 않았습니다.",
    );
  }
}
