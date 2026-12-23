import { neon } from "@neondatabase/serverless";

export type MindfulState = Record<string, any>;
type Actor =
  | { type: "teacher"; password: string }
  | { type: "student"; anon: string; pin: string };

function sql() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Chưa cấu hình DATABASE_URL trên Vercel.");
  return neon(url);
}

let ready: Promise<void> | null = null;
export function ensureMindfulSchema() {
  if (!ready) {
    ready = (async () => {
      const db = sql();
      await db`CREATE TABLE IF NOT EXISTS mindful_state (
        id INT PRIMARY KEY CHECK (id = 1),
        data JSONB NOT NULL,
        version BIGINT NOT NULL DEFAULT 1,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await db`CREATE TABLE IF NOT EXISTS mindful_questions (
        bank_key TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await db`CREATE TABLE IF NOT EXISTS mindful_results (
        result_key TEXT PRIMARY KEY,
        anon TEXT NOT NULL DEFAULT '',
        result_type TEXT NOT NULL DEFAULT '',
        phase TEXT NOT NULL DEFAULT '',
        score NUMERIC,
        result_date DATE,
        payload JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await db`CREATE INDEX IF NOT EXISTS mindful_results_anon_idx
        ON mindful_results(anon, result_type, phase)`;
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

export async function getMindfulState(): Promise<{ data: MindfulState; version: number } | null> {
  await ensureMindfulSchema();
  const db = sql();
  const rows = await db`SELECT data, version FROM mindful_state WHERE id = 1 LIMIT 1`;
  if (!rows.length) return null;
  return { data: rows[0].data as MindfulState, version: Number(rows[0].version) };
}

function isState(v: any): v is MindfulState {
  return !!v && typeof v === "object" && v.version === 1 &&
    Array.isArray(v.students) && !!v.settings && typeof v.settings === "object";
}

function validActor(actor: Actor, current: MindfulState | null, submitted: MindfulState) {
  if (!actor || typeof actor !== "object") return false;
  if (actor.type === "teacher") {
    const pass = String(actor.password || "");
    if (!pass) return false;
    if (process.env.ADMIN_PASSWORD && pass === process.env.ADMIN_PASSWORD) return true;
    const expected = current?.settings?.teacherPass ?? submitted.settings?.teacherPass;
    return typeof expected === "string" && pass === expected;
  }
  if (actor.type === "student") {
    const source = current ?? submitted;
    const student = (source.students || []).find((s: any) => String(s.anon) === String(actor.anon));
    return !!student && String(student.pin) === String(actor.pin || "");
  }
  return false;
}

const STUDENT_ARRAYS = ["logs", "pauses", "swaps", "reflections", "assessments", "reports", "selfTree"] as const;

function mergeStudent(current: MindfulState, submitted: MindfulState, anon: string): MindfulState {
  const next: MindfulState = { ...current };
  for (const field of STUDENT_ARRAYS) {
    const keep = Array.isArray(current[field]) ? current[field].filter((r: any) => String(r?.anon) !== anon) : [];
    const mine = Array.isArray(submitted[field]) ? submitted[field].filter((r: any) => String(r?.anon) === anon) : [];
    next[field] = [...keep, ...mine];
  }
  next.challenges = { ...(current.challenges || {}) };
  if (submitted.challenges && submitted.challenges[anon]) next.challenges[anon] = submitted.challenges[anon];
  else delete next.challenges[anon];
  const keepOutbox = Array.isArray(current.outbox) ? current.outbox.filter((r: any) => String(r?.ma) !== anon) : [];
  const myOutbox = Array.isArray(submitted.outbox) ? submitted.outbox.filter((r: any) => String(r?.ma) === anon) : [];
  next.outbox = [...keepOutbox, ...myOutbox];
  return next;
}

async function saveQuestionsAndResults(db: ReturnType<typeof sql>, banks: any, state: MindfulState) {
  if (banks && typeof banks === "object") {
    for (const [key, payload] of Object.entries(banks)) {
      if (!/^[A-Z0-9_]{2,40}$/.test(key)) continue;
      await db`INSERT INTO mindful_questions (bank_key, payload, updated_at)
        VALUES (${key}, ${JSON.stringify(payload)}::jsonb, now())
        ON CONFLICT (bank_key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`;
    }
  }
  const assessments = Array.isArray(state.assessments) ? state.assessments : [];
  for (const a of assessments) {
    if (!a || typeof a !== "object") continue;
    const key = `assessment:${a.anon || ""}:${a.type || ""}:${a.phase || ""}:${a.id || ""}`;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(a.date || "")) ? String(a.date) : null;
    await db`INSERT INTO mindful_results
        (result_key, anon, result_type, phase, score, result_date, payload, updated_at)
      VALUES (${key}, ${String(a.anon || "")}, ${String(a.type || "")}, ${String(a.phase || "")},
        ${typeof a.score === "number" ? a.score : null}, ${date}, ${JSON.stringify(a)}::jsonb, now())
      ON CONFLICT (result_key) DO UPDATE SET score = EXCLUDED.score,
        result_date = EXCLUDED.result_date, payload = EXCLUDED.payload, updated_at = now()`;
  }
  const outbox = Array.isArray(state.outbox) ? state.outbox : [];
  for (const r of outbox) {
    if (!r || typeof r !== "object" || !r.id) continue;
    await db`INSERT INTO mindful_results
        (result_key, anon, result_type, phase, score, result_date, payload, updated_at)
      VALUES (${"choice:" + String(r.id)}, ${String(r.ma || "")}, ${String(r.loai || "choice")},
        ${String(r.moc || "")}, ${typeof r.diemCau === "number" ? r.diemCau : null}, NULL,
        ${JSON.stringify(r)}::jsonb, now())
      ON CONFLICT (result_key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`;
  }
}

export async function syncMindfulState(body: any) {
  const submitted = body?.state;
  const actor = body?.actor as Actor;
  if (!isState(submitted)) throw new Error("Dữ liệu gửi lên không đúng định dạng bản gốc.");
  await ensureMindfulSchema();
  const db = sql();
  const existing = await getMindfulState();
  if (!validActor(actor, existing?.data ?? null, submitted)) {
    const e: any = new Error("Phiên đăng nhập không khớp dữ liệu trên máy chủ.");
    e.status = 401;
    throw e;
  }
  const next = actor.type === "teacher" || !existing
    ? submitted
    : mergeStudent(existing.data, submitted, String(actor.anon));
  const rows = await db`INSERT INTO mindful_state (id, data, version, updated_at)
    VALUES (1, ${JSON.stringify(next)}::jsonb, 1, now())
    ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data,
      version = mindful_state.version + 1, updated_at = now()
    RETURNING version`;
  await saveQuestionsAndResults(db, body?.questionBanks, next);
  return { version: Number(rows[0].version) };
}
