const FRIENDLY: Array<[string, string]> = [
  ["not authorized for notifications", "غير مصرح بتنفيذ إجراء التنبيهات هذا."],
  ["invalid channel", "القناة غير صحيحة."],
  ["event_id and event_type are required", "معرّف الحدث ونوعه مطلوبان."],
  ["job_id is required", "معرّف المهمة مطلوب."],
  ["job not found in tenant", "المهمة غير موجودة."],
  ["retryable job not found in tenant", "لا يمكن إعادة محاولة هذه المهمة (يجب أن تكون فاشلة أو ملغاة)."],
  ["tenant_id is required", "معرّف الشركة مطلوب."],
  ["duplicate key value violates unique constraint", "الاسم أو المفتاح مكرر؛ غيّره وحاول مرة أخرى."],
  ["foreign key constraint", "المرجع المختار غير صالح."],
  ["permission denied", "غير مصرح بهذا الإجراء."],
  ["invalid input syntax for type uuid", "معرّف غير صالح."],
];

export function friendlyNotificationsError(message: string): string {
  const lower = message.toLowerCase();
  return FRIENDLY.find(([needle]) => lower.includes(needle))?.[1] ?? message;
}
