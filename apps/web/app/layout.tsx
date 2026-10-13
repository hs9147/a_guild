import type { Metadata } from "next";
import type { ReactNode } from "react";

import "./globals.css";

export const metadata: Metadata = {
  description: "디자이너·뮤지션 등 미디어 아티스트의 독립 작품, 참여 크레딧과 창작·공개 이력을 연결하는 Artist Guild",
  title: "Artist Guild",
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
