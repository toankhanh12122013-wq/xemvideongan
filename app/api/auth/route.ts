import { db, ensureSchema, hashPin, checkAdminPassword, setSession, clearSession, err } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");
    if (action === "logout") { await clearSession(); return Response.json({ ok: true }); }
    if (action === "adminLogin") {
      if (!process.env.ADMIN_PASSWORD) return err("Chưa đặt biến môi trường ADMIN_PASSWORD trên Vercel.", 500);
      if (!checkAdminPassword(String(body.password || ""))) return err("Mật khẩu giáo viên chưa đúng.", 401);
      await ensureSchema();
      await setSession({ role: "admin", name: "Giáo viên" });
      return Response.json({ ok: true });
    }
    if (action === "studentPin" || action === "pickStudent") {
      await ensureSchema();
      const sql = db();
      const pin = String(body.pin || "").trim();
      if (!pin) return err("Em nhập mã PIN của lớp trước nhé.");
      const classes = await sql`SELECT id, name FROM msv_classes WHERE pin_hash = ${hashPin(pin)} LIMIT 1`;
      if (!classes.length) return err("Mã PIN chưa đúng. Em hỏi lại thầy/cô nhé.", 401);
      const cls = classes[0] as { id: number; name: string };
      if (action === "studentPin") {
        const students = await sql`SELECT id, name, code FROM msv_students WHERE class_id = ${cls.id} AND active = true ORDER BY id`;
        return Response.json({ ok: true, className: cls.name, students });
      }
      const studentId = Number(body.studentId || 0);
      const rows = await sql`SELECT id, name FROM msv_students WHERE id = ${studentId} AND class_id = ${cls.id} AND active = true LIMIT 1`;
      if (!rows.length) return err("Không tìm thấy tên của em trong lớp này.", 401);
      const st = rows[0] as { id: number; name: string };
      await setSession({ role: "student", studentId: st.id, classId: cls.id, name: st.name, className: cls.name });
      return Response.json({ ok: true });
    }
    return err("Thao tác không hợp lệ.");
  } catch (e) {
    return err(e instanceof Error ? e.message : "Có lỗi xảy ra.", 500);
  }
}
