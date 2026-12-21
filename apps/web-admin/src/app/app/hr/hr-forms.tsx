"use client";

import { useFormState, useFormStatus } from "react-dom";
import { ConfirmSubmitButton } from "@/components/ui-client";
import {
  addDocumentAction, approveLeaveAction, approvePayrollAction, assignScheduleAction, checkInAction, checkOutAction,
  createAdvanceAction, createContractAction, createEmployeeAction, createLeaveRequestAction, createShiftAction,
  ensureDefaultLeaveTypesAction, generatePayrollAction, postPayrollAction, rejectLeaveAction, settleAdvanceAction,
  type HrActionState,
} from "./actions";

type Option = { id: string; label: string };
const initial: HrActionState = {};
const label: React.CSSProperties = { display: "grid", gap: 6, fontSize: 13 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "9px 10px", fontSize: 14, background: "#fff", width: "100%" };
const primary: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14, width: "fit-content" };
const grid: React.CSSProperties = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,190px),1fr))", alignItems: "end" };
const err: React.CSSProperties = { margin: 0, color: "#b42318", fontSize: 13 };
const ok: React.CSSProperties = { margin: 0, color: "#166534", fontSize: 13 };

function Feedback({ state }: { state: HrActionState }) {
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

export function EnsureLeaveTypesForm() {
  const [state, action] = useFormState(ensureDefaultLeaveTypesAction, initial);
  return <form action={action} style={{ display: "grid", gap: 8 }}><Feedback state={state} /><Submit>تجهيز أنواع الإجازات</Submit></form>;
}

export function EmployeeForm({ users, branches }: { users: Option[]; branches: Option[] }) {
  const [state, action] = useFormState(createEmployeeAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>الرمز<input name="employee_code" required style={input} dir="ltr" /></label>
        <label style={label}>الاسم<input name="full_name" required style={input} /></label>
        <label style={label}>المستخدم<Select name="user_id" options={users} placeholder="بدون" /></label>
        <label style={label}>الفرع<Select name="branch_id" options={branches} placeholder="بدون" /></label>
        <label style={label}>الهاتف<input name="phone" style={input} dir="ltr" /></label>
        <label style={label}>البريد<input name="email" style={input} dir="ltr" /></label>
        <label style={label}>المسمى<input name="job_title" style={input} /></label>
        <label style={label}>تاريخ التوظيف<input name="hire_date" type="date" style={input} dir="ltr" /></label>
        <label style={label}>الراتب الأساسي<input name="base_salary" type="number" min="0" step="0.01" defaultValue="0" style={input} dir="ltr" /></label>
        <label style={label}>العملة<input name="currency_code" defaultValue="USD" style={input} dir="ltr" /></label>
      </div>
      <Feedback state={state} /><Submit>إضافة الموظف</Submit>
    </form>
  );
}

export function ContractForm({ employees }: { employees: Option[] }) {
  const [state, action] = useFormState(createContractAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>الموظف<Select name="employee_id" options={employees} placeholder="اختر..." required /></label>
        <label style={label}>النوع<select name="contract_type" style={input}><option value="permanent">دائم</option><option value="temporary">مؤقت</option><option value="probation">تحت التجربة</option><option value="contractor">متعاقد</option></select></label>
        <label style={label}>البداية<input name="start_date" type="date" style={input} dir="ltr" /></label>
        <label style={label}>النهاية<input name="end_date" type="date" style={input} dir="ltr" /></label>
        <label style={label}>الراتب<input name="salary_amount" type="number" min="0" step="0.01" defaultValue="0" style={input} dir="ltr" /></label>
      </div>
      <Feedback state={state} /><Submit>حفظ العقد</Submit>
    </form>
  );
}

export function ShiftForm({ branches }: { branches: Option[] }) {
  const [state, action] = useFormState(createShiftAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>الاسم<input name="name" required style={input} /></label>
        <label style={label}>الفرع<Select name="branch_id" options={branches} placeholder="كل الفروع" /></label>
        <label style={label}>البداية<input name="start_time" type="time" required style={input} dir="ltr" /></label>
        <label style={label}>النهاية<input name="end_time" type="time" required style={input} dir="ltr" /></label>
        <label style={label}>راحة (دقائق)<input name="break_minutes" type="number" min="0" defaultValue="0" style={input} dir="ltr" /></label>
        <label style={label}>سماح تأخير (دقائق)<input name="grace_minutes" type="number" min="0" defaultValue="0" style={input} dir="ltr" /></label>
        <label style={label}>أيام العمل (1-7)<input name="working_days" defaultValue="1,2,3,4,5" style={input} dir="ltr" /></label>
      </div>
      <Feedback state={state} /><Submit>إنشاء الوردية</Submit>
    </form>
  );
}

export function ScheduleForm({ employees, shifts }: { employees: Option[]; shifts: Option[] }) {
  const [state, action] = useFormState(assignScheduleAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>الموظف<Select name="employee_id" options={employees} placeholder="اختر..." required /></label>
        <label style={label}>الوردية<Select name="shift_id" options={shifts} placeholder="اختر..." required /></label>
        <label style={label}>من<input name="effective_from" type="date" style={input} dir="ltr" /></label>
        <label style={label}>إلى<input name="effective_to" type="date" style={input} dir="ltr" /></label>
      </div>
      <Feedback state={state} /><Submit>تعيين الوردية</Submit>
    </form>
  );
}

export function CheckInForm({ employees, branches }: { employees: Option[]; branches: Option[] }) {
  const [state, action] = useFormState(checkInAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>الموظف<Select name="employee_id" options={employees} placeholder="اختر..." required /></label>
        <label style={label}>الفرع<Select name="branch_id" options={branches} placeholder="بدون" /></label>
        <label style={label}>التاريخ<input name="work_date" type="date" style={input} dir="ltr" /></label>
        <label style={label}>الطريقة<select name="method" style={input}><option value="manual">يدوي</option><option value="qr">QR</option><option value="pin">PIN</option><option value="device">جهاز</option></select></label>
        <label style={label}>الجهاز<input name="device_id" style={input} dir="ltr" /></label>
        <label style={label}>رمز المصدر<input name="source_ref" style={input} dir="ltr" /></label>
        <label style={label}>ملاحظة<input name="note" style={input} /></label>
      </div>
      <Feedback state={state} /><Submit>تسجيل الحضور</Submit>
    </form>
  );
}

export function CheckOutForm({ employees }: { employees: Option[] }) {
  const [state, action] = useFormState(checkOutAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>الموظف<Select name="employee_id" options={employees} placeholder="اختر..." required /></label>
        <label style={label}>التاريخ<input name="work_date" type="date" style={input} dir="ltr" /></label>
        <label style={label}>ملاحظة<input name="note" style={input} /></label>
      </div>
      <Feedback state={state} /><Submit>تسجيل الانصراف</Submit>
    </form>
  );
}

export function LeaveRequestForm({ employees, leaveTypes }: { employees: Option[]; leaveTypes: Option[] }) {
  const [state, action] = useFormState(createLeaveRequestAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>الموظف<Select name="employee_id" options={employees} placeholder="اختر..." required /></label>
        <label style={label}>النوع<Select name="leave_type_id" options={leaveTypes} placeholder="اختر..." required /></label>
        <label style={label}>من<input name="start_date" type="date" required style={input} dir="ltr" /></label>
        <label style={label}>إلى<input name="end_date" type="date" required style={input} dir="ltr" /></label>
        <label style={label}>السبب<input name="reason" style={input} /></label>
      </div>
      <Feedback state={state} /><Submit>إنشاء الطلب</Submit>
    </form>
  );
}

export function LeaveDecisionForm({ requestId }: { requestId: string }) {
  const [approveState, approveAction] = useFormState(approveLeaveAction, initial);
  const [rejectState, rejectAction] = useFormState(rejectLeaveAction, initial);
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <form action={approveAction}>
        <input type="hidden" name="request_id" value={requestId} />
        <ConfirmSubmitButton message="سيُعتمد طلب الإجازة ويُحدَّث سجل الحضور. هل تريد المتابعة؟" style={primary}>اعتماد</ConfirmSubmitButton>
      </form>
      <form action={rejectAction} style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <input type="hidden" name="request_id" value={requestId} />
        <input name="reason" required placeholder="سبب الرفض" style={{ ...input, width: 160 }} />
        <Submit>رفض</Submit>
      </form>
      {approveState.error || rejectState.error ? <p role="alert" style={err}>{approveState.error ?? rejectState.error}</p> : null}
      {approveState.success || rejectState.success ? <p role="status" style={ok}>{approveState.success ?? rejectState.success}</p> : null}
    </div>
  );
}

export function AdvanceForm({ employees }: { employees: Option[] }) {
  const [state, action] = useFormState(createAdvanceAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>الموظف<Select name="employee_id" options={employees} placeholder="اختر..." required /></label>
        <label style={label}>المبلغ<input name="amount" type="number" min="0.01" step="0.01" required style={input} dir="ltr" /></label>
        <label style={label}>العملة<input name="currency_code" defaultValue="USD" style={input} dir="ltr" /></label>
        <label style={label}>التاريخ<input name="advance_date" type="date" style={input} dir="ltr" /></label>
        <label style={label}>ملاحظة<input name="note" style={input} /></label>
      </div>
      <Feedback state={state} /><Submit>تسجيل السلفة</Submit>
    </form>
  );
}

export function SettleAdvanceForm({ advanceId }: { advanceId: string }) {
  const [state, action] = useFormState(settleAdvanceAction, initial);
  return (
    <form action={action}>
      <input type="hidden" name="advance_id" value={advanceId} />
      <Feedback state={state} /><Submit>تسديد</Submit>
    </form>
  );
}

export function DocumentForm({ employees }: { employees: Option[] }) {
  const [state, action] = useFormState(addDocumentAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>الموظف<Select name="employee_id" options={employees} placeholder="اختر..." required /></label>
        <label style={label}>النوع<input name="doc_type" required placeholder="عقد/هوية/شهادة" style={input} /></label>
        <label style={label}>اسم الملف<input name="file_name" style={input} /></label>
        <label style={label}>انتهاء الصلاحية<input name="expires_at" type="date" style={input} dir="ltr" /></label>
        <label style={{ ...label, gridColumn: "1 / -1" }}>رابط الملف<input name="file_url" required style={input} dir="ltr" placeholder="https://..." /></label>
      </div>
      <Feedback state={state} /><Submit>حفظ المستند</Submit>
    </form>
  );
}

export function PayrollGenerateForm({ branches }: { branches: Option[] }) {
  const [state, action] = useFormState(generatePayrollAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>شهر المسير (اليوم الأول من الشهر)<input name="period_month" type="date" required style={input} dir="ltr" title="مثال: 2026-12-01" /></label>
        <label style={label}>الفرع<Select name="branch_id" options={branches} placeholder="كل الفروع" /></label>
        <label style={label}>العملة<input name="currency_code" defaultValue="USD" style={input} dir="ltr" /></label>
        <label style={label}>ملاحظات<input name="notes" style={input} /></label>
      </div>
      <Feedback state={state} /><Submit>إنشاء المسير</Submit>
    </form>
  );
}

export function PayrollDecisionForm({ runId }: { runId: string }) {
  const [approveState, approveAction] = useFormState(approvePayrollAction, initial);
  const [postState, postAction] = useFormState(postPayrollAction, initial);
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
      <form action={approveAction}><input type="hidden" name="run_id" value={runId} /><Submit>اعتماد</Submit></form>
      <form action={postAction}>
        <input type="hidden" name="run_id" value={runId} />
        <ConfirmSubmitButton message="سيُرحَّل المسير ويُسجَّل حدث hr.payroll.posted بدون قيد محاسبي. هل تريد المتابعة؟" style={primary}>ترحيل</ConfirmSubmitButton>
      </form>
      {approveState.error || postState.error ? <p role="alert" style={err}>{approveState.error ?? postState.error}</p> : null}
      {approveState.success || postState.success ? <p role="status" style={ok}>{approveState.success ?? postState.success}</p> : null}
    </div>
  );
}
