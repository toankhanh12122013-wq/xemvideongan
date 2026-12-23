import { db, ensureSchema, getSession, err } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await getSession();
    if (!session) return Response.json({ ok: true, session: null });
    await ensureSchema();
    const sql = db();
    if (session.role === "admin") {
      const [classes, students, lessons, questions, assignments, attempts, answers] = await Promise.all([
        sql`SELECT id, name FROM msv_classes ORDER BY name`,
        sql`SELECT id, class_id, name, code FROM msv_students WHERE active = true ORDER BY class_id, id`,
        sql`SELECT id, title, video_url, description FROM msv_lessons ORDER BY id DESC`,
        sql`SELECT id, lesson_id, at_seconds, prompt, options, correct_index, explanation, points::float AS points FROM msv_questions ORDER BY lesson_id, at_seconds, id`,
        sql`SELECT id, lesson_id, class_id FROM msv_assignments ORDER BY id`,
        sql`SELECT a.id, a.assignment_id, a.student_id, a.status, a.watch_seconds, a.score::float AS score, a.max_score::float AS max_score, a.correct_count, a.total_questions, a.started_at, a.finished_at FROM msv_attempts a ORDER BY a.id`,
        sql`SELECT attempt_id, question_id, chosen_index, is_correct, answer_seconds FROM msv_answers ORDER BY id`,
      ]);
      return Response.json({ ok: true, session, classes, students, lessons, questions, assignments, attempts, answers });
    }
    const lessons = await sql`
      SELECT asg.id AS assignment_id, l.id AS lesson_id, l.title, l.video_url, l.description,
             at.status, at.score::float AS score, at.max_score::float AS max_score,
             at.correct_count, at.total_questions, at.watch_seconds
      FROM msv_assignments asg
      JOIN msv_lessons l ON l.id = asg.lesson_id
      LEFT JOIN msv_attempts at ON at.assignment_id = asg.id AND at.student_id = ${session.studentId}
      WHERE asg.class_id = ${session.classId}
      ORDER BY asg.id DESC`;
    const questions = await sql`
      SELECT q.id, q.lesson_id, q.at_seconds, q.prompt, q.options, q.points::float AS points
      FROM msv_questions q
      JOIN msv_assignments asg ON asg.lesson_id = q.lesson_id AND asg.class_id = ${session.classId}
      ORDER BY q.lesson_id, q.at_seconds, q.id`;
    const myAnswers = await sql`
      SELECT ans.question_id, ans.chosen_index, ans.is_correct, asg.id AS assignment_id
      FROM msv_answers ans
      JOIN msv_attempts at ON at.id = ans.attempt_id AND at.student_id = ${session.studentId}
      JOIN msv_assignments asg ON asg.id = at.assignment_id`;
    return Response.json({ ok: true, session, lessons, questions, myAnswers });
  } catch (e) {
    return err(e instanceof Error ? e.message : "Có lỗi xảy ra.", 500);
  }
}
