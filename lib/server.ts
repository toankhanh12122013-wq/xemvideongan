import { neon } from "@neondatabase/serverless";
import crypto from "crypto";
import { cookies } from "next/headers";

export type Session =
  | { role: "admin"; name: string }
  | { role: "student"; studentId: number; classId: number; name: string; className: string };

export function db() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Chưa cấu hình DATABASE_URL trên Vercel (xem HUONG-DAN.txt).");
  return neon(url);
}

let schemaReady: Promise<void> | null = null;
export function ensureSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      const sql = db();
      await sql`CREATE TABLE IF NOT EXISTS msv_classes (
        id SERIAL PRIMARY KEY, name TEXT NOT NULL UNIQUE, pin_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS msv_students (
        id SERIAL PRIMARY KEY,
        class_id INT NOT NULL REFERENCES msv_classes(id) ON DELETE CASCADE,
        name TEXT NOT NULL, code TEXT NOT NULL DEFAULT '',
        active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS msv_lessons (
        id SERIAL PRIMARY KEY, title TEXT NOT NULL, video_url TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS msv_questions (
        id SERIAL PRIMARY KEY,
        lesson_id INT NOT NULL REFERENCES msv_lessons(id) ON DELETE CASCADE,
        at_seconds INT NOT NULL DEFAULT 0, prompt TEXT NOT NULL,
        options JSONB NOT NULL DEFAULT '[]'::jsonb,
        correct_index INT NOT NULL DEFAULT 0,
        explanation TEXT NOT NULL DEFAULT '',
        points NUMERIC(6,2) NOT NULL DEFAULT 1,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS msv_assignments (
        id SERIAL PRIMARY KEY,
        lesson_id INT NOT NULL REFERENCES msv_lessons(id) ON DELETE CASCADE,
        class_id INT NOT NULL REFERENCES msv_classes(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE(lesson_id, class_id))`;
      await sql`CREATE TABLE IF NOT EXISTS msv_attempts (
        id SERIAL PRIMARY KEY,
        assignment_id INT NOT NULL REFERENCES msv_assignments(id) ON DELETE CASCADE,
        student_id INT NOT NULL REFERENCES msv_students(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'doing',
        watch_seconds INT NOT NULL DEFAULT 0,
        score NUMERIC(8,2) NOT NULL DEFAULT 0,
        max_score NUMERIC(8,2) NOT NULL DEFAULT 0,
        correct_count INT NOT NULL DEFAULT 0,
        total_questions INT NOT NULL DEFAULT 0,
        started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        finished_at TIMESTAMPTZ,
        UNIQUE(assignment_id, student_id))`;
      await sql`CREATE TABLE IF NOT EXISTS msv_answers (
        id SERIAL PRIMARY KEY,
        attempt_id INT NOT NULL REFERENCES msv_attempts(id) ON DELETE CASCADE,
        question_id INT NOT NULL REFERENCES msv_questions(id) ON DELETE CASCADE,
        chosen_index INT NOT NULL, is_correct BOOLEAN NOT NULL DEFAULT false,
        answer_seconds INT NOT NULL DEFAULT 0,
        answered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE(attempt_id, question_id))`;
      await sql`CREATE INDEX IF NOT EXISTS msv_students_class_idx ON msv_students(class_id)`;
      await sql`CREATE INDEX IF NOT EXISTS msv_questions_lesson_idx ON msv_questions(lesson_id, at_seconds)`;
      await sql`CREATE INDEX IF NOT EXISTS msv_attempts_assignment_idx ON msv_attempts(assignment_id)`;
      await sql`CREATE INDEX IF NOT EXISTS msv_answers_attempt_idx ON msv_answers(attempt_id)`;
    })().catch((e) => { schemaReady = null; throw e; });
  }
  return schemaReady;
}

function secret() {
  return process.env.SESSION_SECRET || process.env.ADMIN_PASSWORD || "";
}

export function hashPin(pin: string) {
  return crypto.createHash("sha256").update("msv-pin:" + secret() + ":" + pin).digest("hex");
}

export function checkAdminPassword(password: string) {
  const expected = process.env.ADMIN_PASSWORD || "";
  if (!expected || !password) return false;
  const a = Buffer.from(password);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function sign(payload: string) {
  return crypto.createHmac("sha256", secret() || "msv").update(payload).digest("hex");
}

export async function setSession(session: Session) {
  const payload = Buffer.from(JSON.stringify({ ...session, exp: Date.now() + 1000 * 60 * 60 * 24 * 30 })).toString("base64url");
  const value = payload + "." + sign(payload);
  const jar = await cookies();
  jar.set("msv_session", value, {
    httpOnly: true, sameSite: "lax", path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function clearSession() {
  const jar = await cookies();
  jar.set("msv_session", "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
}

export async function getSession(): Promise<Session | null> {
  const jar = await cookies();
  const raw = jar.get("msv_session")?.value || "";
  const [payload, sig] = raw.split(".");
  if (!payload || !sig || sig !== sign(payload)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data.exp || data.exp < Date.now()) return null;
    if (data.role === "admin") return { role: "admin", name: data.name || "Giáo viên" };
    if (data.role === "student" && data.studentId)
      return { role: "student", studentId: Number(data.studentId), classId: Number(data.classId), name: data.name || "", className: data.className || "" };
    return null;
  } catch { return null; }
}

export function err(message: string, status = 400) {
  return Response.json({ ok: false, error: message }, { status });
}
