import type { CaseResponseInboundBodySource } from "@artist-guild/contracts";

export interface ParsedCaseResponseInboundAttachment {
  body: Uint8Array;
  contentType: string;
  fileName: string;
  sha256: string;
  sizeBytes: number;
}

export interface ParsedCaseResponseInboundEmail {
  attachments: ParsedCaseResponseInboundAttachment[];
  body: string;
  bodySource: CaseResponseInboundBodySource;
  bodyTruncated: boolean;
  rawMessage: Uint8Array;
  rawMessageSha256: string;
  senderAddress: string;
  senderName?: string;
  subject?: string;
}

export interface CaseResponseInboundEmailParser {
  parse(rawMessageBase64: string): Promise<ParsedCaseResponseInboundEmail>;
}
