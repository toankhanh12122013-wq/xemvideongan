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

// Mọi mảng hành động của học sinh trong bản gốc, cộng 2 mảng ghi phía sau
// (lựa chọn tình huống tương tác và sự kiện bắt đầu/đăng nhập) mà bản gốc
// trước đây không lưu. Giao diện không đổi, giáo viên xem trong các tab gốc
// (Tổng hợp lớp, Hộp báo cáo, Thống kê) và bảng mindful_results.
const STUDENT_ARRAYS = [
  "logs", "pauses", "swaps", "reflections", "assessments", "reports",
  "selfTree", "scenarioChoices", "actionEvents",
] as const;

function mineOf(submitted: MindfulState, field: string, anon: string) {
  return Array.isArray(submitted[field])
    ? submitted[field].filter((r: any) => String(r?.anon) === anon)
    : [];
}

/**
 * Gộp phần của một học sinh vào dữ liệu chung bằng MỘT câu UPDATE nguyên tử
 * trong Postgres. Nhiều em ở nhà lưu cùng lúc không ghi đè lẫn nhau
 * (bản trước đọc-rồi-ghi ở tầng ứng dụng nên hai em lưu đồng thời có thể
 * làm mất dữ liệu của nhau).
 */
async function mergeStudentAtomic(
  db: ReturnType<typeof sql>,
  submitted: MindfulState,
  anon: string,
): Promise<{ data: MindfulState; version: number } | null> {
  const mine: Record<string, string> = {};
  for (const field of STUDENT_ARRAYS) mine[field] = JSON.stringify(mineOf(submitted, field, anon));
  const myOutbox = JSON.stringify(
    Array.isArray(submitted.outbox)
      ? submitted.outbox.filter((r: any) => String(r?.ma) === anon)
      : [],
  );
  const myChallenge = submitted.challenges?.[anon]
    ? JSON.stringify(submitted.challenges[anon])
    : null;
  const me = (submitted.students || []).find((s: any) => String(s.anon) === anon);
  const lastStage = typeof me?.lastStageIdx === "number" ? me.lastStageIdx : null;
  const quizSent = typeof submitted.quizSent === "number" ? submitted.quizSent : 0;

  const rows = await db`
    UPDATE mindful_state SET
      data = data || jsonb_build_object(
        'logs', COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(COALESCE(data->'logs','[]'::jsonb)) e WHERE e->>'anon' IS DISTINCT FROM ${anon}), '[]'::jsonb) || ${mine.logs}::jsonb,
        'pauses', COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(COALESCE(data->'pauses','[]'::jsonb)) e WHERE e->>'anon' IS DISTINCT FROM ${anon}), '[]'::jsonb) || ${mine.pauses}::jsonb,
        'swaps', COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(COALESCE(data->'swaps','[]'::jsonb)) e WHERE e->>'anon' IS DISTINCT FROM ${anon}), '[]'::jsonb) || ${mine.swaps}::jsonb,
        'reflections', COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(COALESCE(data->'reflections','[]'::jsonb)) e WHERE e->>'anon' IS DISTINCT FROM ${anon}), '[]'::jsonb) || ${mine.reflections}::jsonb,
        'assessments', COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(COALESCE(data->'assessments','[]'::jsonb)) e WHERE e->>'anon' IS DISTINCT FROM ${anon}), '[]'::jsonb) || ${mine.assessments}::jsonb,
        'reports', COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(COALESCE(data->'reports','[]'::jsonb)) e WHERE e->>'anon' IS DISTINCT FROM ${anon}), '[]'::jsonb) || ${mine.reports}::jsonb,
        'selfTree', COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(COALESCE(data->'selfTree','[]'::jsonb)) e WHERE e->>'anon' IS DISTINCT FROM ${anon}), '[]'::jsonb) || ${mine.selfTree}::jsonb,
        'scenarioChoices', COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(COALESCE(data->'scenarioChoices','[]'::jsonb)) e WHERE e->>'anon' IS DISTINCT FROM ${anon}), '[]'::jsonb) || ${mine.scenarioChoices}::jsonb,
        'actionEvents', COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(COALESCE(data->'actionEvents','[]'::jsonb)) e WHERE e->>'anon' IS DISTINCT FROM ${anon}), '[]'::jsonb) || ${mine.actionEvents}::jsonb,
        'outbox', COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(COALESCE(data->'outbox','[]'::jsonb)) e WHERE e->>'ma' IS DISTINCT FROM ${anon}), '[]'::jsonb) || ${myOutbox}::jsonb,
        'challenges', CASE WHEN ${myChallenge}::jsonb IS NULL
          THEN COALESCE(data->'challenges','{}'::jsonb) - ${anon}
          ELSE jsonb_set(COALESCE(data->'challenges','{}'::jsonb), ARRAY[${anon}], ${myChallenge}::jsonb) END,
        'students', COALESCE((SELECT jsonb_agg(
            CASE WHEN e->>'anon' = ${anon} AND ${lastStage}::int IS NOT NULL
              THEN jsonb_set(e, '{lastStageIdx}', to_jsonb(${lastStage}::int))
              ELSE e END)
          FROM jsonb_array_elements(COALESCE(data->'students','[]'::jsonb)) e), '[]'::jsonb),
        'quizSent', GREATEST(COALESCE((data->>'quizSent')::int, 0), ${quizSent}::int)
      ),
      version = version + 1,
      updated_at = now()
    WHERE id = 1
    RETURNING data, version`;
  if (!rows.length) return null;
  return { data: rows[0].data as MindfulState, version: Number(rows[0].version) };
}

function unionById(current: any, submitted: any): any[] {
  const map = new Map<string, any>();
  for (const r of Array.isArray(current) ? current : []) {
    if (r && typeof r === "object") map.set(String(r.id ?? JSON.stringify(r)), r);
  }
  for (const r of Array.isArray(submitted) ? submitted : []) {
    if (r && typeof r === "object") map.set(String(r.id ?? JSON.stringify(r)), r);
  }
  return [...map.values()];
}

/**
 * Giáo viên lưu từ một trang đã mở lâu (dữ liệu cũ hơn trên Neon): chỉ lấy
 * phần giáo viên quản lí (học sinh, cài đặt, chấm cây...) từ bản gửi lên,
 * còn hành động học sinh mới lưu ở nhà được giữ nguyên, không bị ghi đè mất.
 */
function mergeTeacherStale(current: MindfulState, submitted: MindfulState): MindfulState {
  const next: MindfulState = { ...current };
  next.students = submitted.students;
  next.settings = submitted.settings;
  if (submitted.control !== undefined) next.control = submitted.control;
  if (submitted.quizRows !== undefined) next.quizRows = submitted.quizRows;
  if (submitted.quizRowsAt !== undefined) next.quizRowsAt = submitted.quizRowsAt;
  if (submitted.demoVersion !== undefined) next.demoVersion = submitted.demoVersion;
  for (const field of STUDENT_ARRAYS) next[field] = unionById(current[field], submitted[field]);
  next.outbox = unionById(current.outbox, submitted.outbox);
  next.challenges = { ...(submitted.challenges || {}), ...(current.challenges || {}) };
  next.quizSent = Math.max(Number(current.quizSent || 0), Number(submitted.quizSent || 0));
  return next;
}

type ResultRow = {
  key: string; anon: string; type: string; phase: string;
  score: number | null; date: string | null; payload: any;
};

function dateOrNull(v: any): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : null;
}

/** Mọi hành động học sinh đều có một dòng riêng trong mindful_results. */
function collectResultRows(state: MindfulState): ResultRow[] {
  const rows: ResultRow[] = [];
  const push = (type: string, list: any, phaseOf: (r: any) => string, scoreOf: (r: any) => any) => {
    for (const r of Array.isArray(list) ? list : []) {
      if (!r || typeof r !== "object" || r.id === undefined) continue;
      const score = scoreOf(r);
      rows.push({
        key: `${type}:${r.anon || ""}:${r.id}`,
        anon: String(r.anon || ""),
        type,
        phase: phaseOf(r),
        score: typeof score === "number" ? score : null,
        date: dateOrNull(r.date),
        payload: r,
      });
    }
  };
  push("log", state.logs, () => "", (r) => r.minutes);
  push("pause", state.pauses, () => "", () => null);
  push("swap", state.swaps, () => "", () => null);
  push("reflection", state.reflections, () => "", () => null);
  push("report", state.reports, (r) => String(r.weekStart || ""), (r) => r.total);
  push("scenario", state.scenarioChoices, (r) => String(r.phase || ""), (r) => (r.correct ? 1 : 0));
  push("action", state.actionEvents, (r) => String(r.kind || ""), () => null);
  for (const a of Array.isArray(state.assessments) ? state.assessments : []) {
    if (!a || typeof a !== "object") continue;
    rows.push({
      key: `assessment:${a.anon || ""}:${a.type || ""}:${a.phase || ""}:${a.id || ""}`,
      anon: String(a.anon || ""),
      type: String(a.type || "assessment"),
      phase: String(a.phase || ""),
      score: typeof a.score === "number" ? a.score : null,
      date: dateOrNull(a.date),
      payload: a,
    });
  }
  for (const [anon, ch] of Object.entries(state.challenges || {})) {
    if (!ch || typeof ch !== "object") continue;
    const c: any = ch;
    rows.push({
      key: `challenge:${anon}:${c.start || ""}`,
      anon,
      type: "challenge",
      phase: String(c.kind || ""),
      score: Object.values(c.days || {}).filter(Boolean).length,
      date: dateOrNull(c.start),
      payload: c,
    });
  }
  for (const r of Array.isArray(state.outbox) ? state.outbox : []) {
    if (!r || typeof r !== "object" || !r.id) continue;
    rows.push({
      key: `choice:${r.id}`,
      anon: String(r.ma || ""),
      type: String(r.loai || "choice"),
      phase: String(r.moc || ""),
      score: typeof r.diemCau === "number" ? r.diemCau : null,
      date: null,
      payload: r,
    });
  }
  return rows;
}

async function saveQuestionsAndResults(
  db: ReturnType<typeof sql>,
  banks: any,
  state: MindfulState,
  actor: Actor,
) {
  if (banks && typeof banks === "object") {
    for (const [key, payload] of Object.entries(banks)) {
      if (!/^[A-Z0-9_]{2,40}$/.test(key)) continue;
      await db`INSERT INTO mindful_questions (bank_key, payload, updated_at)
        VALUES (${key}, ${JSON.stringify(payload)}::jsonb, now())
        ON CONFLICT (bank_key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`;
    }
  }
  const rows = collectResultRows(state);
  for (const r of rows) {
    await db`INSERT INTO mindful_results
        (result_key, anon, result_type, phase, score, result_date, payload, updated_at)
      VALUES (${r.key}, ${r.anon}, ${r.type}, ${r.phase}, ${r.score}, ${r.date},
        ${JSON.stringify(r.payload)}::jsonb, now())
      ON CONFLICT (result_key) DO UPDATE SET score = EXCLUDED.score,
        result_date = EXCLUDED.result_date, payload = EXCLUDED.payload, updated_at = now()`;
  }
  // Học sinh xoá nhật ký ở nhà thì dòng kết quả tương ứng phía giáo viên
  // cũng xoá theo, không để lại dữ liệu ma. Chỉ xoá phần của chính em đó.
  if (actor.type === "student") {
    const keepKeys = JSON.stringify(rows.filter((r) => r.anon === actor.anon).map((r) => r.key));
    await db`DELETE FROM mindful_results
      WHERE anon = ${actor.anon}
        AND result_type IN ('log','pause','swap','reflection','report','scenario','action','challenge')
        AND result_key NOT IN (SELECT jsonb_array_elements_text(${keepKeys}::jsonb))`;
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

  // Giáo viên đang mở trang: kéo dữ liệu mới nhất về để thấy hành động
  // học sinh vừa lưu ở nhà, không cần tải lại trang. Không đổi giao diện.
  if (body?.action === "pull") {
    if (!existing) return { version: 0, state: null };
    const base = Number(body?.baseVersion || 0);
    return base >= existing.version
      ? { version: existing.version, state: null }
      : { version: existing.version, state: existing.data };
  }

  let next: MindfulState;
  let version: number;
  if (actor.type === "student" && existing) {
    const merged = await mergeStudentAtomic(db, submitted, String(actor.anon));
    if (!merged) throw new Error("Không lưu được dữ liệu lên Neon.");
    next = merged.data;
    version = merged.version;
  } else {
    const base = Number(body?.baseVersion || 0);
    next = !existing
      ? submitted
      : actor.type === "teacher" && base < existing.version
        ? mergeTeacherStale(existing.data, submitted)
        : submitted;
    const rows = await db`INSERT INTO mindful_state (id, data, version, updated_at)
      VALUES (1, ${JSON.stringify(next)}::jsonb, 1, now())
      ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data,
        version = mindful_state.version + 1, updated_at = now()
      RETURNING version`;
    version = Number(rows[0].version);
  }
  await saveQuestionsAndResults(db, body?.questionBanks, next, actor);
  return { version };
}
