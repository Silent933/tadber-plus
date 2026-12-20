"use client";

import { useMemo, useState } from "react";

type Rule = {
  id: string;
  name_ar: string;
  barcode_type: string;
  regex_pattern: string;
  weight_group: number | null;
  price_group: number | null;
};

export function DecodeTest({ rules }: { rules: Rule[] }) {
  const [ruleId, setRuleId] = useState(rules[0]?.id ?? "");
  const [barcode, setBarcode] = useState("");
  const rule = rules.find((r) => r.id === ruleId) ?? null;

  const result = useMemo(() => {
    if (!rule || !barcode.trim()) return null;
    try {
      const match = new RegExp(rule.regex_pattern).exec(barcode.trim());
      if (!match) return { ok: false, message: "الباركود لا يطابق النمط." };
      const raw = (index: number | null) => (index != null && match[index] ? match[index] : null);
      const weightRaw = raw(rule.weight_group);
      const priceRaw = raw(rule.price_group);
      return {
        ok: true,
        matched: match[0],
        groups: match.slice(1),
        weight: weightRaw != null ? Number(weightRaw) / 1000 : null,
        price: priceRaw != null ? Number(priceRaw) / 100 : null,
      };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : "نمط غير صالح." };
    }
  }, [rule, barcode]);

  if (!rules.length) return <p style={muted}>أضف قاعدة أولًا لاختبار فك الباركود.</p>;

  return (
    <div style={{ display: "grid", gap: 8 }}>
      <label style={label}>القاعدة
        <select value={ruleId} onChange={(e) => setRuleId(e.target.value)} style={input}>
          {rules.map((r) => <option key={r.id} value={r.id}>{r.name_ar} ({r.barcode_type})</option>)}
        </select>
      </label>
      <label style={label}>الباركود
        <input value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="مثال: 1234567890123" style={input} dir="ltr" />
      </label>
      {rule ? <code style={{ fontSize: 11, color: "#666" }}>{rule.regex_pattern}</code> : null}
      {result ? (
        <div style={{ background: result.ok ? "#eef6f1" : "#fff5f5", borderRadius: 8, padding: 10, fontSize: 13 }}>
          {result.ok ? (
            <>
              <div>تطابق: <code>{result.matched}</code></div>
              <div>المجموعات: {(result.groups ?? []).join(" | ") || "-"}</div>
              {result.weight != null ? <div>الوزن (كجم، بافتراض 3 خانات عشرية): {result.weight}</div> : null}
              {result.price != null ? <div>السعر (بافتراض 2 عشرية): {result.price}</div> : null}
            </>
          ) : <span style={{ color: "#b42318" }}>{result.message}</span>}
        </div>
      ) : null}
    </div>
  );
}

const label: React.CSSProperties = { display: "grid", gap: 4, fontSize: 12 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 6, padding: "7px 9px", fontSize: 13 };
const muted: React.CSSProperties = { color: "#666", fontSize: 13 };
