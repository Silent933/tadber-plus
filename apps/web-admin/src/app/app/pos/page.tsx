import { redirect } from "next/navigation";
import { requireAuthedContext, canUsePos } from "@/lib/guards";
import { loadPosContext, loadCurrentShift, loadRecentInvoices } from "./_data";
import { loadSaleCatalog } from "./_catalog";
import { PosClient } from "./pos-client";

export default async function PosPage() {
  const ctx = await requireAuthedContext();
  if (!canUsePos(ctx)) redirect("/app");
  const [posContext, shiftState, catalog, invoices] = await Promise.all([
    loadPosContext(ctx.profile.tenant_id),
    loadCurrentShift(ctx.profile.tenant_id, ctx.profile.id),
    loadSaleCatalog(ctx.profile.tenant_id),
    loadRecentInvoices(ctx.profile.tenant_id, null, 30),
  ]);

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 22 }}>نقطة البيع</h1>
        <p style={{ margin: "4px 0 0", color: "#666", fontSize: 13 }}>بيع سريع، دفع مختلط، مرتجعات، وتقرير إقفال الوردية. التعامل مع النقص ممنوع افتراضيًا.</p>
      </div>
      {shiftState.error ? <p style={{ color: "#b42318", fontSize: 12 }}>تعذر تحميل الوردية الحالية: {shiftState.error}</p> : null}
      <PosClient
        branches={posContext.branches}
        warehouses={posContext.warehouses}
        paymentMethods={posContext.paymentMethods}
        terminals={posContext.terminals}
        shift={shiftState.shift}
        variants={catalog.variants}
        invoices={invoices.invoices}
        warnings={[...posContext.warnings, ...catalog.warnings]}
      />
    </div>
  );
}
