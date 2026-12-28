import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Tadber Store",
    short_name: "Tadber",
    description: "Tadber lightweight store PWA (catalog, QR scan, orders, reports snapshot).",
    start_url: "/store",
    display: "standalone",
    background_color: "#f7f7f5",
    theme_color: "#1f6f43",
    lang: "ar",
    dir: "rtl",
    icons: [
      { src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icons/maskable.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" }
    ]
  };
}
