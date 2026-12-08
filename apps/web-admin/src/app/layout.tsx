import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "تَدبير | Tadber",
  description: "Tadber admin console (P1 foundation)"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body style={{ fontFamily: "Tahoma, Arial, sans-serif", margin: 0, background: "#f7f7f5", color: "#1d1d1b" }}>
        {children}
      </body>
    </html>
  );
}
