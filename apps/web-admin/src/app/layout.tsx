import type { Metadata } from "next";
import { SWRegister } from "@/components/sync/sw-register";
import "./globals.css";

export const metadata: Metadata = {
  title: "تَدبير | Tadber",
  description: "Tadber admin console",
  manifest: "/manifest.webmanifest"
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
