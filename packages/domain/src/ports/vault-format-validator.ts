export type VaultFormatValidationResult =
  | {
      validator: string;
      verdict: "valid";
    }
  | {
      failureCode:
        | "file_structure_invalid"
        | "polyglot_suspected";
      validator: string;
      verdict: "invalid";
    };

export interface VaultFormatValidator {
  readonly contentType: string;
  validate(
    source: AsyncIterable<Uint8Array>,
  ): Promise<VaultFormatValidationResult>;
}
