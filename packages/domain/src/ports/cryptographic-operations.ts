import type {
  CryptographicOperationName,
  CryptographicOperationService,
  CryptographicOperationsStatusResponse,
} from "@artist-guild/contracts";

export interface CryptographicOperationObservation {
  at: string;
  durationMs: number;
  failureCode?: string;
  operation: CryptographicOperationName;
  outcome: "failed" | "succeeded";
  service: CryptographicOperationService;
}

export interface CryptographicOperationObserver {
  record(observation: CryptographicOperationObservation): void;
}

export interface CryptographicOperationsQuery {
  status(): CryptographicOperationsStatusResponse;
}
