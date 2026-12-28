import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

// Low-load mode (Option B): public store/PWA + store API only.
// Legacy heavy admin UI remains disabled by default to protect resources.
// Set TADBER_WEB_ADMIN_ENABLED=1 to allow /app and /api/admin routes (authenticated by app).

const DOWNLOAD_URL = process.env.TADBER_DOWNLOAD_URL || "";
const ADMIN_ENABLED = process.env.TADBER_WEB_ADMIN_ENABLED === "1";

function allow(pathname: string) {
  if (pathname === "/sw.js" || pathname === "/manifest.webmanifest" || pathname === "/favicon.ico") return true;
  if (pathname.startsWith("/icons/") || pathname.startsWith("/_next/") || pathname.startsWith("/public/")) return true;
  if (pathname === "/" || pathname.startsWith("/store") || pathname.startsWith("/order")) return true;
  if (pathname.startsWith("/api/store") || pathname === "/api/health") return true;
  if (ADMIN_ENABLED && (pathname.startsWith("/app") || pathname.startsWith("/api"))) return true;
  return false;
}

const LANDING = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="theme-color" content="#1f6f43" />
  <link rel="manifest" href="/manifest.webmanifest" />
  <title>تدبير | المتجر والطلبات</title>
  <style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f7f5;color:#1d1d1b;font-family:Tahoma,Arial,sans-serif;padding:20px}
    .card{max-width:640px;background:#fff;border:1px solid #e5e5e0;border-radius:14px;padding:28px;box-shadow:0 8px 30px rgba(0,0,0,.05)}
    h1{font-size:24px;margin:0 0 10px} p{line-height:1.8;color:#555}
    .row{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}
    a.btn{display:inline-block;background:#1f6f43;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none}
    a.ghost{background:#eef2ee;color:#1f6f43}
    .muted{font-size:13px;color:#777;margin-top:14px}
  </style>
</head>
<body>
  <div class="card">
    <h1>تدبير — المتجر الإلكتروني (وضع خفيف)</h1>
    <p>هذه الصفحة مخصصة لعرض المنتجات وطلبها عبر QR/الرابط بدون حمل زائد على قاعدة البيانات. الطلبات تُرسل بشكل ذري وتُسحب إلى تطبيق تدبير POS لمعالجتها.</p>
    <div class="row">
      <a class="btn" href="/store">فتح المتجر</a>
      __DOWNLOAD__
    </div>
    <p class="muted">للموظفين: استخدم تطبيق Tadber POS. واجهة الإدارة الكاملة على الويب معطلة افتراضياً لتقليل الاستهلاك.</p>
  </div>
  <script>if('serviceWorker' in navigator){window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));}</script>
</body>
</html>`;

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (allow(pathname)) return NextResponse.next();
  const html = LANDING.replace("__DOWNLOAD__", DOWNLOAD_URL ? `<a class="btn ghost" href="${DOWNLOAD_URL.replace(/"/g, "&quot;")}">تحميل تطبيق POS</a>` : "");
  return new NextResponse(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" },
  });
}

export const config = { matcher: ["/:path*"] };
