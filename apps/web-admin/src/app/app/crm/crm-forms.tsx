"use client";

import { useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { ConfirmSubmitButton } from "@/components/ui-client";
import {
  acceptQuoteAction, addProjectMemberAction, addProjectNoteAction, completeTaskAction,
  convertQuoteToInvoiceAction, createActivityAction, createAttachmentAction, createContactAction, createLeadAction,
  createProjectAction, createQuoteAction, createTaskAction, ensureDefaultPipelineAction,
  moveLeadStageAction, type CrmActionState,
} from "./actions";

type Option = { id: string; label: string };
const initial: CrmActionState = {};
const label: React.CSSProperties = { display: "grid", gap: 6, fontSize: 13 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "9px 10px", fontSize: 14, background: "#fff", width: "100%" };
const primary: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14, width: "fit-content" };
const grid: React.CSSProperties = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,190px),1fr))", alignItems: "end" };
const err: React.CSSProperties = { margin: 0, color: "#b42318", fontSize: 13 };
const ok: React.CSSProperties = { margin: 0, color: "#166534", fontSize: 13 };

function Feedback({ state }: { state: CrmActionState }) {
  return <>{state.error ? <p role="alert" style={err}>{state.error}</p> : null}{state.success ? <p role="status" style={ok}>{state.success}</p> : null}</>;
}

function Submit({ children }: { children: React.ReactNode }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} style={primary}>{pending ? "..." : children}</button>;
}

function Select({ name, options, placeholder, required }: { name: string; options: Option[]; placeholder: string; required?: boolean }) {
  return (
    <select name={name} required={required} defaultValue="" style={input}>
      <option value="">{placeholder}</option>
      {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  );
}

export function EnsurePipelineForm() {
  const [state, action] = useFormState(ensureDefaultPipelineAction, initial);
  return <form action={action} style={{ display: "grid", gap: 8 }}><Feedback state={state} /><Submit>تجهيز المسار الافتراضي</Submit></form>;
}

export function ContactForm({ users, branches }: { users: Option[]; branches: Option[] }) {
  const [state, action] = useFormState(createContactAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>الاسم<input name="name" required style={input} /></label>
        <label style={label}>الهاتف<input name="phone" style={input} dir="ltr" /></label>
        <label style={label}>البريد<input name="email" style={input} dir="ltr" /></label>
        <label style={label}>الشركة<input name="company_name" style={input} /></label>
        <label style={label}>النوع<select name="type" style={input}><option value="lead">عميل محتمل</option><option value="customer">عميل</option></select></label>
        <label style={label}>الحالة<select name="status" style={input}><option value="new">جديد</option><option value="contacted">تم التواصل</option><option value="qualified">مؤهل</option><option value="customer">عميل</option><option value="lost">مفقود</option></select></label>
        <label style={label}>المصدر<input name="source" style={input} /></label>
        <label style={label}>المسؤول<Select name="owner_user_id" options={users} placeholder="بدون" /></label>
        <label style={label}>الفرع<Select name="branch_id" options={branches} placeholder="بدون" /></label>
        <label style={{ ...label, gridColumn: "1 / -1" }}>ملاحظات<input name="notes" style={input} /></label>
      </div>
      <Feedback state={state} /><Submit>حفظ جهة الاتصال</Submit>
    </form>
  );
}

export function LeadForm({ contacts, pipelines, stages, users }: { contacts: Option[]; pipelines: Option[]; stages: Option[]; users: Option[] }) {
  const [state, action] = useFormState(createLeadAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>جهة الاتصال<Select name="contact_id" options={contacts} placeholder="اختر..." required /></label>
        <label style={label}>المسار<Select name="pipeline_id" options={pipelines} placeholder="اختر..." required /></label>
        <label style={label}>المرحلة<Select name="stage_id" options={stages} placeholder="اختر..." required /></label>
        <label style={label}>العنوان<input name="title" required style={input} /></label>
        <label style={label}>القيمة المتوقعة<input name="expected_value" type="number" min="0" step="0.01" style={input} dir="ltr" /></label>
        <label style={label}>العملة<input name="currency_code" defaultValue="USD" style={input} dir="ltr" /></label>
        <label style={label}>المسؤول<Select name="owner_user_id" options={users} placeholder="بدون" /></label>
        <label style={label}>متابعة حتى<input name="next_follow_up_at" type="datetime-local" style={input} dir="ltr" /></label>
      </div>
      <Feedback state={state} /><Submit>إنشاء عميل محتمل</Submit>
    </form>
  );
}

export function LeadStageForm({ leadId, stages, status }: { leadId: string; stages: Option[]; status: string }) {
  const [state, action] = useFormState(moveLeadStageAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,160px),1fr))", alignItems: "end" }}>
      <input type="hidden" name="lead_id" value={leadId} />
      <label style={label}>المرحلة<Select name="stage_id" options={stages} placeholder="اختر..." required /></label>
      <label style={label}>الحالة<select name="status" defaultValue={status} style={input}><option value="open">مفتوح</option><option value="won">تم الفوز</option><option value="lost">خسارة</option></select></label>
      <label style={label}>ملاحظة<input name="note" style={input} /></label>
      <label style={label}>سبب الخسارة<input name="lost_reason" style={input} /></label>
      <label style={label}>متابعة حتى<input name="next_follow_up_at" type="datetime-local" style={input} dir="ltr" /></label>
      <Submit>نقل</Submit>
      <div style={{ gridColumn: "1 / -1" }}><Feedback state={state} /></div>
    </form>
  );
}

export function TaskForm({ contacts, leads, projects, users }: { contacts: Option[]; leads: Option[]; projects: Option[]; users: Option[] }) {
  const [state, action] = useFormState(createTaskAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>العنوان<input name="title" required style={input} /></label>
        <label style={label}>المسند<Select name="assignee_user_id" options={users} placeholder="بدون" /></label>
        <label style={label}>الموعد<input name="due_at" type="datetime-local" style={input} dir="ltr" /></label>
        <label style={label}>الأولوية<select name="priority" style={input}><option value="low">منخفضة</option><option value="medium">متوسطة</option><option value="high">عالية</option></select></label>
        <label style={label}>جهة الاتصال<Select name="contact_id" options={contacts} placeholder="بدون" /></label>
        <label style={label}>العميل المحتمل<Select name="lead_id" options={leads} placeholder="بدون" /></label>
        <label style={label}>المشروع<Select name="project_id" options={projects} placeholder="بدون" /></label>
        <label style={{ ...label, gridColumn: "1 / -1" }}>الوصف<input name="description" style={input} /></label>
      </div>
      <Feedback state={state} /><Submit>حفظ المهمة</Submit>
    </form>
  );
}

export function CompleteTaskForm({ taskId }: { taskId: string }) {
  const [state, action] = useFormState(completeTaskAction, initial);
  return (
    <form action={action}><input type="hidden" name="task_id" value={taskId} /><Feedback state={state} /><Submit>إكمال</Submit></form>
  );
}

export function ActivityForm({ contacts, leads, projects, users, defaultType = "call", fixedType }: { contacts: Option[]; leads: Option[]; projects: Option[]; users: Option[]; defaultType?: string; fixedType?: string }) {
  const [state, action] = useFormState(createActivityAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        {fixedType ? <input type="hidden" name="type" value={fixedType} /> : <label style={label}>النوع<select name="type" defaultValue={defaultType} style={input}><option value="call">اتصال</option><option value="whatsapp">واتساب</option><option value="email">بريد</option><option value="sms">رسالة</option><option value="meeting">اجتماع</option><option value="note">ملاحظة</option></select></label>}
        <label style={label}>العنوان<input name="subject" required style={input} /></label>
        <label style={label}>الموعد<input name="due_at" type="datetime-local" style={input} dir="ltr" /></label>
        <label style={label}>المسؤول<Select name="owner_user_id" options={users} placeholder="بدون" /></label>
        <label style={label}>جهة الاتصال<Select name="contact_id" options={contacts} placeholder="بدون" /></label>
        <label style={label}>العميل المحتمل<Select name="lead_id" options={leads} placeholder="بدون" /></label>
        <label style={label}>المشروع<Select name="project_id" options={projects} placeholder="بدون" /></label>
        <label style={{ ...label, gridColumn: "1 / -1" }}>التفاصيل<input name="body" style={input} /></label>
      </div>
      <Feedback state={state} /><Submit>تسجيل</Submit>
    </form>
  );
}

export function QuoteForm({ contacts, leads, variants }: { contacts: Option[]; leads: Option[]; variants: Option[] }) {
  const [state, action] = useFormState(createQuoteAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>رقم العرض<input name="quote_no" placeholder="يُولّد تلقائيًا" style={input} dir="ltr" /></label>
        <label style={label}>جهة الاتصال<Select name="contact_id" options={contacts} placeholder="بدون" /></label>
        <label style={label}>العميل المحتمل<Select name="lead_id" options={leads} placeholder="بدون" /></label>
        <label style={label}>العملة<input name="currency_code" defaultValue="USD" style={input} dir="ltr" /></label>
        <label style={label}>سعر الصرف<input name="exchange_rate" type="number" min="0" step="0.00000001" defaultValue="1" style={input} dir="ltr" /></label>
        <label style={label}>صالح حتى<input name="valid_until" type="date" style={input} dir="ltr" /></label>
      </div>
      <div style={grid}>
        {[1, 2, 3, 4].map((i) => (
          <div key={i} style={{ border: "1px solid #eee", borderRadius: 8, padding: 10, display: "grid", gap: 8 }}>
            <b style={{ fontSize: 13 }}>البند {i}</b>
            <Select name={`line${i}_variant_id`} options={variants} placeholder="صنف اختياري" />
            <input name={`line${i}_name`} placeholder="اسم البند" style={input} />
            <div style={grid}>
              <input name={`line${i}_qty`} type="number" min="0" step="0.01" placeholder="الكمية" style={input} dir="ltr" />
              <input name={`line${i}_unit_price`} type="number" min="0" step="0.01" placeholder="السعر" style={input} dir="ltr" />
              <input name={`line${i}_discount`} type="number" min="0" step="0.01" placeholder="خصم" style={input} dir="ltr" />
              <input name={`line${i}_tax_amount`} type="number" min="0" step="0.01" placeholder="ضريبة" style={input} dir="ltr" />
            </div>
          </div>
        ))}
      </div>
      <label style={label}>ملاحظات<input name="notes" style={input} /></label>
      <Feedback state={state} /><Submit>حفظ العرض</Submit>
    </form>
  );
}

export function QuoteActions({ quoteId, branches, warehouses }: { quoteId: string; branches: Option[]; warehouses: Option[] }) {
  const [acceptState, acceptAction] = useFormState(acceptQuoteAction, initial);
  const [convertState, convertAction] = useFormState(convertQuoteToInvoiceAction, initial);
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
      <form action={acceptAction}><input type="hidden" name="quote_id" value={quoteId} /><Submit>قبول</Submit></form>
      <form action={convertAction} style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <input type="hidden" name="quote_id" value={quoteId} />
        <select name="branch_id" required defaultValue="" style={{ ...input, width: 130 }}><option value="">الفرع</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select>
        <select name="warehouse_id" required defaultValue="" style={{ ...input, width: 130 }}><option value="">المستودع</option>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}</select>
        <ConfirmSubmitButton message="سيتم إنشاء مسودة فاتورة مرتبطة بالعرض. هل تريد المتابعة؟" style={primary}>تحويل لفاتورة</ConfirmSubmitButton>
      </form>
      {acceptState.error || convertState.error ? <p role="alert" style={err}>{acceptState.error ?? convertState.error}</p> : null}
      {acceptState.success || convertState.success ? <p role="status" style={ok}>{acceptState.success ?? convertState.success}</p> : null}
    </div>
  );
}

export function ProjectForm({ contacts, users, branches }: { contacts: Option[]; users: Option[]; branches: Option[] }) {
  const [state, action] = useFormState(createProjectAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>الاسم<input name="name" required style={input} /></label>
        <label style={label}>الرمز<input name="code" required style={input} dir="ltr" /></label>
        <label style={label}>العميل<Select name="customer_id" options={contacts} placeholder="بدون" /></label>
        <label style={label}>الحالة<select name="status" style={input}><option value="planned">مخطط</option><option value="active">نشط</option><option value="on_hold">معلق</option><option value="completed">مكتمل</option><option value="cancelled">ملغي</option></select></label>
        <label style={label}>المدير<Select name="manager_user_id" options={users} placeholder="بدون" /></label>
        <label style={label}>الفرع<Select name="branch_id" options={branches} placeholder="بدون" /></label>
        <label style={label}>البداية<input name="start_date" type="date" style={input} dir="ltr" /></label>
        <label style={label}>الاستحقاق<input name="due_date" type="date" style={input} dir="ltr" /></label>
        <label style={label}>الميزانية<input name="budget" type="number" min="0" step="0.01" style={input} dir="ltr" /></label>
      </div>
      <label style={label}>ملاحظات<input name="notes" style={input} /></label>
      <Feedback state={state} /><Submit>إنشاء المشروع</Submit>
    </form>
  );
}

export function ProjectMemberForm({ projectId, users }: { projectId: string; users: Option[] }) {
  const [state, action] = useFormState(addProjectMemberAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,150px),1fr))", alignItems: "end" }}>
      <input type="hidden" name="project_id" value={projectId} />
      <label style={label}>المستخدم<Select name="user_id" options={users} placeholder="اختر..." required /></label>
      <label style={label}>الدور<input name="role" style={input} /></label>
      <Submit>إضافة</Submit>
      <div style={{ gridColumn: "1 / -1" }}><Feedback state={state} /></div>
    </form>
  );
}

export function ProjectNoteForm({ projectId }: { projectId: string }) {
  const [state, action] = useFormState(addProjectNoteAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 8 }}>
      <input type="hidden" name="project_id" value={projectId} />
      <label style={label}>ملاحظة جديدة<input name="note" required style={input} /></label>
      <Feedback state={state} /><Submit>إضافة ملاحظة</Submit>
    </form>
  );
}

export function AttachmentForm({ contacts, leads, quotes, projects }: { contacts: Option[]; leads: Option[]; quotes: Option[]; projects: Option[] }) {
  const [state, action] = useFormState(createAttachmentAction, initial);
  const [entityType, setEntityType] = useState("contact");
  const entityOptions = entityType === "lead" ? leads : entityType === "quote" ? quotes : entityType === "project" ? projects : contacts;
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>الكيان<select name="entity_type" value={entityType} onChange={(e) => setEntityType(e.target.value)} style={input}><option value="contact">جهة اتصال</option><option value="lead">عميل محتمل</option><option value="quote">عرض سعر</option><option value="project">مشروع</option></select></label>
        <label style={label}>السجل<Select key={entityType} name="entity_id" options={entityOptions} placeholder="اختر..." required /></label>
        <label style={label}>اسم الملف<input name="file_name" style={input} /></label>
        <label style={{ ...label, gridColumn: "1 / -1" }}>رابط الملف<input name="file_url" required style={input} dir="ltr" placeholder="https://..." /></label>
      </div>
      <Feedback state={state} /><Submit>حفظ المرفق</Submit>
    </form>
  );
}
