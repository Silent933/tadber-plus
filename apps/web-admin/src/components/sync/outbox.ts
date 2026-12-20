export const OUTBOX_KEY = "tadber_pos_outbox_v1";

export type OutboxEvent = {
  id: string;
  eventType: "pos.invoice.created" | "pos.return.created" | "pos.shift.opened" | "pos.shift.closed";
  entityId: string;
  payload: Record<string, unknown>;
  createdAt: string;
  status: "pending" | "synced" | "error";
  error?: string;
};

export function readOutbox(): OutboxEvent[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(OUTBOX_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as OutboxEvent[]) : [];
  } catch {
    return [];
  }
}

function writeOutbox(events: OutboxEvent[]) {
  window.localStorage.setItem(OUTBOX_KEY, JSON.stringify(events));
  window.dispatchEvent(new CustomEvent("tadber:outbox-change", { detail: { count: events.filter((e) => e.status !== "synced").length } }));
}

export function enqueueOutboxEvent(event: Omit<OutboxEvent, "createdAt" | "status">): OutboxEvent {
  const next = readOutbox();
  const full: OutboxEvent = { ...event, createdAt: new Date().toISOString(), status: "pending" };
  next.push(full);
  writeOutbox(next);
  return full;
}

export function markOutbox(ids: string[], status: "synced" | "error", error?: string) {
  const idSet = new Set(ids);
  const next = readOutbox().map((e) => (idSet.has(e.id) ? { ...e, status, error } : e));
  writeOutbox(next);
}

export function clearSyncedOutbox() {
  writeOutbox(readOutbox().filter((e) => e.status !== "synced"));
}

export function removeOutboxIds(ids: string[]) {
  const idSet = new Set(ids);
  writeOutbox(readOutbox().filter((e) => !idSet.has(e.id)));
}
