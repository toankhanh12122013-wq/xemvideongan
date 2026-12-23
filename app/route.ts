import { readFile } from "fs/promises";
import path from "path";
import { getMindfulState } from "@/lib/mindful";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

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
  function send(beacon){
    if(!actor || typeof DB==='undefined') return;
    dirty=false;
    if(beacon && navigator.sendBeacon){
      navigator.sendBeacon('/api/mindful-sync',
        new Blob([payload()],{type:'application/json'}));
      return;
    }
    if(sending){ dirty=true; return; }
    sending=true;
    fetch('/api/mindful-sync',{method:'POST',
      headers:{'Content-Type':'application/json'}, body:payload(), keepalive:true})
      .then(function(r){ return r.json().then(function(j){
        if(!r.ok || !j.ok) throw new Error((j&&j.error)||'sync');
        window.__MS_NEON_VERSION__=j.version; warned=false;
      });})
      .catch(function(){
        dirty=true;
        if(!warned && typeof toast==='function'){
          warned=true;
          toast('Chưa đồng bộ được lên Neon — dữ liệu vẫn lưu trên máy này, hệ thống sẽ thử lại.');
        }
        setTimeout(function(){ if(dirty) send(false); },5000);
      })
      .finally(function(){ sending=false; if(dirty) queue(); });
  }
  function queue(){
    dirty=true;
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
  var originalStudentLogin=studentLogin;
  studentLogin=function(){
    var anon=document.getElementById('gStudent').value;
    var pin=document.getElementById('gPin').value.trim();
    originalStudentLogin();
    if(typeof cur!=='undefined' && cur && cur.anon===anon)
      setActor({type:'student',anon:anon,pin:pin});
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
  document.addEventListener('visibilitychange',function(){
    if(document.visibilityState==='hidden' && dirty) send(true);
  });
  window.addEventListener('beforeunload',function(){ if(dirty) send(true); });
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
      bootstrap = `<script>window.__MS_NEON_VERSION__=${state.version};` +
        `try{localStorage.setItem('mindful_screen_demo_mh1',${JSON.stringify(json)});}catch(e){}</script>`;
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
