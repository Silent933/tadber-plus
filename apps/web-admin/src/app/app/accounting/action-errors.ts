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
  ["account not found/active", "الحساب غير موجود أو غير نشط."],
];

export function friendlyAccountingError(message: string): string {
  const lower = message.toLowerCase();
  for (const [needle, label] of messages) {
    if (lower.includes(needle)) return label;
  }
  return message;
}
