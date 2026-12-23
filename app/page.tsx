"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Any = Record<string, any>;

async function api(path: string, body?: Any) {
  const res = await fetch(path, body ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  } : undefined);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || "Có lỗi xảy ra.");
  return data;
}
const fmtTime = (sec: number) => {
  sec = Math.max(0, Math.round(sec || 0));
  return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
};
const parseTime = (t: string) => {
  const p = String(t || "").trim().split(":").map((x) => Number(x));
  if (p.some((x) => isNaN(x))) return 0;
  if (p.length === 1) return p[0];
  if (p.length === 2) return p[0] * 60 + p[1];
  return p[0] * 3600 + p[1] * 60 + p[2];
};
function youtubeId(url: string) {
  const m = String(url || "").match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : "";
}
function parseRoster(text: string) {
  const out: { name: string; code: string }[] = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const cells = line.split(/\t|;|,/).map((c) => c.trim()).filter((c) => c !== "");
    if (!cells.length) continue;
    const joined = cells.join(" ").toLowerCase();
    if (/(họ và tên|họ tên|ho va ten|danh sách|stt)/.test(joined) && !/^\d+$/.test(cells[0])) continue;
    if (/^\d+$/.test(cells[0]) && cells.length >= 2) out.push({ name: cells[1], code: "" });
    else out.push({ name: cells[0], code: cells[1] && cells[1].length <= 20 ? cells[1] : "" });
  }
  return out.filter((x) => x.name && x.name.length >= 2);
}

export default function Page() {
  const [data, setData] = useState<Any | null>(null);
  const [toast, setToast] = useState("");
  const showToast = (m: string) => { setToast(m); setTimeout(() => setToast(""), 3200); };
  const load = useCallback(async () => {
    try { setData(await api("/api/state")); }
    catch (e) { showToast(e instanceof Error ? e.message : "Có lỗi."); setData({ session: null }); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const logout = async () => { await api("/api/auth", { action: "logout" }); setData({ session: null }); };

  if (!data) return <Shell><div className="card">Đang tải…</div></Shell>;
  if (!data.session) return <Shell toast={toast}><Gate onDone={load} /></Shell>;
  if (data.session.role === "admin")
    return <Shell toast={toast} sub="Khu vực giáo viên — bài học, lớp, giao bài, thống kê" onLogout={logout}>
      <Admin data={data} reload={load} showToast={showToast} /></Shell>;
  return <Shell toast={toast} sub={`🎒 ${data.session.name} · Lớp ${data.session.className}`} onLogout={logout}>
    <Student data={data} reload={load} showToast={showToast} /></Shell>;
}

function Shell({ children, toast, sub, onLogout }: any) {
  return (<>
    <header>
      <div className="rowflex" style={{ justifyContent: "space-between" }}>
        <div>
          <h1>🌱 MINDFUL SCREEN — Quản lý xem video ngắn</h1>
          <p>{sub || "Dừng 10 giây · Đổi 15 phút · Cây Hạnh Phúc — Tự chủ là sức mạnh"}</p>
        </div>
        {onLogout && <button className="ghost small" onClick={onLogout}>Thoát</button>}
      </div>
    </header>
    <div className="wrap">{children}</div>
    {toast && <div className="toast">{toast}</div>}
  </>);
}

function Gate({ onDone }: any) {
  const [role, setRole] = useState<"student" | "teacher">("student");
  const [pin, setPin] = useState("");
  const [cls, setCls] = useState<Any | null>(null);
  const [studentId, setStudentId] = useState("");
  const [pass, setPass] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const checkPin = async () => {
    setBusy(true); setErr("");
    try {
      const r = await api("/api/auth", { action: "studentPin", pin });
      setCls(r); setStudentId("");
      if (!r.students.length) setErr("Lớp chưa có danh sách học sinh. Em báo thầy/cô nhé.");
    } catch (e) { setErr(e instanceof Error ? e.message : "Có lỗi."); }
    setBusy(false);
  };
  const enterStudent = async () => {
    if (!studentId) { setErr("Em chọn tên của mình trước nhé."); return; }
    setBusy(true); setErr("");
    try { await api("/api/auth", { action: "pickStudent", pin, studentId: Number(studentId) }); onDone(); }
    catch (e) { setErr(e instanceof Error ? e.message : "Có lỗi."); }
    setBusy(false);
  };
  const enterTeacher = async () => {
    setBusy(true); setErr("");
    try { await api("/api/auth", { action: "adminLogin", password: pass }); onDone(); }
    catch (e) { setErr(e instanceof Error ? e.message : "Có lỗi."); }
    setBusy(false);
  };

  return (<>
    <div className="card hero cover">
      <div className="cover-badge">✨ Rèn luyện Tự Chủ &amp; Tỉnh Tâm Học Đường</div>
      <h2 className="cover-title">Chào mừng bạn đến với Mindful Screen</h2>
      <p className="cover-sub">Xem video có chủ đích: tới mốc dừng lại, trả lời câu hỏi, vun trồng Cây Hạnh Phúc mỗi ngày.</p>
      <div className="featgrid">
        <div className="feat"><div className="feat-t">⏱️ Dừng 10 giây</div><p>Hít thở chậm trước khi mở video để ngắt quán tính tự động.</p></div>
        <div className="feat"><div className="feat-t">🎬 Video tương tác</div><p>Video tự dừng ở từng mốc, em trả lời câu hỏi rồi mới xem tiếp.</p></div>
        <div className="feat"><div className="feat-t">💚 Cây Hạnh Phúc</div><p>Kết quả từng câu được lưu lại để thầy/cô đồng hành cùng em.</p></div>
      </div>
    </div>
    <div className="card">
      <div className="rolewrap">
        <button className={"rolebtn" + (role === "student" ? " on" : " ghostrole")} onClick={() => setRole("student")}>🎒 Tôi là Học Sinh</button>
        <button className={"rolebtn" + (role === "teacher" ? " on" : " ghostrole")} onClick={() => setRole("teacher")}>👩‍🏫 Tôi là Giáo Viên</button>
      </div>
    </div>
    {role === "student" ? (
      <div className="card">
        <h2>🎒 Đăng nhập dành cho Học sinh</h2>
        <p className="mut" style={{ marginTop: -4 }}>Nhập mã PIN của lớp do thầy/cô cung cấp, rồi chọn tên của em.</p>
        <label>1. Mã PIN của lớp:</label>
        <input value={pin} onChange={(e) => { setPin(e.target.value); setCls(null); }} inputMode="numeric"
          placeholder="Ví dụ: 1234" style={{ textAlign: "center", letterSpacing: 6, fontSize: 18 }}
          onKeyDown={(e) => e.key === "Enter" && checkPin()} />
        {!cls && <button className="bigbtn" disabled={busy || !pin} onClick={checkPin}>Kiểm tra PIN →</button>}
        {cls && (<>
          <p className="ok">✅ Lớp {cls.className} — em chọn tên của mình:</p>
          <label>2. Chọn họ và tên của em:</label>
          <select value={studentId} onChange={(e) => setStudentId(e.target.value)}>
            <option value="">— Nhấn để chọn tên —</option>
            {cls.students.map((s: Any) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button className="bigbtn" disabled={busy} onClick={enterStudent}>Vào ứng dụng →</button>
        </>)}
        {err && <p className="err">{err}</p>}
      </div>
    ) : (
      <div className="card">
        <h2>👩‍🏫 Đăng nhập dành cho Giáo viên</h2>
        <p className="mut" style={{ marginTop: -4 }}>Tạo bài video, câu hỏi dừng, lớp học, giao bài và xem thống kê kết quả.</p>
        <label>Mật khẩu giáo viên:</label>
        <input type="password" value={pass} onChange={(e) => setPass(e.target.value)}
          placeholder="Nhập mật khẩu giáo viên" onKeyDown={(e) => e.key === "Enter" && enterTeacher()} />
        {err && <p className="err">{err}</p>}
        <button className="bigbtn" disabled={busy || !pass} onClick={enterTeacher}>Vào trang giáo viên →</button>
        <p className="mut">Mật khẩu này là biến môi trường ADMIN_PASSWORD đặt trên Vercel (xem HUONG-DAN.txt).</p>
      </div>
    )}
  </>);
}

/* ================= HỌC SINH ================= */
function Student({ data, reload, showToast }: any) {
  const [openId, setOpenId] = useState<number | null>(null);
  const lessons: Any[] = data.lessons || [];
  const open = lessons.find((l) => l.assignment_id === openId);
  if (open) {
    const qs = (data.questions || []).filter((q: Any) => q.lesson_id === open.lesson_id);
    const ans: Any = {};
    (data.myAnswers || []).filter((a: Any) => a.assignment_id === open.assignment_id)
      .forEach((a: Any) => { ans[a.question_id] = a; });
    return <Player key={open.assignment_id} lesson={open} questions={qs} savedAnswers={ans}
      onBack={() => { setOpenId(null); reload(); }} showToast={showToast} />;
  }
  return (<>
    <div className="card hero">
      <h2>🌳 Bài video của em</h2>
      <p className="mut">Dừng 10 giây, hít thở chậm, rồi mở bài. Video sẽ tự dừng ở từng mốc để em trả lời câu hỏi.</p>
    </div>
    {!lessons.length && <div className="card">Thầy/cô chưa giao bài nào cho lớp của em. Em quay lại sau nhé 🌱</div>}
    {lessons.map((l) => {
      const total = (data.questions || []).filter((q: Any) => q.lesson_id === l.lesson_id).length;
      return (
        <div className="card lessoncard" key={l.assignment_id}>
          <div>
            <h2 style={{ marginBottom: 4 }}>🎬 {l.title}</h2>
            {l.description && <p className="mut" style={{ margin: 0 }}>{l.description}</p>}
            <p className="mut" style={{ margin: "4px 0 0" }}>{total} câu hỏi dừng
              {l.status === "done" && <> · <span className="badge b-safe">Đã hoàn thành · {l.correct_count}/{l.total_questions} câu đúng · {Number(l.score)}/{Number(l.max_score)} điểm</span></>}
              {l.status === "doing" && <> · <span className="badge b-warn">Đang làm dở</span></>}
              {!l.status && <> · <span className="badge b-warn">Chưa làm</span></>}
            </p>
          </div>
          <button onClick={() => setOpenId(l.assignment_id)}>
            {l.status === "done" ? "Xem lại / Làm lại" : l.status === "doing" ? "Làm tiếp →" : "▶️ Bắt đầu xem"}
          </button>
        </div>
      );
    })}
  </>);
}

function Player({ lesson, questions, savedAnswers, onBack, showToast }: any) {
  const ytId = youtubeId(lesson.video_url);
  const [started, setStarted] = useState(false);
  const [answered, setAnswered] = useState<Any>({ ...savedAnswers });
  const [currentQ, setCurrentQ] = useState<Any | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<Any | null>(null);
  const [result, setResult] = useState<Any | null>(null);
  const [busy, setBusy] = useState(false);
  const ytRef = useRef<any>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const maxTimeRef = useRef(0);
  const answerStartRef = useRef(0);
  const answeredRef = useRef<Any>({ ...savedAnswers });
  const currentQRef = useRef<Any | null>(null);
  const endedRef = useRef(false);

  const nextQuestion = useCallback(() => questions.find((q: Any) => !answeredRef.current[q.id]) || null, [questions]);

  const pauseVideo = useCallback(() => {
    try { ytRef.current?.pauseVideo?.(); } catch { /* bỏ qua */ }
    videoRef.current?.pause();
  }, []);
  const playVideo = useCallback(() => {
    try { ytRef.current?.playVideo?.(); } catch { /* bỏ qua */ }
    videoRef.current?.play().catch(() => {});
  }, []);
  const seekTo = useCallback((sec: number) => {
    try { ytRef.current?.seekTo?.(sec, true); } catch { /* bỏ qua */ }
    if (videoRef.current) videoRef.current.currentTime = sec;
  }, []);

  const trigger = useCallback((q: Any) => {
    if (currentQRef.current) return;
    pauseVideo();
    currentQRef.current = q;
    setCurrentQ(q); setChosen(null); setFeedback(null);
    answerStartRef.current = Date.now();
  }, [pauseVideo]);

  const checkTime = useCallback((t: number) => {
    if (t > maxTimeRef.current) maxTimeRef.current = t;
    if (currentQRef.current) return;
    const q = nextQuestion();
    if (!q) return;
    if (t >= q.at_seconds - 0.2) {
      if (t > q.at_seconds + 2) seekTo(q.at_seconds);
      trigger(q);
    }
  }, [nextQuestion, seekTo, trigger]);

  useEffect(() => {
    if (!started || !ytId) return;
    let timer: any = null;
    const create = () => {
      const YT = (window as any).YT;
      if (!YT?.Player || !mountRef.current) return;
      ytRef.current = new YT.Player(mountRef.current, {
        videoId: ytId,
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1 },
        events: {
          onReady: (e: any) => { e.target.playVideo(); },
          onStateChange: (e: any) => {
            if (e.data === 0) { // kết thúc
              endedRef.current = true;
              const q = nextQuestion();
              if (q) trigger(q);
            }
          },
        },
      });
      timer = setInterval(() => {
        try { const t = ytRef.current?.getCurrentTime?.(); if (typeof t === "number") checkTime(t); } catch { /* bỏ qua */ }
      }, 300);
    };
    if ((window as any).YT?.Player) create();
    else {
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      document.body.appendChild(tag);
      (window as any).onYouTubeIframeAPIReady = create;
    }
    return () => { if (timer) clearInterval(timer); try { ytRef.current?.destroy?.(); } catch { /* bỏ qua */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, ytId]);

  const start = async (redo: boolean) => {
    setBusy(true);
    try {
      await api("/api/action", { action: "startAttempt", assignmentId: lesson.assignment_id, redo });
      if (redo) { answeredRef.current = {}; setAnswered({}); setResult(null); maxTimeRef.current = 0; endedRef.current = false; }
      setStarted(true);
      showToast(redo ? "Làm lại từ đầu nhé 🌱" : "⏸️ Dừng 10 giây, hít thở chậm… rồi xem nhé!");
    } catch (e) { showToast(e instanceof Error ? e.message : "Có lỗi."); }
    setBusy(false);
  };

  const submit = async () => {
    if (!currentQ || chosen === null) return;
    setBusy(true);
    try {
      const r = await api("/api/action", {
        action: "submitAnswer", assignmentId: lesson.assignment_id, questionId: currentQ.id,
        chosenIndex: chosen, answerSeconds: Math.round((Date.now() - answerStartRef.current) / 1000),
        watchSeconds: Math.round(maxTimeRef.current),
      });
      const next = { ...answeredRef.current, [currentQ.id]: { chosen_index: chosen, is_correct: r.isCorrect } };
      answeredRef.current = next; setAnswered(next);
      setFeedback(r);
    } catch (e) { showToast(e instanceof Error ? e.message : "Có lỗi."); }
    setBusy(false);
  };

  const continueWatch = () => {
    currentQRef.current = null; setCurrentQ(null); setFeedback(null); setChosen(null);
    const q = nextQuestion();
    if (endedRef.current && q) { trigger(q); return; }
    if (!q && endedRef.current) { finish(); return; }
    playVideo();
  };

  const finish = async () => {
    setBusy(true);
    try {
      const r = await api("/api/action", {
        action: "finishAttempt", assignmentId: lesson.assignment_id,
        watchSeconds: Math.round(maxTimeRef.current),
      });
      setResult(r);
      showToast("🌳 Đã lưu kết quả của em!");
    } catch (e) { showToast(e instanceof Error ? e.message : "Có lỗi."); }
    setBusy(false);
  };

  const answeredCount = Object.keys(answered).length;
  const allAnswered = answeredCount >= questions.length;

  return (<>
    <div className="card">
      <div className="rowflex" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>🎬 {lesson.title}</h2>
        <button className="ghost small" onClick={onBack}>← Danh sách bài</button>
      </div>
      {lesson.description && <p className="mut">{lesson.description}</p>}
      <div className="progress" style={{ margin: "10px 0 4px" }}>
        <div style={{ width: (questions.length ? (answeredCount / questions.length) * 100 : 100) + "%" }} />
      </div>
      <p className="mut" style={{ margin: 0 }}>Đã trả lời {answeredCount}/{questions.length} câu hỏi dừng
        {questions.length > 0 && <> · Mốc dừng: {questions.map((q: Any) => fmtTime(q.at_seconds)).join(" · ")}</>}</p>
    </div>

    {!started ? (
      <div className="card" style={{ textAlign: "center" }}>
        <div style={{ fontSize: 56 }}>⏸️</div>
        <h2>Dừng 10 giây trước khi xem</h2>
        <p className="mut">Hít vào chậm… thở ra chậm… Em xem video này để làm gì? Khi đã sẵn sàng, bấm bắt đầu.
          Video sẽ tự dừng ở từng mốc để em trả lời câu hỏi.</p>
        <div className="rowflex" style={{ justifyContent: "center" }}>
          <button disabled={busy} onClick={() => start(false)}>
            {answeredCount > 0 && !allAnswered ? "▶️ Làm tiếp" : "▶️ Bắt đầu xem"}</button>
          {answeredCount > 0 && <button className="ghost" disabled={busy} onClick={() => start(true)}>↺ Làm lại từ đầu</button>}
        </div>
      </div>
    ) : (<>
      <div className="card">
        <div className="playerbox">
          {ytId
            ? <div ref={mountRef} style={{ width: "100%", height: "100%" }} />
            : <video ref={videoRef} src={lesson.video_url} controls playsInline autoPlay
                onTimeUpdate={(e) => checkTime((e.target as HTMLVideoElement).currentTime)}
                onEnded={() => { endedRef.current = true; const q = nextQuestion(); if (q) trigger(q); else finish(); }} />}
        </div>
        {!ytId && <p className="mut">Nếu video không phát, link video có thể chưa đúng dạng YouTube hoặc file mp4 trực tiếp — em báo thầy/cô nhé.</p>}
      </div>

      {currentQ && (
        <div className="card qoverlay">
          <h2>⏸️ Video dừng lại — em trả lời câu này nhé</h2>
          <p className="mut">Mốc {fmtTime(currentQ.at_seconds)} · {Number(currentQ.points)} điểm</p>
          <p style={{ fontSize: 16, fontWeight: 600 }}>{currentQ.prompt}</p>
          {(currentQ.options || []).map((opt: string, i: number) => {
            let cls = "optbtn";
            if (feedback) {
              if (i === feedback.correctIndex) cls += " right";
              else if (i === chosen) cls += " wrong";
            } else if (i === chosen) cls += " sel";
            return (
              <button key={i} className={cls} disabled={!!feedback || busy} onClick={() => setChosen(i)}>
                <b>{"ABCD"[i]}.</b> {opt}
              </button>
            );
          })}
          {!feedback
            ? <button className="bigbtn" disabled={chosen === null || busy} onClick={submit}>Trả lời</button>
            : (<>
                <div className={"expl" + (feedback.isCorrect ? "" : " bad")}>
                  {feedback.isCorrect ? "✅ Đúng rồi, giỏi lắm!" : `🌱 Chưa đúng. Đáp án đúng là ${"ABCD"[feedback.correctIndex]}.`}
                  {feedback.explanation && <div style={{ marginTop: 4 }}>{feedback.explanation}</div>}
                </div>
                <button className="bigbtn" style={{ marginTop: 10 }} onClick={continueWatch}>
                  {allAnswered ? "Xem kết quả →" : "▶️ Tiếp tục xem"}</button>
              </>)}
        </div>
      )}

      {result ? (
        <div className="card hero" style={{ textAlign: "center" }}>
          <div style={{ fontSize: 56 }}>🌳</div>
          <h2>Em đã hoàn thành bài!</h2>
          <p>Đúng {result.correct}/{result.total} câu · {Number(result.score)}/{Number(result.maxScore)} điểm.
            Kết quả đã được lưu cho thầy/cô.</p>
          <button className="ghost" onClick={onBack}>← Về danh sách bài</button>
        </div>
      ) : allAnswered && !currentQ && (
        <div className="card" style={{ textAlign: "center" }}>
          <h2>🎉 Em đã trả lời hết câu hỏi!</h2>
          <p className="mut">Xem nốt phần cuối video (nếu còn), rồi bấm hoàn thành để lưu kết quả.</p>
          <button disabled={busy} onClick={finish}>✅ Hoàn thành bài</button>
        </div>
      )}
    </>)}
  </>);
}

/* ================= GIÁO VIÊN ================= */
function Admin({ data, reload, showToast }: any) {
  const [tab, setTab] = useState("lessons");
  const act = async (body: Any, msg?: string) => {
    try { const r = await api("/api/action", body); if (msg) showToast(msg); await reload(); return r; }
    catch (e) { showToast(e instanceof Error ? e.message : "Có lỗi."); throw e; }
  };
  const tabs = [
    ["lessons", "🎬 Bài học & câu hỏi"], ["classes", "👥 Lớp & học sinh"],
    ["assign", "📌 Giao bài"], ["stats", "📊 Thống kê"],
  ];
  return (<>
    <div className="grid" style={{ marginBottom: 14 }}>
      <div className="stat"><b>{(data.lessons || []).length}</b><span>Bài video</span></div>
      <div className="stat"><b>{(data.classes || []).length}</b><span>Lớp</span></div>
      <div className="stat"><b>{(data.students || []).length}</b><span>Học sinh</span></div>
      <div className="stat"><b>{(data.attempts || []).filter((a: Any) => a.status === "done").length}</b><span>Lượt hoàn thành</span></div>
    </div>
    <div className="tabs">
      {tabs.map(([k, label]) => (
        <button key={k} data-t={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{label}</button>
      ))}
    </div>
    {tab === "lessons" && <LessonsTab data={data} act={act} showToast={showToast} />}
    {tab === "classes" && <ClassesTab data={data} act={act} showToast={showToast} />}
    {tab === "assign" && <AssignTab data={data} act={act} />}
    {tab === "stats" && <StatsTab data={data} act={act} />}
  </>);
}

function LessonsTab({ data, act, showToast }: any) {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [desc, setDesc] = useState("");
  const [selId, setSelId] = useState<number | null>(null);
  const [edit, setEdit] = useState<Any>({});
  const [qs, setQs] = useState<Any[]>([]);
  const lessons: Any[] = data.lessons || [];

  const openLesson = (l: Any) => {
    setSelId(l.id);
    setEdit({ title: l.title, videoUrl: l.video_url, description: l.description || "" });
    setQs((data.questions || []).filter((q: Any) => q.lesson_id === l.id).map((q: Any) => ({
      at: fmtTime(q.at_seconds), prompt: q.prompt,
      options: [...(q.options || []), "", "", "", ""].slice(0, 4),
      correctIndex: q.correct_index, explanation: q.explanation || "", points: q.points,
    })));
  };
  const create = async () => {
    if (!title.trim() || !url.trim()) { showToast("Nhập tên bài và link video."); return; }
    await act({ action: "createLesson", title, videoUrl: url, description: desc }, "Đã tạo bài. Bấm vào bài để thêm câu hỏi dừng.");
    setTitle(""); setUrl(""); setDesc("");
  };
  const saveQuestions = async () => {
    const questions = qs.map((q) => ({
      atSeconds: parseTime(q.at), prompt: q.prompt,
      options: q.options.map((o: string) => o.trim()).filter(Boolean),
      correctIndex: Number(q.correctIndex), explanation: q.explanation, points: Number(q.points) || 1,
    }));
    const bad = questions.find((q) => !q.prompt.trim() || q.options.length < 2 || q.correctIndex >= q.options.length);
    if (bad) { showToast("Có câu chưa đủ nội dung / phương án / đáp án đúng. Kiểm tra lại."); return; }
    await act({ action: "saveQuestions", lessonId: selId, questions }, `Đã lưu ${questions.length} câu hỏi dừng.`);
  };

  return (<>
    <div className="card">
      <h2>➕ Tạo bài video mới</h2>
      <label>Tên bài:</label>
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ví dụ: Bài 1 — Dừng 10 giây trước khi xem" />
      <label>Link video (YouTube hoặc file mp4 trực tiếp):</label>
      <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=..." />
      <label>Mô tả ngắn (không bắt buộc):</label>
      <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Học sinh cần chú ý điều gì khi xem?" />
      <button onClick={create}>Tạo bài</button>
      <p className="mut">Link YouTube (watch / youtu.be / shorts) và link file .mp4 trực tiếp dừng đúng mốc được.
        Link Google Drive xem trước không điều khiển được mốc dừng nên không dùng cho bài có câu hỏi.</p>
    </div>
    <div className="card">
      <h2>🎬 Các bài đã tạo ({lessons.length})</h2>
      {!lessons.length && <p className="mut">Chưa có bài nào.</p>}
      {lessons.map((l) => {
        const count = (data.questions || []).filter((q: Any) => q.lesson_id === l.id).length;
        const assigned = (data.assignments || []).filter((a: Any) => a.lesson_id === l.id).length;
        return (
          <div className="lessoncard q" key={l.id}>
            <div><b>{l.title}</b>
              <div className="mut">{count} câu hỏi dừng · đã giao {assigned} lớp</div></div>
            <div className="rowflex">
              <button className="small" onClick={() => openLesson(l)}>✏️ Sửa bài & câu hỏi</button>
              <button className="small danger" onClick={() => {
                if (confirm(`Xoá bài “${l.title}”? Câu hỏi, bài giao và kết quả của bài này cũng bị xoá.`))
                  act({ action: "deleteLesson", id: l.id }, "Đã xoá bài.");
              }}>Xoá</button>
            </div>
          </div>
        );
      })}
    </div>
    {selId && (
      <div className="card">
        <h2>✏️ Sửa bài & câu hỏi dừng</h2>
        <label>Tên bài:</label>
        <input value={edit.title || ""} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
        <label>Link video:</label>
        <input value={edit.videoUrl || ""} onChange={(e) => setEdit({ ...edit, videoUrl: e.target.value })} />
        <label>Mô tả ngắn:</label>
        <input value={edit.description || ""} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
        <button className="ghost" onClick={() => act({ action: "updateLesson", id: selId, ...edit }, "Đã lưu thông tin bài.")}>Lưu thông tin bài</button>

        <h3>⏸️ Câu hỏi dừng theo mốc thời gian</h3>
        <p className="mut">Mốc ghi dạng phút:giây (ví dụ 1:30). Tới mốc, video tự dừng, học sinh trả lời xong mới xem tiếp.
          Câu hỏi nên hỏi đúng phần vừa xem. Để trống phương án thừa (ít nhất 2 phương án).</p>
        {qs.map((q, i) => (
          <div className="qedit" key={i}>
            <div className="rowflex" style={{ justifyContent: "space-between" }}>
              <b>Câu {i + 1}</b>
              <button className="small danger" onClick={() => setQs(qs.filter((_, j) => j !== i))}>Xoá câu</button>
            </div>
            <div className="cols3">
              <div><label>Mốc dừng (phút:giây):</label>
                <input value={q.at} onChange={(e) => setQs(qs.map((x, j) => j === i ? { ...x, at: e.target.value } : x))} placeholder="0:45" /></div>
              <div><label>Đáp án đúng:</label>
                <select value={q.correctIndex} onChange={(e) => setQs(qs.map((x, j) => j === i ? { ...x, correctIndex: Number(e.target.value) } : x))}>
                  {[0, 1, 2, 3].map((k) => <option key={k} value={k}>{"ABCD"[k]}</option>)}
                </select></div>
              <div><label>Điểm:</label>
                <input type="number" min="0" step="0.25" value={q.points}
                  onChange={(e) => setQs(qs.map((x, j) => j === i ? { ...x, points: e.target.value } : x))} /></div>
            </div>
            <label>Nội dung câu hỏi:</label>
            <textarea rows={2} value={q.prompt}
              onChange={(e) => setQs(qs.map((x, j) => j === i ? { ...x, prompt: e.target.value } : x))} />
            <div className="cols2">
              {[0, 1, 2, 3].map((k) => (
                <div key={k}><label>Phương án {"ABCD"[k]}:</label>
                  <input value={q.options[k] || ""}
                    onChange={(e) => setQs(qs.map((x, j) => j === i
                      ? { ...x, options: x.options.map((o: string, m: number) => m === k ? e.target.value : o) } : x))} /></div>
              ))}
            </div>
            <label>Giải thích sau khi trả lời (không bắt buộc):</label>
            <input value={q.explanation}
              onChange={(e) => setQs(qs.map((x, j) => j === i ? { ...x, explanation: e.target.value } : x))} />
          </div>
        ))}
        <div className="rowflex">
          <button className="ghost" onClick={() => setQs([...qs, {
            at: "0:30", prompt: "", options: ["", "", "", ""], correctIndex: 0, explanation: "", points: 1,
          }])}>➕ Thêm câu hỏi</button>
          <button onClick={saveQuestions}>💾 Lưu tất cả câu hỏi</button>
        </div>
      </div>
    )}
  </>);
}

function ClassesTab({ data, act, showToast }: any) {
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [selId, setSelId] = useState<number | null>(null);
  const [newPin, setNewPin] = useState("");
  const [paste, setPaste] = useState("");
  const [replace, setReplace] = useState(false);
  const classes: Any[] = data.classes || [];
  const students: Any[] = (data.students || []).filter((s: Any) => s.class_id === selId);
  const preview = useMemo(() => parseRoster(paste), [paste]);

  const importList = async (list: { name: string; code: string }[]) => {
    if (!selId) { showToast("Chọn lớp trước."); return; }
    if (!list.length) { showToast("Chưa đọc được tên học sinh nào."); return; }
    const r = await act({ action: "importStudents", classId: selId, students: list, replace });
    showToast(`Đã nhập ${r.added} học sinh${r.skipped ? `, bỏ qua ${r.skipped} tên trùng` : ""}.`);
    setPaste("");
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (/\.(xlsx|xls)$/i.test(f.name)) {
      showToast("File Excel: mở file, bôi đen cột họ tên rồi dán vào ô bên dưới; hoặc Lưu thành CSV rồi chọn lại.");
      return;
    }
    const text = await f.text();
    importList(parseRoster(text));
  };

  return (<>
    <div className="card">
      <h2>➕ Tạo lớp & đặt PIN</h2>
      <div className="cols2">
        <div><label>Tên lớp:</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ví dụ: 12A3" /></div>
        <div><label>PIN của lớp (ít nhất 4 số, mỗi lớp một PIN khác nhau):</label>
          <input value={pin} onChange={(e) => setPin(e.target.value)} inputMode="numeric" placeholder="Ví dụ: 1203" /></div>
      </div>
      <button onClick={async () => {
        if (!name.trim() || pin.trim().length < 4) { showToast("Nhập tên lớp và PIN ít nhất 4 số."); return; }
        await act({ action: "createClass", name: name.trim(), pin: pin.trim() }, `Đã tạo lớp ${name.trim()}. Báo PIN cho học sinh của lớp.`);
        setName(""); setPin("");
      }}>Tạo lớp</button>
      <p className="mut">Học sinh nhập PIN là vào đúng lớp của mình rồi chọn tên. PIN không hiện lại được — quên thì đặt PIN mới ở dưới.</p>
    </div>
    <div className="card">
      <h2>👥 Các lớp ({classes.length})</h2>
      {!classes.length && <p className="mut">Chưa có lớp nào.</p>}
      <div className="rowflex">
        {classes.map((c) => (
          <button key={c.id} className={selId === c.id ? "" : "ghost"} onClick={() => setSelId(c.id)}>
            {c.name} ({(data.students || []).filter((s: Any) => s.class_id === c.id).length} HS)
          </button>
        ))}
      </div>
      {selId && (<>
        <h3>Lớp {classes.find((c) => c.id === selId)?.name}</h3>
        <div className="rowflex">
          <input style={{ maxWidth: 220, margin: 0 }} value={newPin} onChange={(e) => setNewPin(e.target.value)}
            inputMode="numeric" placeholder="PIN mới" />
          <button className="ghost small" onClick={() => act({ action: "changePin", classId: selId, pin: newPin.trim() }, "Đã đổi PIN lớp.")}>Đổi PIN</button>
          <button className="danger small" onClick={() => {
            if (confirm("Xoá lớp này? Học sinh, bài giao và kết quả của lớp cũng bị xoá."))
              act({ action: "deleteClass", id: selId }, "Đã xoá lớp.").then(() => setSelId(null));
          }}>Xoá lớp</button>
        </div>
        <h3>📥 Nhập danh sách học sinh</h3>
        <p className="mut">Cách 1: dán danh sách (mỗi em một dòng; dán thẳng cột họ tên từ Excel cũng được, có cột STT phía trước vẫn đọc đúng).
          Cách 2: chọn file .csv / .txt. File Excel .xlsx thì mở ra bôi đen cột họ tên rồi dán, hoặc lưu thành CSV.</p>
        <textarea rows={6} value={paste} onChange={(e) => setPaste(e.target.value)}
          placeholder={"Nguyễn Văn A\nTrần Thị B\nLê Văn C"} />
        <div className="rowflex">
          <button disabled={!preview.length} onClick={() => importList(preview)}>
            Nhập {preview.length ? preview.length + " " : ""}học sinh đã dán</button>
          <label className="ghost" style={{ border: "1.5px solid var(--teal)", borderRadius: 12, padding: "9px 14px", cursor: "pointer", color: "var(--teal)" }}>
            📂 Chọn file CSV/TXT
            <input type="file" accept=".csv,.txt" style={{ display: "none" }} onChange={(e) => onFile(e.target.files?.[0])} />
          </label>
          <label style={{ fontWeight: 400 }}>
            <input type="checkbox" style={{ width: "auto", marginRight: 6 }} checked={replace}
              onChange={(e) => setReplace(e.target.checked)} />
            Thay toàn bộ danh sách cũ (xoá kết quả của học sinh cũ)
          </label>
        </div>
        <h3>Danh sách lớp ({students.length} học sinh)</h3>
        <div className="tblwrap"><table>
          <thead><tr><th>STT</th><th>Họ và tên</th><th>Mã HS</th><th></th></tr></thead>
          <tbody>{students.map((s, i) => (
            <tr key={s.id}><td>{i + 1}</td><td>{s.name}</td><td>{s.code || ""}</td>
              <td><button className="small danger" onClick={() => {
                if (confirm(`Xoá ${s.name} khỏi lớp? Kết quả của em này cũng bị xoá.`))
                  act({ action: "deleteStudent", id: s.id }, "Đã xoá học sinh.");
              }}>Xoá</button></td></tr>
          ))}</tbody>
        </table></div>
      </>)}
    </div>
  </>);
}

function AssignTab({ data, act }: any) {
  const [lessonId, setLessonId] = useState("");
  const [checked, setChecked] = useState<Any>({});
  const lessons: Any[] = data.lessons || [];
  const classes: Any[] = data.classes || [];
  const assignments: Any[] = data.assignments || [];
  const lessonName = (id: number) => lessons.find((l) => l.id === id)?.title || "";
  const className = (id: number) => classes.find((c) => c.id === id)?.name || "";

  return (<>
    <div className="card">
      <h2>📌 Giao bài cho lớp</h2>
      <label>1. Chọn bài:</label>
      <select value={lessonId} onChange={(e) => setLessonId(e.target.value)}>
        <option value="">— Chọn bài —</option>
        {lessons.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
      </select>
      <label>2. Tick các lớp được giao (giao nhiều lớp một lần):</label>
      <div className="rowflex" style={{ margin: "6px 0 12px" }}>
        {classes.map((c) => {
          const already = assignments.some((a) => a.lesson_id === Number(lessonId) && a.class_id === c.id);
          return (
            <label key={c.id} style={{ fontWeight: 400, border: "1.5px solid var(--line)", borderRadius: 12, padding: "8px 12px" }}>
              <input type="checkbox" style={{ width: "auto", marginRight: 6 }} disabled={already}
                checked={already || !!checked[c.id]}
                onChange={(e) => setChecked({ ...checked, [c.id]: e.target.checked })} />
              {c.name}{already ? " (đã giao)" : ""}
            </label>
          );
        })}
        {!classes.length && <span className="mut">Chưa có lớp nào — tạo lớp ở tab Lớp & học sinh trước.</span>}
      </div>
      <button disabled={!lessonId || !Object.values(checked).some(Boolean)} onClick={async () => {
        for (const c of classes) if (checked[c.id])
          await act({ action: "assign", lessonId: Number(lessonId), classId: c.id });
        setChecked({});
      }}>📌 Giao bài cho các lớp đã tick</button>
    </div>
    <div className="card">
      <h2>Bài đã giao ({assignments.length})</h2>
      <div className="tblwrap"><table>
        <thead><tr><th>Bài học</th><th>Lớp</th><th>Đã hoàn thành</th><th></th></tr></thead>
        <tbody>{assignments.map((a) => {
          const total = (data.students || []).filter((s: Any) => s.class_id === a.class_id).length;
          const done = (data.attempts || []).filter((x: Any) => x.assignment_id === a.id && x.status === "done").length;
          return (<tr key={a.id}><td>{lessonName(a.lesson_id)}</td><td>{className(a.class_id)}</td>
            <td>{done}/{total} học sinh</td>
            <td><button className="small danger" onClick={() => {
              if (confirm("Thu hồi bài giao này? Kết quả đã lưu của lớp cho bài này cũng bị xoá."))
                act({ action: "unassign", id: a.id }, "Đã thu hồi bài giao.");
            }}>Thu hồi</button></td></tr>);
        })}</tbody>
      </table></div>
    </div>
  </>);
}

function StatsTab({ data, act }: any) {
  const [lessonId, setLessonId] = useState("");
  const [classId, setClassId] = useState("");
  const lessons: Any[] = data.lessons || [];
  const classes: Any[] = data.classes || [];
  const assignments: Any[] = (data.assignments || []).filter((a: Any) =>
    (!lessonId || a.lesson_id === Number(lessonId)) && (!classId || a.class_id === Number(classId)));
  const asgIds = new Set(assignments.map((a) => a.id));
  const attempts: Any[] = (data.attempts || []).filter((a: Any) => asgIds.has(a.assignment_id));
  const done = attempts.filter((a) => a.status === "done");
  const expected = assignments.reduce((sum, a) =>
    sum + (data.students || []).filter((s: Any) => s.class_id === a.class_id).length, 0);
  const avgScore = done.length ? done.reduce((s, a) => s + Number(a.score), 0) / done.length : 0;
  const avgWatch = done.length ? done.reduce((s, a) => s + Number(a.watch_seconds), 0) / done.length : 0;
  const studentName = (id: number) => (data.students || []).find((s: Any) => s.id === id)?.name || "";
  const lessonTitle = (asgId: number) => {
    const a = (data.assignments || []).find((x: Any) => x.id === asgId);
    return lessons.find((l) => l.id === a?.lesson_id)?.title || "";
  };
  const classOf = (asgId: number) => {
    const a = (data.assignments || []).find((x: Any) => x.id === asgId);
    return classes.find((c) => c.id === a?.class_id)?.name || "";
  };
  const questions: Any[] = (data.questions || []).filter((q: Any) => !lessonId || q.lesson_id === Number(lessonId));
  const attemptIds = new Set(attempts.map((a) => a.id));
  const answers: Any[] = (data.answers || []).filter((a: Any) => attemptIds.has(a.attempt_id));
  const exportUrl = (type: string) =>
    `/api/export?type=${type}&lessonId=${lessonId || 0}&classId=${classId || 0}`;

  return (<>
    <div className="card">
      <h2>📊 Thống kê kết quả</h2>
      <div className="cols2">
        <div><label>Bài học:</label>
          <select value={lessonId} onChange={(e) => setLessonId(e.target.value)}>
            <option value="">— Tất cả bài —</option>
            {lessons.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
          </select></div>
        <div><label>Lớp:</label>
          <select value={classId} onChange={(e) => setClassId(e.target.value)}>
            <option value="">— Tất cả lớp —</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></div>
      </div>
      <div className="grid">
        <div className="stat"><b>{done.length}/{expected}</b><span>Đã hoàn thành</span></div>
        <div className="stat"><b>{avgScore.toFixed(2).replace(".", ",")}</b><span>Điểm trung bình</span></div>
        <div className="stat"><b>{fmtTime(avgWatch)}</b><span>Thời gian xem TB</span></div>
        <div className="stat"><b>{attempts.filter((a) => a.status === "doing").length}</b><span>Đang làm dở</span></div>
      </div>
      <div className="rowflex" style={{ marginTop: 12 }}>
        <a href={exportUrl("summary")}><button>⬇️ Xuất Excel CSV — kết quả từng em</button></a>
        <a href={exportUrl("answers")}><button className="ghost">⬇️ Xuất Excel CSV — từng câu trả lời</button></a>
      </div>
      <p className="mut">File CSV mở bằng Excel (đã có dấu tiếng Việt). Bộ lọc bài/lớp ở trên áp dụng cho cả file xuất.</p>
    </div>

    <div className="card">
      <h2>Kết quả từng học sinh ({attempts.length} lượt)</h2>
      <div className="tblwrap"><table>
        <thead><tr><th>Lớp</th><th>Họ và tên</th><th>Bài</th><th>Trạng thái</th><th>Điểm</th>
          <th>Câu đúng</th><th>Thời gian xem</th><th>Hoàn thành lúc</th><th></th></tr></thead>
        <tbody>{attempts.map((a) => (
          <tr key={a.id}>
            <td>{classOf(a.assignment_id)}</td><td>{studentName(a.student_id)}</td>
            <td>{lessonTitle(a.assignment_id)}</td>
            <td>{a.status === "done"
              ? <span className="badge b-safe">Đã hoàn thành</span>
              : <span className="badge b-warn">Đang làm</span>}</td>
            <td>{Number(a.score)}/{Number(a.max_score)}</td>
            <td>{a.correct_count}/{a.total_questions}</td>
            <td>{fmtTime(a.watch_seconds)}</td>
            <td>{a.finished_at ? new Date(a.finished_at).toLocaleString("vi-VN") : "—"}</td>
            <td><button className="small ghost" onClick={() => {
              if (confirm(`Xoá kết quả của ${studentName(a.student_id)} để em làm lại từ đầu?`))
                act({ action: "resetAttempt", id: a.id }, "Đã xoá kết quả, em vào làm lại được.");
            }}>Cho làm lại</button></td>
          </tr>
        ))}</tbody>
      </table></div>
      {!attempts.length && <p className="mut">Chưa có học sinh nào làm bài theo bộ lọc này.</p>}
    </div>

    <div className="card">
      <h2>Thống kê từng câu hỏi</h2>
      <div className="tblwrap"><table>
        <thead><tr><th>Mốc</th><th>Câu hỏi</th><th>Đã trả lời</th><th>% đúng</th><th>Chọn A/B/C/D</th></tr></thead>
        <tbody>{questions.map((q) => {
          const qa = answers.filter((a) => a.question_id === q.id);
          const right = qa.filter((a) => a.is_correct).length;
          const dist = [0, 1, 2, 3].map((k) => qa.filter((a) => a.chosen_index === k).length);
          return (<tr key={q.id}>
            <td>{fmtTime(q.at_seconds)}</td>
            <td>{q.prompt}<div className="mut">Đáp án đúng: {"ABCD"[q.correct_index]}. {(q.options || [])[q.correct_index] || ""}</div></td>
            <td>{qa.length}</td>
            <td>{qa.length ? Math.round((right / qa.length) * 100) + "%" : "—"}</td>
            <td>{dist.join(" / ")}</td>
          </tr>);
        })}</tbody>
      </table></div>
      {!questions.length && <p className="mut">Bài chưa có câu hỏi dừng nào.</p>}
    </div>
  </>);
}
