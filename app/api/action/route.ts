import { db, ensureSchema, getSession, hashPin, err } from "@/lib/server";

export const dynamic = "force-dynamic";

const s = (v: unknown, max = 2000) => String(v ?? "").trim().slice(0, max);
const n = (v: unknown) => Number(v || 0);

async function recompute(sql: ReturnType<typeof db>, attemptId: number) {
  const rows = await sql`
    SELECT COALESCE(SUM(CASE WHEN ans.is_correct THEN q.points ELSE 0 END),0)::float AS score,
           COALESCE(SUM(q.points),0)::float AS answered_max,
           COUNT(*) FILTER (WHERE ans.is_correct)::int AS correct_count,
           COUNT(*)::int AS answered
    FROM msv_answers ans JOIN msv_questions q ON q.id = ans.question_id
    WHERE ans.attempt_id = ${attemptId}`;
  const total = await sql`
    SELECT COALESCE(SUM(q.points),0)::float AS max_score, COUNT(q.id)::int AS total
    FROM msv_attempts at
    JOIN msv_assignments asg ON asg.id = at.assignment_id
    LEFT JOIN msv_questions q ON q.lesson_id = asg.lesson_id
    WHERE at.id = ${attemptId}`;
  const r = rows[0] as any, t = total[0] as any;
  await sql`UPDATE msv_attempts SET score = ${r.score}, max_score = ${t.max_score},
    correct_count = ${r.correct_count}, total_questions = ${t.total} WHERE id = ${attemptId}`;
  return { score: r.score, maxScore: t.max_score, correct: r.correct_count, answered: r.answered, total: t.total };
}

export async function POST(req: Request) {
  try {
    const session = await getSession();
    if (!session) return err("Phiên đăng nhập đã hết. Hãy đăng nhập lại.", 401);
    await ensureSchema();
    const sql = db();
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");

    /* ---------- HỌC SINH ---------- */
    if (session.role === "student") {
      const assignmentId = n(body.assignmentId);
      const asg = await sql`SELECT id, lesson_id FROM msv_assignments WHERE id = ${assignmentId} AND class_id = ${session.classId} LIMIT 1`;
      if (!asg.length) return err("Bài này chưa được giao cho lớp của em.", 403);
      if (action === "startAttempt") {
        const redo = !!body.redo;
        let rows = await sql`SELECT id, status FROM msv_attempts WHERE assignment_id = ${assignmentId} AND student_id = ${session.studentId} LIMIT 1`;
        if (!rows.length) {
          rows = await sql`INSERT INTO msv_attempts (assignment_id, student_id) VALUES (${assignmentId}, ${session.studentId}) RETURNING id, status`;
        } else if (redo) {
          await sql`DELETE FROM msv_answers WHERE attempt_id = ${rows[0].id}`;
          await sql`UPDATE msv_attempts SET status='doing', watch_seconds=0, score=0, correct_count=0, started_at=now(), finished_at=NULL WHERE id = ${rows[0].id}`;
          rows = [{ id: rows[0].id, status: "doing" }];
        }
        const agg = await recompute(sql, Number(rows[0].id));
        return Response.json({ ok: true, attemptId: rows[0].id, status: rows[0].status, ...agg });
      }
      const att = await sql`SELECT id FROM msv_attempts WHERE assignment_id = ${assignmentId} AND student_id = ${session.studentId} LIMIT 1`;
      if (!att.length) return err("Em bấm bắt đầu xem trước nhé.");
      const attemptId = Number(att[0].id);
      if (action === "submitAnswer") {
        const questionId = n(body.questionId);
        const chosen = n(body.chosenIndex);
        const q = await sql`SELECT id, correct_index, explanation FROM msv_questions WHERE id = ${questionId} AND lesson_id = ${asg[0].lesson_id} LIMIT 1`;
        if (!q.length) return err("Câu hỏi không thuộc bài này.");
        const isCorrect = chosen === Number(q[0].correct_index);
        await sql`INSERT INTO msv_answers (attempt_id, question_id, chosen_index, is_correct, answer_seconds)
          VALUES (${attemptId}, ${questionId}, ${chosen}, ${isCorrect}, ${Math.max(0, Math.round(n(body.answerSeconds)))})
          ON CONFLICT (attempt_id, question_id) DO UPDATE SET chosen_index = EXCLUDED.chosen_index,
            is_correct = EXCLUDED.is_correct, answer_seconds = EXCLUDED.answer_seconds, answered_at = now()`;
        await sql`UPDATE msv_attempts SET watch_seconds = GREATEST(watch_seconds, ${Math.max(0, Math.round(n(body.watchSeconds)))}) WHERE id = ${attemptId}`;
        const agg = await recompute(sql, attemptId);
        return Response.json({ ok: true, isCorrect, correctIndex: Number(q[0].correct_index), explanation: q[0].explanation || "", ...agg });
      }
      if (action === "finishAttempt") {
        await sql`UPDATE msv_attempts SET status='done', finished_at=now(),
          watch_seconds = GREATEST(watch_seconds, ${Math.max(0, Math.round(n(body.watchSeconds)))}) WHERE id = ${attemptId}`;
        const agg = await recompute(sql, attemptId);
        return Response.json({ ok: true, ...agg });
      }
      return err("Thao tác không hợp lệ.");
    }

    /* ---------- GIÁO VIÊN ---------- */
    switch (action) {
      case "createLesson": {
        const title = s(body.title, 300), url = s(body.videoUrl, 1000);
        if (!title || !url) return err("Nhập tên bài và link video.");
        const rows = await sql`INSERT INTO msv_lessons (title, video_url, description) VALUES (${title}, ${url}, ${s(body.description)}) RETURNING id`;
        return Response.json({ ok: true, id: rows[0].id });
      }
      case "updateLesson": {
        const title = s(body.title, 300), url = s(body.videoUrl, 1000);
        if (!title || !url) return err("Nhập tên bài và link video.");
        await sql`UPDATE msv_lessons SET title=${title}, video_url=${url}, description=${s(body.description)}, updated_at=now() WHERE id=${n(body.id)}`;
        return Response.json({ ok: true });
      }
      case "deleteLesson":
        await sql`DELETE FROM msv_lessons WHERE id = ${n(body.id)}`;
        return Response.json({ ok: true });
      case "saveQuestions": {
        const lessonId = n(body.lessonId);
        const list = Array.isArray(body.questions) ? body.questions : [];
        const clean = list.map((q: any) => ({
          at: Math.max(0, Math.round(n(q.atSeconds))),
          prompt: s(q.prompt, 2000),
          options: (Array.isArray(q.options) ? q.options : []).map((o: any) => s(o, 1000)).filter(Boolean),
          correct: Math.max(0, Math.round(n(q.correctIndex))),
          explanation: s(q.explanation, 2000),
          points: Math.max(0, n(q.points) || 1),
        })).filter((q: any) => q.prompt && q.options.length >= 2);
        for (const q of clean) if (q.correct >= q.options.length) return err("Có câu đáp án đúng nằm ngoài số phương án. Kiểm tra lại.");
        // Giữ nguyên id của câu cũ theo thứ tự để không mất kết quả đã lưu:
        // cập nhật tại chỗ, thêm câu mới, xoá câu thừa ở cuối.
        const old = await sql`SELECT id FROM msv_questions WHERE lesson_id = ${lessonId} ORDER BY at_seconds, id`;
        const sorted = [...clean].sort((a, b) => a.at - b.at);
        for (let i = 0; i < sorted.length; i++) {
          const q = sorted[i];
          if (i < old.length) {
            await sql`UPDATE msv_questions SET at_seconds=${q.at}, prompt=${q.prompt}, options=${JSON.stringify(q.options)}::jsonb,
              correct_index=${q.correct}, explanation=${q.explanation}, points=${q.points} WHERE id=${old[i].id}`;
          } else {
            await sql`INSERT INTO msv_questions (lesson_id, at_seconds, prompt, options, correct_index, explanation, points)
              VALUES (${lessonId}, ${q.at}, ${q.prompt}, ${JSON.stringify(q.options)}::jsonb, ${q.correct}, ${q.explanation}, ${q.points})`;
          }
        }
        for (let i = sorted.length; i < old.length; i++)
          await sql`DELETE FROM msv_questions WHERE id = ${old[i].id}`;
        return Response.json({ ok: true, count: sorted.length });
      }
      case "createClass": {
        const name = s(body.name, 100), pin = s(body.pin, 20);
        if (!name || pin.length < 4) return err("Nhập tên lớp và PIN ít nhất 4 số.");
        const dup = await sql`SELECT id FROM msv_classes WHERE pin_hash = ${hashPin(pin)} LIMIT 1`;
        if (dup.length) return err("PIN này đã dùng cho lớp khác. Đặt PIN khác để học sinh vào đúng lớp.");
        await sql`INSERT INTO msv_classes (name, pin_hash) VALUES (${name}, ${hashPin(pin)})
          ON CONFLICT (name) DO UPDATE SET pin_hash = EXCLUDED.pin_hash`;
        return Response.json({ ok: true });
      }
      case "changePin": {
        const pin = s(body.pin, 20);
        if (pin.length < 4) return err("PIN ít nhất 4 số.");
        const dup = await sql`SELECT id FROM msv_classes WHERE pin_hash = ${hashPin(pin)} AND id <> ${n(body.classId)} LIMIT 1`;
        if (dup.length) return err("PIN này đã dùng cho lớp khác.");
        await sql`UPDATE msv_classes SET pin_hash = ${hashPin(pin)} WHERE id = ${n(body.classId)}`;
        return Response.json({ ok: true });
      }
      case "deleteClass":
        await sql`DELETE FROM msv_classes WHERE id = ${n(body.id)}`;
        return Response.json({ ok: true });
      case "importStudents": {
        const classId = n(body.classId);
        const list = Array.isArray(body.students) ? body.students : [];
        const clean = list.map((x: any) => ({ name: s(x.name, 200), code: s(x.code, 50) })).filter((x: any) => x.name);
        if (!classId || !clean.length) return err("Chưa có học sinh nào để nhập.");
        if (body.replace) await sql`DELETE FROM msv_students WHERE class_id = ${classId}`;
        const existing = body.replace ? [] :
          await sql`SELECT lower(name) AS k FROM msv_students WHERE class_id = ${classId}`;
        const seen = new Set((existing as any[]).map((r) => r.k));
        let added = 0, skipped = 0;
        for (const st of clean) {
          const k = st.name.toLowerCase();
          if (seen.has(k)) { skipped++; continue; }
          seen.add(k);
          await sql`INSERT INTO msv_students (class_id, name, code) VALUES (${classId}, ${st.name}, ${st.code})`;
          added++;
        }
        return Response.json({ ok: true, added, skipped });
      }
      case "deleteStudent":
        await sql`DELETE FROM msv_students WHERE id = ${n(body.id)}`;
        return Response.json({ ok: true });
      case "assign":
        await sql`INSERT INTO msv_assignments (lesson_id, class_id) VALUES (${n(body.lessonId)}, ${n(body.classId)})
          ON CONFLICT (lesson_id, class_id) DO NOTHING`;
        return Response.json({ ok: true });
      case "unassign":
        await sql`DELETE FROM msv_assignments WHERE id = ${n(body.id)}`;
        return Response.json({ ok: true });
      case "resetAttempt":
        await sql`DELETE FROM msv_attempts WHERE id = ${n(body.id)}`;
        return Response.json({ ok: true });
      default:
        return err("Thao tác không hợp lệ.");
    }
  } catch (e) {
    return err(e instanceof Error ? e.message : "Có lỗi xảy ra.", 500);
  }
}
