const FRIENDLY: Array<[string, string]> = [
  ["not authorized for crm", "غير مصرح بتعديل بيانات إدارة العملاء."],
  ["lead not found in tenant", "العميل المحتمل غير موجود."],
  ["stage not found in tenant", "المرحلة غير موجودة."],
  ["stage does not belong to lead pipeline", "المرحلة لا تنتمي إلى مسار هذا العميل."],
  ["task not found in tenant", "المهمة غير موجودة."],
  ["quote not found in tenant", "عرض السعر غير موجود."],
  ["quote already converted to invoice", "تم تحويل عرض السعر إلى فاتورة سابقًا."],
  ["branch not found in tenant", "الفرع غير موجود."],
  ["warehouse not found in tenant", "المستودع غير موجود."],
  ["every quote line must have a linked variant", "كل بنود العرض تحتاج صنفًا مرتبطًا قبل التحويل."],
  ["branch_id and warehouse_id are required", "اختر الفرع والمستودع قبل التحويل."],
  ["invalid lead status", "حالة العميل المحتمل غير صحيحة."],
  ["duplicate key value violates unique constraint", "القيمة مكررة؛ غيّر الاسم أو الرقم وحاول مرة أخرى."],
  ["foreign key constraint", "المرجع المختار غير صالح."],
  ["permission denied", "غير مصرح بهذا الإجراء."],
];

export function friendlyCrmError(message: string): string {
  const lower = message.toLowerCase();
  return FRIENDLY.find(([needle]) => lower.includes(needle))?.[1] ?? message;
}
