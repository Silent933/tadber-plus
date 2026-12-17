"use client";

import { useEffect } from "react";

export function SWRegister() {
  useEffect(() => {
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Offline support is best-effort; the app remains usable online.
      });
    }
  }, []);
  return null;
}
