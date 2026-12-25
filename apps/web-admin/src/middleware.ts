import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

// Tadber is desktop-only. The website serves no pages, no APIs and no data.
// To restore web access temporarily, revert this file (deployment/code change only).
const DOWNLOAD_URL = process.env.TADBER_DOWNLOAD_URL || "";

const PAGE = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>تَدبير — التطبيق فقط</title>
  <style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f7f5;color:#1d1d1b;font-family:Tahoma,Arial,sans-serif;padding:20px}
    .card{max-width:540px;background:#fff;border:1px solid #e5e5e0;border-radius:14px;padding:28px;box-shadow:0 8px 30px rgba(0,0,0,.05)}
    h1{font-size:22px;margin:0 0 10px} p{line-height:1.8;color:#555}
    a{display:inline-block;margin-top:10px;background:#1f6f43;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none}
  </style>
</head>
<body>
  <div class="card">
    <h1>تَدبير يعمل عبر تطبيق سطح المكتب فقط</h1>
    <p>لم يعد الموقع متاحًا ولا يعرض أي بيانات. يُرجى تثبيت برنامج «تَدبير POS» على جهازك وتشغيل جميع العمليات من التطبيق.</p>
    <p style="font-size:13px">للحصول على ملف التثبيت أو مفتاح التنشيط، تواصل مع مالك النظام.</p>
    __DOWNLOAD__
  </div>
</body>
</html>`;

export function middleware(_request: NextRequest) {
  const html = PAGE.replace(
    "__DOWNLOAD__",
    DOWNLOAD_URL ? `<a href="${DOWNLOAD_URL.replace(/"/g, "&quot;")}">تحميل تطبيق تَدبير POS</a>` : ""
  );
  return new NextResponse(html, {
    status: 403,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

export const config = {
  matcher: ["/", "/:path*"],
};
