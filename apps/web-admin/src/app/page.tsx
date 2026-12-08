const checklist = [
  "P1-A: هيكل المشروع skeleton (تم)",
  "P1-B: عقود Core + RBAC middleware (لاحقًا)",
  "P1-C: مراجعة SQL/RLS draft (جاهز للمراجعة، غير منفذ)",
  "P1-D: Auth + Tenant bootstrap (بعد موافقة DB)",
  "P1-E: Settings/RBAC UI (لاحقًا)"
];

export default function HomePage() {
  return (
    <main style={{ maxWidth: 920, margin: "40px auto", padding: "0 20px" }}>
      <h1 style={{ marginBottom: 8 }}>تَدبير (tadber)</h1>
      <p style={{ marginTop: 0, color: "#555" }}>
        P1 Core Foundation — هيكل مبدئي (لا يوجد اتصال DB مفعل ولا ترحيلات منفذة).
      </p>
      <section style={{ background: "white", border: "1px solid #e5e5e0", borderRadius: 12, padding: 20 }}>
        <h2 style={{ marginTop: 0 }}>حالة البدء</h2>
        <ul>
          {checklist.map((item) => (
            <li key={item} style={{ marginBottom: 8 }}>{item}</li>
          ))}
        </ul>
        <p style={{ marginBottom: 0, color: "#7a2e00" }}>
          تحذير: ملفات SQL في <code>supabase/migrations</code> مسودات/مراجعة فقط ولا تُنفذ بدون موافقة صريحة.
        </p>
      </section>
    </main>
  );
}
