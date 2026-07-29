import {
  ImageSandboxServiceTransformer,
  SharpDerivativeTransformer,
} from "@artist-guild/infrastructure";
import { describe, expect, it } from "vitest";

import { createVaultDerivativeTransformer } from "../src/vault-derivative-transformer-factory.js";

describe("createVaultDerivativeTransformer", () => {
  it("uses the remote sandbox when its URL is configured", () => {
    const transformer = createVaultDerivativeTransformer({
      IMAGE_SANDBOX_AUTH_TOKEN: "sandbox-secret",
      IMAGE_SANDBOX_SERVICE_URL: "http://127.0.0.1:4200",
      NODE_ENV: "production",
    });

    expect(transformer).toBeInstanceOf(
      ImageSandboxServiceTransformer,
    );
    expect(transformer?.supports("application/pdf")).toBe(true);
    expect(
      transformer?.supports("image/vnd.adobe.photoshop"),
    ).toBe(true);
  });

  it("fails closed in production without a sandbox URL", () => {
    expect(
      createVaultDerivativeTransformer({
        NODE_ENV: "production",
      }),
    ).toBeUndefined();
  });

  it("fails closed in production without a sandbox token", () => {
    expect(
      createVaultDerivativeTransformer({
        IMAGE_SANDBOX_SERVICE_URL: "http://127.0.0.1:4200",
        NODE_ENV: "production",
      }),
    ).toBeUndefined();
  });

  it("keeps the local transformer only as a development fallback", () => {
    const transformer = createVaultDerivativeTransformer({
      NODE_ENV: "development",
    });

    expect(transformer).toBeInstanceOf(SharpDerivativeTransformer);
  });
});
