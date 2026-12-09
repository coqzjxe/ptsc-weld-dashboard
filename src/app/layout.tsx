import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PTSC M&C – Điều phối hàn & Năng suất thợ hàn",
  description: "Welding Coordination & Welder Productivity Dashboard – Tổ Quản lý điều phối thi công & R&D",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
