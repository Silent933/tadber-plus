"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

const shellId = "app-shell";

export function MobileNavControls() {
  const pathname = usePathname();

  useEffect(() => {
    document.getElementById(shellId)?.classList.remove("nav-open");
  }, [pathname]);

  function toggle() {
    document.getElementById(shellId)?.classList.toggle("nav-open");
  }

  function close() {
    document.getElementById(shellId)?.classList.remove("nav-open");
  }

  return (
    <>
      <button type="button" className="mobile-nav-btn" aria-label="قائمة التنقل" onClick={toggle}>
        ☰
      </button>
      <button type="button" className="nav-backdrop" aria-label="إغلاق القائمة" onClick={close} />
    </>
  );
}
