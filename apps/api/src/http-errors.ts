import type { ApiErrorResponse } from "@artist-guild/contracts";

export class HttpRequestError extends Error {
  override readonly name = "HttpRequestError";

  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function toApiError(
  error: HttpRequestError,
  requestId: string,
): ApiErrorResponse {
  return {
    code: error.code,
    message: error.message,
    requestId,
  };
}
