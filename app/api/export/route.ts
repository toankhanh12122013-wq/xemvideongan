import { db, ensureSchema, getSession, err } from "@/lib/server";

export const dynamic = "force-dynamic";

const esc = (v: unknown) => {
  const t = String(v ?? "");
  return /[";\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
};
const fmtDate = (v: unknown) => v ? new Date(v as string).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "";

export async function GET(req: Request) {
  try {
    const session = await getSession();
    if (!session || session.role !== "admin") return err("Chỉ giáo viên mới xuất được dữ liệu.", 401);
    await ensureSchema();
    const sql = db();
    const url = new URL(req.url);
    const lessonId = Number(url.searchParams.get("lessonId") || 0);
    const classId = Number(url.searchParams.get("classId") || 0);
    const type = url.searchParams.get("type") || "summary";
    let rows: string[][] = [];
    let filename = "mindful-screen.csv";
    if (type === "answers") {
      const data = await sql`
        SELECT c.name AS class_name, st.name AS student_name, l.title, q.at_seconds, q.prompt,
               ans.chosen_index, q.correct_index, ans.is_correct, ans.answer_seconds, q.options
        FROM msv_answers ans
        JOIN msv_attempts at ON at.id = ans.attempt_id
        JOIN msv_assignments asg ON asg.id = at.assignment_id
        JOIN msv_classes c ON c.id = asg.class_id
        JOIN msv_students st ON st.id = at.student_id
        JOIN msv_lessons l ON l.id = asg.lesson_id
        JOIN msv_questions q ON q.id = ans.question_id
        WHERE (${lessonId} = 0 OR l.id = ${lessonId}) AND (${classId} = 0 OR c.id = ${classId})
        ORDER BY c.name, st.id, q.at_seconds`;
      rows = [["Lớp", "Họ và tên", "Bài học", "Mốc (giây)", "Câu hỏi", "Em chọn", "Đáp án đúng", "Kết quả", "Thời gian trả lời (giây)"]];
      for (const r of data as any[]) {
        const opts = Array.isArray(r.options) ? r.options : [];
        const letter = (i: number) => "ABCD"[i] + ". " + (opts[i] ?? "");
        rows.push([r.class_name, r.student_name, r.title, r.at_seconds, r.prompt,
          letter(Number(r.chosen_index)), letter(Number(r.correct_index)),
          r.is_correct ? "Đúng" : "Chưa đúng", r.answer_seconds]);
      }
      filename = "mindful-screen-tung-cau.csv";
    } else {
      const data = await sql`
        SELECT c.name AS class_name, st.name AS student_name, st.code, l.title,
               at.status, at.score::float AS score, at.max_score::float AS max_score,
               at.correct_count, at.total_questions, at.watch_seconds, at.started_at, at.finished_at
        FROM msv_assignments asg
        JOIN msv_classes c ON c.id = asg.class_id
        JOIN msv_lessons l ON l.id = asg.lesson_id
        JOIN msv_students st ON st.class_id = c.id AND st.active = true
        LEFT JOIN msv_attempts at ON at.assignment_id = asg.id AND at.student_id = st.id
        WHERE (${lessonId} = 0 OR l.id = ${lessonId}) AND (${classId} = 0 OR c.id = ${classId})
        ORDER BY c.name, l.title, st.id`;
      rows = [["Lớp", "Họ và tên", "Mã HS", "Bài học", "Trạng thái", "Điểm", "Điểm tối đa", "Số câu đúng", "Tổng số câu", "Thời gian xem (giây)", "Bắt đầu", "Hoàn thành"]];
      for (const r of data as any[]) {
        rows.push([r.class_name, r.student_name, r.code, r.title,
          r.status === "done" ? "Đã hoàn thành" : r.status === "doing" ? "Đang làm" : "Chưa làm",
          r.score ?? "", r.max_score ?? "", r.correct_count ?? "", r.total_questions ?? "",
          r.watch_seconds ?? "", fmtDate(r.started_at), fmtDate(r.finished_at)]);
      }
      filename = "mindful-screen-ket-qua.csv";
    }
    const csv = "\uFEFF" + rows.map((r) => r.map(esc).join(";")).join("\r\n");
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (e) {
    return err(e instanceof Error ? e.message : "Có lỗi xảy ra.", 500);
  }
}
