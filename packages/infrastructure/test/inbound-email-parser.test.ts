import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { BoundedRfc822InboundEmailParser } from "../src/index.js";

describe("bounded RFC 822 inbound email parser", () => {
  it("extracts a folded, encoded message body and attachment without executing HTML", async () => {
    const raw = multipartEmail();
    const parsed = await new BoundedRfc822InboundEmailParser().parse(
      Buffer.from(raw).toString("base64"),
    );

    expect(parsed).toMatchObject({
      body: "게시물을 삭제했습니다.",
      bodySource: "text_plain",
      bodyTruncated: false,
      rawMessageSha256: createHash("sha256").update(raw).digest("hex"),
      senderAddress: "rights@example.org",
      senderName: "권리 담당자",
      subject: "Re: 삭제 요청",
    });
    expect(parsed.attachments).toEqual([
      expect.objectContaining({
        contentType: "application/pdf",
        fileName: "result.pdf",
        sha256: createHash("sha256")
          .update("%PDF-1.4\n%%EOF\n")
          .digest("hex"),
        sizeBytes: 15,
      }),
    ]);
    expect(new TextDecoder().decode(parsed.attachments[0]!.body)).toBe(
      "%PDF-1.4\n%%EOF\n",
    );
  });

  it("sanitizes HTML-only bodies while keeping the original bytes separately", async () => {
    const raw = [
      "From: sender@example.org",
      "Subject: HTML reply",
      "Content-Type: text/html; charset=utf-8",
      "",
      "<p>처리 <strong>완료</strong></p><script>alert(1)</script>",
    ].join("\r\n");
    const parsed = await new BoundedRfc822InboundEmailParser().parse(
      Buffer.from(raw).toString("base64"),
    );

    expect(parsed.bodySource).toBe("html_sanitized");
    expect(parsed.body).toBe("처리 완료");
    expect(parsed.body).not.toContain("alert");
    expect(new TextDecoder().decode(parsed.rawMessage)).toContain("<script>");
  });

  it("rejects non-canonical base64 and incomplete multipart messages", async () => {
    const parser = new BoundedRfc822InboundEmailParser();
    await expect(parser.parse("not-base64")).rejects.toThrow(/base64/u);
    const incomplete = [
      "From: sender@example.org",
      'Content-Type: multipart/mixed; boundary="broken"',
      "",
      "--broken",
      "Content-Type: text/plain",
      "",
      "body",
    ].join("\r\n");
    await expect(
      parser.parse(Buffer.from(incomplete).toString("base64")),
    ).rejects.toThrow(/경계/u);
  });

  it("treats a boundary token inside a body line as content", async () => {
    const raw = [
      "From: sender@example.org",
      'Content-Type: multipart/mixed; boundary="safe-boundary"',
      "",
      "--safe-boundary",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "본문 안의 x--safe-boundary 토큰은 경계가 아닙니다.",
      "--safe-boundary--",
      "",
    ].join("\r\n");
    const parsed = await new BoundedRfc822InboundEmailParser().parse(
      Buffer.from(raw).toString("base64"),
    );

    expect(parsed.body).toContain("x--safe-boundary");
  });
});

function multipartEmail(): string {
  const body = Buffer.from("게시물을 삭제했습니다.").toString("base64");
  const attachment = Buffer.from("%PDF-1.4\n%%EOF\n").toString("base64");
  return [
    "From: =?UTF-8?B?6raM66asIOuLtOuLueyekA==?= <rights@example.org>",
    "Subject: =?UTF-8?B?UmU6IOyCreygnCDsmpTssq0=?=",
    'Content-Type: multipart/mixed; boundary="mail-boundary"',
    "",
    "--mail-boundary",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    body,
    "--mail-boundary",
    'Content-Type: application/pdf; name="result.pdf"',
    'Content-Disposition: attachment; filename="result.pdf"',
    "Content-Transfer-Encoding: base64",
    "",
    attachment,
    "--mail-boundary--",
    "",
  ].join("\r\n");
}
