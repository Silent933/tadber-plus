import type { Metadata, Viewport } from "next";
import { SWRegister } from "@/components/sync/sw-register";
import "./globals.css";

export const metadata: Metadata = {
  title: "تدبير | Tadber",
  description: "Tadber lightweight store PWA and admin entry",
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: "#1f6f43",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body style={{ fontFamily: "Tahoma, Arial, sans-serif", margin: 0, background: "#f7f7f5", color: "#1d1d1b" }}>
        {children}
        <SWRegister />
      </body>
    </html>
  );
}
