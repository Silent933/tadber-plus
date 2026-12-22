"use client";

import { useFormState, useFormStatus } from "react-dom";
import { ConfirmSubmitButton } from "@/components/ui-client";
import {
  captureWebhookAction, createProviderAction, createSubscriptionAction, createTemplateAction,
  enqueueEventAction, enqueueTestAction, ensureDefaultsAction, processPendingAction,
  pullEventsAction, retryJobAction, scanLowStockAction, toggleProviderAction,
  toggleSubscriptionAction, toggleTemplateAction,
  type NotificationsActionState,
} from "./actions";
import type { Option } from "./data";

const initial: NotificationsActionState = {};
const label: React.CSSProperties = { display: "grid", gap: 6, fontSize: 13 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "9px 10px", fontSize: 14, background: "#fff", width: "100%" };
const primary: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14, width: "fit-content" };
const mini: React.CSSProperties = { border: "1px solid #bbb", borderRadius: 8, padding: "6px 10px", background: "#fff", cursor: "pointer", fontSize: 12 };
const grid: React.CSSProperties = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,190px),1fr))", alignItems: "end" };
const err: React.CSSProperties = { margin: 0, color: "#b42318", fontSize: 13 };
const ok: React.CSSProperties = { margin: 0, color: "#166534", fontSize: 13 };

function Feedback({ state }: { state: NotificationsActionState }) {
  return <>{state.error ? <p role="alert" style={err}>{state.error}</p> : null}{state.success ? <p role="status" style={ok}>{state.success}</p> : null}</>;
}

function Submit({ children }: { children: React.ReactNode }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} style={primary}>{pending ? "..." : children}</button>;
}

function Select({ name, options, placeholder, required, defaultValue }: { name: string; options: Option[]; placeholder: string; required?: boolean; defaultValue?: string }) {
  return (
    <select name={name} required={required} defaultValue={defaultValue ?? ""} style={input}>
      <option value="">{placeholder}</option>
      {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  );
}

function ChannelSelect({ name = "channel", defaultValue = "in_app" }: { name?: string; defaultValue?: string }) {
  return (
    <select name={name} defaultValue={defaultValue} style={input}>
      <option value="in_app">داخل التطبيق</option>
      <option value="whatsapp">واتساب</option>
      <option value="email">بريد إلكتروني</option>
      <option value="sms">رسالة نصية</option>
    </select>
  );
}

export function EnsureDefaultsForm() {
  const [state, action] = useFormState(ensureDefaultsAction, initial);
  return <form action={action} style={{ display: "grid", gap: 8 }}><Feedback state={state} /><Submit>تجهيز الإعدادات الافتراضية</Submit></form>;
}

export function TemplateForm() {
  const [state, action] = useFormState(createTemplateAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>الاسم<input name="name" required style={input} /></label>
        <label style={label}>القناة<ChannelSelect /></label>
        <label style={label}>الموضوع (اختياري)<input name="subject" style={input} /></label>
        <label style={label}>المتغيرات (مفصولة بفاصلة)<input name="variables" placeholder="product,warehouse,qty,min_qty" style={input} dir="ltr" /></label>
      </div>
      <label style={label}>نص القالب (استخدم {'{{variable}}'})<textarea name="body" required rows={3} style={input} /></label>
      <Feedback state={state} /><Submit>إضافة قالب</Submit>
    </form>
  );
}

export function ToggleTemplateForm({ id, isActive }: { id: string; isActive: boolean }) {
  const [state, action] = useFormState(toggleTemplateAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 4 }}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="is_active" value={isActive ? "false" : "true"} />
      <button type="submit" style={mini}>{isActive ? "تعطيل" : "تفعيل"}</button>
      <Feedback state={state} />
    </form>
  );
}

export function ProviderForm() {
  const [state, action] = useFormState(createProviderAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>الاسم<input name="name" required style={input} /></label>
        <label style={label}>القناة<ChannelSelect /></label>
        <label style={label}>نوع المزود
          <select name="provider_type" defaultValue="stub" style={input}>
            <option value="stub">تجريبي (بدون إرسال خارجي)</option>
            <option value="in_app">داخل التطبيق</option>
            <option value="meta_whatsapp">واتساب (Meta Cloud API)</option>
            <option value="resend_email">بريد (Resend API)</option>
            <option value="twilio_sms">رسائل (Twilio)</option>
            <option value="http_webhook">Webhook HTTP</option>
          </select>
        </label>
      </div>
      <label style={label}>إعدادات غير سرية (JSON، مثل sender_label)<input name="config_json" placeholder='{"sender_label":"تَدبير"}' style={input} dir="ltr" /></label>
      <p style={{ margin: 0, color: "#666", fontSize: 12 }}>تُقرأ المفاتيح والرموز فقط من متغيرات البيئة على الخادم؛ يُمنع حفظ أي سر هنا.</p>
      <Feedback state={state} /><Submit>إضافة مزود</Submit>
    </form>
  );
}

export function ToggleProviderForm({ id, isActive }: { id: string; isActive: boolean }) {
  const [state, action] = useFormState(toggleProviderAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 4 }}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="is_active" value={isActive ? "false" : "true"} />
      <button type="submit" style={mini}>{isActive ? "تعطيل" : "تفعيل"}</button>
      <Feedback state={state} />
    </form>
  );
}

export function SubscriptionForm({ templates, providers }: { templates: Option[]; providers: Option[] }) {
  const [state, action] = useFormState(createSubscriptionAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>نوع الحدث<input name="event_type" required placeholder="inventory.stock.low" style={input} dir="ltr" /></label>
        <label style={label}>القناة<ChannelSelect /></label>
        <label style={label}>القالب<Select name="template_id" options={templates} placeholder="بدون" /></label>
        <label style={label}>المزود<Select name="provider_id" options={providers} placeholder="افتراضي" /></label>
      </div>
      <label style={label}>شروط إضافية (JSON اختياري)<input name="conditions_json" placeholder='{"branch_id":"..."}' style={input} dir="ltr" /></label>
      <Feedback state={state} /><Submit>إضافة اشتراك</Submit>
    </form>
  );
}

export function ToggleSubscriptionForm({ id, isActive }: { id: string; isActive: boolean }) {
  const [state, action] = useFormState(toggleSubscriptionAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 4 }}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="is_active" value={isActive ? "false" : "true"} />
      <button type="submit" style={mini}>{isActive ? "تعطيل" : "تفعيل"}</button>
      <Feedback state={state} />
    </form>
  );
}

export function TestNotificationForm({ templates, providers }: { templates: Option[]; providers: Option[] }) {
  const [state, action] = useFormState(enqueueTestAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>القناة<ChannelSelect /></label>
        <label style={label}>المستلم (اختياري للقنوات الخارجية)<input name="recipient" style={input} dir="ltr" /></label>
        <label style={label}>القالب<Select name="template_id" options={templates} placeholder="بدون" /></label>
        <label style={label}>المزود<Select name="provider_id" options={providers} placeholder="افتراضي" /></label>
      </div>
      <label style={label}>النص<input name="message" placeholder="تجربة إشعار من تَدبير" style={input} /></label>
      <Feedback state={state} /><Submit>إضافة إشعار تجريبي</Submit>
    </form>
  );
}

export function ProcessPendingForm() {
  const [state, action] = useFormState(processPendingAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 8, width: "fit-content" }}>
      <label style={label}>الحد الأقصى للمهام<input name="limit" type="number" min="1" max="100" defaultValue="20" style={input} dir="ltr" /></label>
      <Feedback state={state} />
      <ConfirmSubmitButton message="سيتم تنفيذ الإرسال الفعلي حسب المزود المهيّأ. هل تريد المتابعة؟" style={primary}>معالجة طابور الإرسال</ConfirmSubmitButton>
    </form>
  );
}

export function RetryJobForm({ jobId }: { jobId: string }) {
  const [state, action] = useFormState(retryJobAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 4 }}>
      <input type="hidden" name="job_id" value={jobId} />
      <button type="submit" style={mini}>إعادة المحاولة</button>
      <Feedback state={state} />
    </form>
  );
}

export function EnqueueEventForm() {
  const [state, action] = useFormState(enqueueEventAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>معرّف الحدث (UUID)<input name="event_id" required style={input} dir="ltr" /></label>
        <label style={label}>نوع الحدث<input name="event_type" required placeholder="inventory.stock.low" style={input} dir="ltr" /></label>
      </div>
      <label style={label}>بيانات الحدث (JSON)<textarea name="payload_json" required rows={3} placeholder='{"product":"صبغة","warehouse":"المستودع الرئيسي","qty":"2","min_qty":"5"}' style={input} dir="ltr" /></label>
      <Feedback state={state} /><Submit>إنشاء إشعارات من الحدث</Submit>
    </form>
  );
}

export function PullEventsForm() {
  const [state, action] = useFormState(pullEventsAction, initial);
  return <form action={action} style={{ display: "grid", gap: 8, width: "fit-content" }}><Feedback state={state} /><Submit>سحب أحداث الوحدات</Submit></form>;
}

export function ScanLowStockForm() {
  const [state, action] = useFormState(scanLowStockAction, initial);
  return <form action={action} style={{ display: "grid", gap: 8, width: "fit-content" }}><Feedback state={state} /><Submit>فحص نقص المخزون وإرسال التنبيهات</Submit></form>;
}

export function CaptureWebhookForm({ providers }: { providers: Option[] }) {
  const [state, action] = useFormState(captureWebhookAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>معرّف رسالة المزود<input name="provider_message_id" required style={input} dir="ltr" /></label>
        <label style={label}>المزود<Select name="provider_id" options={providers} placeholder="اختياري" /></label>
        <label style={label}>القناة<ChannelSelect defaultValue="whatsapp" /></label>
        <label style={label}>الحالة
          <select name="status" defaultValue="delivered" style={input}>
            <option value="delivered">تم التسليم</option>
            <option value="failed">فشل</option>
          </select>
        </label>
      </div>
      <label style={label}>معرّف الحدث / المهمة (UUID اختياري)<input name="event_id" style={input} dir="ltr" /></label>
      <label style={label}>حمولة Webhook (JSON)<textarea name="payload_json" rows={2} placeholder='{"status":"delivered"}' style={input} dir="ltr" /></label>
      <Feedback state={state} /><Submit>تسجيل Webhook تجريبي</Submit>
    </form>
  );
}
