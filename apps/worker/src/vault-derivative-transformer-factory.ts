import type { VaultDerivativeTransformer } from "@artist-guild/domain";
import {
  ImageSandboxServiceTransformer,
  SharpDerivativeTransformer,
} from "@artist-guild/infrastructure";

export function createVaultDerivativeTransformer(
  environment: NodeJS.ProcessEnv = process.env,
): VaultDerivativeTransformer | undefined {
  const serviceUrl =
    environment.IMAGE_SANDBOX_SERVICE_URL?.trim();

  if (serviceUrl) {
    const authToken =
      environment.IMAGE_SANDBOX_AUTH_TOKEN?.trim();

    if (environment.NODE_ENV === "production" && !authToken) {
      return undefined;
    }

    return new ImageSandboxServiceTransformer(serviceUrl, {
      ...(authToken ? { authToken } : {}),
      maxResponseBytes: positiveInteger(
        environment.DERIVATIVE_MAX_OUTPUT_BYTES,
        16 * 1024 * 1024,
      ),
      timeoutMs: positiveInteger(
        environment.IMAGE_SANDBOX_SERVICE_TIMEOUT_MS,
        60_000,
      ),
    });
  }

  if (environment.NODE_ENV === "production") {
    return undefined;
  }

  return new SharpDerivativeTransformer({
    maxDimension: positiveInteger(
      environment.DERIVATIVE_MAX_DIMENSION,
      2_048,
    ),
    maxInputBytes: positiveInteger(
      environment.DERIVATIVE_MAX_INPUT_BYTES,
      100 * 1024 * 1024,
    ),
    maxInputChannels: positiveInteger(
      environment.DERIVATIVE_MAX_INPUT_CHANNELS,
      5,
    ),
    maxInputPixels: positiveInteger(
      environment.DERIVATIVE_MAX_INPUT_PIXELS,
      100_000_000,
    ),
    maxOutputBytes: positiveInteger(
      environment.DERIVATIVE_MAX_OUTPUT_BYTES,
      16 * 1024 * 1024,
    ),
    timeoutMs: positiveInteger(
      environment.DERIVATIVE_TIMEOUT_MS,
      30_000,
    ),
  });
}

function positiveInteger(
  value: string | undefined,
  fallback: number,
): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}
