import { readFile } from "fs/promises";
import path from "path";
import { getMindfulState } from "@/lib/mindful";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Script đồng bộ chạy phía sau, không thêm/sửa bất kỳ nội dung giao diện nào
// của bản gốc. Mọi hành động học sinh ở nhà đều qua save() của bản gốc nên
// được gửi lên Neon; riêng lựa chọn tình huống tương tác (bản gốc chỉ hiện
// nhận xét, không lưu) và sự kiện đăng nhập/bắt đầu Dừng 10 giây/Đổi 15 phút
// được ghi thêm vào dữ liệu phía sau để giáo viên xem được.
const SYNC_SCRIPT = `<script>
(function(){
  var actor=null, timer=null, dirty=false, sending=false, warned=false;
  try{ actor=JSON.parse(sessionStorage.getItem('ms_neon_actor')||'null'); }catch(e){}
  function banks(){
    var out={};
    try{ out.QUIZ=QUIZ; }catch(e){}
    try{ out.QUIZ_POST=QUIZ_POST; }catch(e){}
    try{ out.SAS_ITEMS=SAS_ITEMS; }catch(e){}
    try{ out.EFFECT_ITEMS=EFFECT_ITEMS; }catch(e){}
    try{ out.PROGRESS_ITEMS=PROGRESS_ITEMS; }catch(e){}
    try{ out.SCENARIOS=SCENARIOS; }catch(e){}
    try{ out.SCENARIOS_POST=SCENARIOS_POST; }catch(e){}
    return out;
  }
  function payload(){
    return JSON.stringify({ actor:actor, state:DB, questionBanks:banks(),
      baseVersion:window.__MS_NEON_VERSION__||0 });
  }
  function markDirty(on){
    try{
      if(on) localStorage.setItem('ms_neon_dirty','1');
      else localStorage.removeItem('ms_neon_dirty');
    }catch(e){}
  }
  function send(beacon){
    if(!actor || typeof DB==='undefined') return;
    var body=payload();
    // sendBeacon/keepalive bị giới hạn khoảng 64KB: dữ liệu lớn phải gửi
    // bằng fetch thường, nếu không đồng bộ sẽ lỗi khi lớp đông, nhật ký nhiều.
    var small=body.length<60000;
    if(beacon && small && navigator.sendBeacon){
      if(navigator.sendBeacon('/api/mindful-sync',
        new Blob([body],{type:'application/json'}))){ dirty=false; markDirty(false); }
      return;
    }
    if(sending){ dirty=true; markDirty(true); return; }
    dirty=false;
    sending=true;
    fetch('/api/mindful-sync',{method:'POST',
      headers:{'Content-Type':'application/json'}, body:body, keepalive:small})
      .then(function(r){ return r.json().then(function(j){
        if(!r.ok || !j.ok) throw new Error((j&&j.error)||'sync');
        window.__MS_NEON_VERSION__=j.version; warned=false;
        if(!dirty) markDirty(false);
      });})
      .catch(function(){
        dirty=true; markDirty(true);
        if(!warned && typeof toast==='function'){
          warned=true;
          toast('Chưa đồng bộ được lên Neon — dữ liệu vẫn lưu trên máy này, hệ thống sẽ thử lại.');
        }
        setTimeout(function(){ if(dirty) send(false); },5000);
      })
      .finally(function(){ sending=false; if(dirty) queue(); });
  }
  function queue(){
    dirty=true; markDirty(true);
    if(!actor) return;
    clearTimeout(timer);
    timer=setTimeout(function(){ send(false); },700);
  }
  window.__msQueueSync=queue;
  window.__msSyncNow=function(){ clearTimeout(timer); send(false); };
  function setActor(next){
    actor=next;
    try{ sessionStorage.setItem('ms_neon_actor',JSON.stringify(actor)); }catch(e){}
    queue();
  }
  function recordEvent(kind){
    try{
      if(typeof cur==='undefined' || !cur || typeof DB==='undefined') return;
      if(!Array.isArray(DB.actionEvents)) DB.actionEvents=[];
      DB.actionEvents.push({ id:Date.now()+'-'+kind, anon:cur.anon, kind:kind,
        date:(typeof todayStr==='function'?todayStr():''),
        at:new Date().toISOString() });
      var mine=DB.actionEvents.filter(function(r){ return r.anon===cur.anon; });
      if(mine.length>200){
        var drop={};
        mine.slice(0,mine.length-200).forEach(function(r){ drop[r.id]=1; });
        DB.actionEvents=DB.actionEvents.filter(function(r){ return !drop[r.id]; });
      }
      save();
    }catch(e){}
  }
  function recordScenario(phase,index,choice,best){
    try{
      if(typeof cur==='undefined' || !cur || typeof DB==='undefined') return;
      if(!Array.isArray(DB.scenarioChoices)) DB.scenarioChoices=[];
      var id=cur.anon+'-'+phase+'-'+index;
      DB.scenarioChoices=DB.scenarioChoices.filter(function(r){ return r.id!==id; });
      DB.scenarioChoices.push({ id:id, anon:cur.anon, phase:phase, index:index,
        choice:choice, best:best, correct:choice===best,
        date:(typeof todayStr==='function'?todayStr():''),
        at:new Date().toISOString() });
      save();
    }catch(e){}
  }
  var originalStudentLogin=studentLogin;
  studentLogin=function(){
    var anon=document.getElementById('gStudent').value;
    var pin=document.getElementById('gPin').value.trim();
    originalStudentLogin();
    if(typeof cur!=='undefined' && cur && cur.anon===anon){
      setActor({type:'student',anon:anon,pin:pin});
      recordEvent('login');
    }
  };
  var originalTeacherLogin=teacherLogin;
  teacherLogin=function(){
    var password=document.getElementById('gPass').value;
    originalTeacherLogin();
    if(!document.getElementById('teacherApp').classList.contains('hidden'))
      setActor({type:'teacher',password:password});
  };
  var originalLogout=logout;
  logout=function(){
    if(actor && dirty) send(true);
    actor=null;
    try{ sessionStorage.removeItem('ms_neon_actor'); }catch(e){}
    originalLogout();
  };
  if(typeof checkScenario==='function'){
    var originalCheckScenario=checkScenario;
    checkScenario=function(i){
      originalCheckScenario(i);
      var sel=document.querySelector('input[name="sc'+i+'"]:checked');
      if(sel) recordScenario('pre',i,parseInt(sel.value,10),SCENARIOS[i].best);
    };
  }
  if(typeof checkScenarioPost==='function'){
    var originalCheckScenarioPost=checkScenarioPost;
    checkScenarioPost=function(i){
      originalCheckScenarioPost(i);
      var sel=document.querySelector('input[name="scp'+i+'"]:checked');
      if(sel) recordScenario('post',i,parseInt(sel.value,10),SCENARIOS_POST[i].best);
    };
  }
  if(typeof startPause==='function'){
    var originalStartPause=startPause;
    startPause=function(){ originalStartPause(); recordEvent('pause-start'); };
  }
  if(typeof startSwap==='function'){
    var originalStartSwap=startSwap;
    startSwap=function(){ originalStartSwap(); recordEvent('swap-start'); };
  }
  // Giáo viên đang mở trang: 30 giây kéo một lần dữ liệu mới nhất từ Neon
  // và vẽ lại đúng tab đang xem, để thấy hành động học sinh vừa lưu ở nhà
  // mà không phải tải lại trang. Đang gõ/chọn dở thì bỏ qua lượt đó.
  function pullForTeacher(){
    if(!actor || actor.type!=='teacher' || dirty || sending) return;
    if(document.visibilityState!=='visible') return;
    var el=document.activeElement;
    if(el && (el.tagName==='INPUT' || el.tagName==='TEXTAREA' || el.tagName==='SELECT')) return;
    if(document.getElementById('teacherApp').classList.contains('hidden')) return;
    fetch('/api/mindful-sync',{method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({ actor:actor, action:'pull', state:DB,
        baseVersion:window.__MS_NEON_VERSION__||0 })})
      .then(function(r){ return r.json(); })
      .then(function(j){
        if(!j || !j.ok || !j.state || dirty || sending) return;
        DB=j.state;
        window.__MS_NEON_VERSION__=j.version;
        try{ localStorage.setItem(LS_KEY,JSON.stringify(DB)); }catch(e){}
        try{
          if(typeof renderTeacherStudents==='function') renderTeacherStudents();
          if(typeof renderSummary==='function') renderSummary();
          if(typeof renderInbox==='function') renderInbox();
          if(typeof renderResearch==='function') renderResearch();
          var on=document.querySelector('#tTabs button.on');
          if(on && typeof tTab==='function') tTab(on.dataset.t);
        }catch(e){}
      })
      .catch(function(){});
  }
  setInterval(pullForTeacher,30000);
  document.addEventListener('visibilitychange',function(){
    if(document.visibilityState==='hidden' && dirty) send(true);
    if(document.visibilityState==='visible') pullForTeacher();
  });
  window.addEventListener('beforeunload',function(){ if(dirty) send(true); });
  window.addEventListener('online',function(){ if(dirty) send(false); });
  if(actor) queue();
})();
</script>`;

export async function GET() {
  const file = path.join(process.cwd(), "public", "mindful-screen-original.html");
  let html = await readFile(file, "utf8");

  let bootstrap = `<script>window.__MS_NEON_VERSION__=0;</script>`;
  try {
    const state = await getMindfulState();
    if (state) {
      const json = JSON.stringify(state.data).replace(/</g, "\\u003c");
      // Máy này còn dữ liệu chưa đồng bộ (mất mạng lần trước) thì giữ nguyên
      // dữ liệu trên máy để gửi lên sau khi đăng nhập, không ghi đè mất.
      bootstrap = `<script>window.__MS_NEON_VERSION__=${state.version};` +
        `try{if(!localStorage.getItem('ms_neon_dirty'))` +
        `localStorage.setItem('mindful_screen_demo_mh1',${JSON.stringify(json)});` +
        `}catch(e){}</script>`;
    }
  } catch {
    // DATABASE_URL chưa sẵn sàng: vẫn hiện đúng bản gốc, dữ liệu tạm lưu trên máy.
  }

  const firstScript = html.indexOf("<script>");
  if (firstScript >= 0) html = html.slice(0, firstScript) + bootstrap + html.slice(firstScript);

  html = html.replace(
    "function save(){ localStorage.setItem(LS_KEY, JSON.stringify(DB)); }",
    "function save(){ localStorage.setItem(LS_KEY, JSON.stringify(DB)); if(window.__msQueueSync)window.__msQueueSync(); }",
  );
  html = html.replace("</body>", SYNC_SCRIPT + "</body>");

  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
    },
  });
}
