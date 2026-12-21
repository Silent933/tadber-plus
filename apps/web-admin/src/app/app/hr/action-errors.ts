const FRIENDLY: Array<[string, string]> = [
  ["not authorized for hr", "غير مصرح بتنفيذ إجراء الموارد البشرية هذا."],
  ["employee not found in tenant", "الموظف غير موجود."],
  ["employee is not active", "الموظف غير نشط."],
  ["attendance log not found in tenant", "سجل الحضور غير موجود."],
  ["no open attendance log for this date", "لا يوجد سجل حضور مفتوح لهذا اليوم."],
  ["invalid attendance method", "طريقة الحضور غير صحيحة."],
  ["employee_id is required", "اختر الموظف."],
  ["leave type not found in tenant", "نوع الإجازة غير موجود."],
  ["leave request not found in tenant", "طلب الإجازة غير موجود."],
  ["leave request is not pending", "طلب الإجازة ليس قيد الانتظار."],
  ["leave quota exceeded", "تجاوز طلب الإجازة الرصيد السنوي المتاح."],
  ["payroll run not found in tenant", "مسير الرواتب غير موجود."],
  ["payroll run cannot be approved", "لا يمكن اعتماد مسير الرواتب في حالته الحالية."],
  ["payroll run must be approved before posting", "يجب اعتماد مسير الرواتب قبل الترحيل."],
  ["period_month must be the first day of a month", "اختر أول يوم من الشهر."],
  ["no active employees for payroll period", "لا يوجد موظفون نشطون لهذه الفترة."],
  ["end date must not be before start date", "تاريخ النهاية يجب ألا يسبق تاريخ البداية."],
  ["duplicate key value violates unique constraint", "القيمة مكررة؛ غيّر الرقم أو الاسم وحاول مرة أخرى."],
  ["foreign key constraint", "المرجع المختار غير صالح."],
  ["permission denied", "غير مصرح بهذا الإجراء."],
];

export function friendlyHrError(message: string): string {
  const lower = message.toLowerCase();
  return FRIENDLY.find(([needle]) => lower.includes(needle))?.[1] ?? message;
}
