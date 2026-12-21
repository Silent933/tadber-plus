const messages: Array<[string, string]> = [
  ["fiscal period is not open", "الفترة المالية مغلقة؛ لا يمكن الترحيل عليها."],
  ["fiscal period not found in tenant", "الفترة المالية غير موجودة."],
  ["entry date is outside selected fiscal period", "تاريخ القيد خارج الفترة المالية المحددة."],
  ["only draft journal can be posted", "يمكن ترحيل القيود المسودة فقط."],
  ["only posted journal can be reversed", "يمكن عكس القيود المرحّلة فقط."],
  ["journal is not balanced", "القيد غير متوازن؛ راجع المدين والدائن."],
  ["at least 2 journal lines are required", "يلزم سطران على الأقل."],
  ["not authorized", "غير مصرح بهذا الإجراء."],
  ["journal entry not found", "القيد غير موجود."],
  ["period not found", "الفترة المالية غير موجودة."],
  ["exchange_rate must be > 0", "سعر الصرف يجب أن يكون أكبر من صفر."],
  ["amount must be > 0", "المبلغ يجب أن يكون أكبر من صفر."],
  ["counterparty account not found/active", "الحساب المقابل غير موجود أو غير نشط."],
  ["debit account not found/active in tenant", "حساب المدين غير موجود أو غير نشط."],
  ["credit account not found/active in tenant", "حساب الدائن غير موجود أو غير نشط."],
  ["account not found in tenant", "الحساب غير موجود."],
  ["account_id is required", "اختر حسابًا لعرض دفتر الأستاذ."],
  ["account not found/active", "الحساب غير موجود أو غير نشط."],
  ["reason is required", "السبب مطلوب."],
  ["period is not closed or locked", "الفترة ليست مغلقة أو مقفلة."],
  ["period cannot be locked from current status", "لا يمكن قفل الفترة من حالتها الحالية."],
  ["date_from must be <= date_to", "تاريخ البداية يجب أن يكون قبل تاريخ النهاية."],
  ["event_id is required", "معرّف الحدث مطلوب."],
  ["event_type is required", "نوع الحدث مطلوب."],
  ["no active posting rule", "لا توجد قاعدة ترحيل مفعّلة لهذا الحدث."],
];

export function friendlyAccountingError(message: string): string {
  const lower = message.toLowerCase();
  for (const [needle, label] of messages) {
    if (lower.includes(needle)) return label;
  }
  return message;
}
