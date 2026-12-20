export function asMoney(n: number | string | null | undefined) {
  const v = typeof n === "number" ? n : Number(n ?? 0);
  if (!Number.isFinite(v)) return "0";
  return v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export function newIdempotencyKey() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `idem_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

export function errMsg(e: unknown) {
  if (e && typeof e === "object" && "message" in e && typeof (e as any).message === "string") return (e as any).message;
  return String(e ?? "خطأ غير معروف");
}

export function isOnline() {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}
