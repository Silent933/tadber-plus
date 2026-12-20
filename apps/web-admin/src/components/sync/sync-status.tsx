"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { markOutbox, readOutbox } from "@/components/sync/outbox";

export function SyncStatusBadge() {
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    const update = () => {
      setOnline(typeof navigator === "undefined" ? true : navigator.onLine);
      setPending(readOutbox().filter((e) => e.status !== "synced").length);
    };
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    window.addEventListener("tadber:outbox-change", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      window.removeEventListener("tadber:outbox-change", update);
    };
  }, []);

  async function syncNow() {
    if (!online || syncing || pending === 0) return;
    setSyncing(true);
    try {
      const queued = readOutbox().filter((e) => e.status !== "synced");
      const response = await fetch("/api/pos/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ events: queued }) });
      if (response.ok) {
        markOutbox(queued.map((e) => e.id), "synced");
      } else {
        markOutbox(queued.map((e) => e.id), "error", `sync failed (${response.status})`);
      }
      setPending(readOutbox().filter((e) => e.status !== "synced").length);
    } finally {
      setSyncing(false);
    }
  }

  const tone = !online ? "#a61b1b" : pending > 0 ? "#9a5b00" : "#1f6f43";
  const label = !online ? "Offline" : pending > 0 ? `${pending} pending` : "Online";

  return (
    <div className="sync-status" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 5, color: tone }}>
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: tone }} />
        {syncing ? "Syncing…" : label}
      </span>
      {pending > 0 ? <button type="button" onClick={syncNow} disabled={!online || syncing} style={{ border: "1px solid #bbb", background: "#fff", borderRadius: 6, padding: "3px 8px", cursor: "pointer" }}>Sync now</button> : null}
      <Link href="/app/pos/sync" style={{ color: "#1f6f43" }}>Sync</Link>
    </div>
  );
}
