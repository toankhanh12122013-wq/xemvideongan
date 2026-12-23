import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "Mindful Screen — Video tương tác",
  description: "Xem video, dừng trả lời câu hỏi, lưu kết quả từng học sinh. Dừng 10 giây · Đổi 15 phút · Cây Hạnh Phúc.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
