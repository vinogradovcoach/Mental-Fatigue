// Executive Readiness Check — local-only prototype
// Stores sessions in localStorage, computes baseline from last 10 saved sessions.
// PVT-style task: random 2–10s foreperiod, tap when stimulus appears, 3 minutes.

const $ = (id) => document.getElementById(id);

const screens = {
  home: $("screenHome"),
  checkin: $("screenCheckin"),
  pvt: $("screenPvt"),
  results: $("screenResults"),
  history: $("screenHistory"),
};
// NASA‑TLX sliders live value display
const tlxSliders = [
  { id:"tlx_mental", val:"tlx_mental_val" },
  { id:"tlx_physical", val:"tlx_physical_val" },
  { id:"tlx_temporal", val:"tlx_temporal_val" },
  { id:"tlx_performance", val:"tlx_performance_val" },
  { id:"tlx_effort", val:"tlx_effort_val" },
  { id:"tlx_frustration", val:"tlx_frustration_val" },
];

tlxSliders.forEach(s=>{
  const el = document.getElementById(s.id);
  const out = document.getElementById(s.val);
  if(!el || !out) return;
  el.addEventListener("input", (e)=> out.textContent = e.target.value);
});


function show(name){
  Object.values(screens).forEach(s => s.classList.remove("active"));
  screens[name].classList.add("active");
}

document.querySelectorAll("[data-nav]").forEach(btn=>{
  btn.addEventListener("click", ()=> show(btn.getAttribute("data-nav")));
});


$("startBtn").addEventListener("click", ()=> show("checkin"));
$("viewHistoryBtn").addEventListener("click", ()=> { renderHistory(); show("history"); });
$("toPvtBtn").addEventListener("click", ()=> show("pvt"));

// PWA install prompt
let deferredPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
  $("installBtn").hidden = false;
});
$("installBtn").addEventListener("click", async () => {
  if(!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  $("installBtn").hidden = true;
});

// Register service worker
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch(()=>{});
  });
}

const STORAGE_KEY = "exec_readiness_sessions_v1";
const BASELINE_KEY = "exec_readiness_baseline_v1";

function setCircleVisible(visible){
  const c = document.getElementById("stimCircle");
  if(!c) return;
  c.classList.toggle("hidden", !visible);
}


function getSessions(){
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); }
  catch { return []; }
}

function setSessions(arr){
  localStorage.setItem(STORAGE_KEY, JSON.stringify(arr));
}

function median(arr){
  const a = arr.slice().sort((x,y)=>x-y);
  const n = a.length;
  if(n===0) return null;
  const mid = Math.floor(n/2);
  return (n%2===1) ? a[mid] : (a[mid-1]+a[mid])/2;
}

function mean(arr){
  if(!arr.length) return null;
  return arr.reduce((s,x)=>s+x,0)/arr.length;
}

function sd(arr){
  if(arr.length<2) return null;
  const m = mean(arr);
  const v = mean(arr.map(x => (x-m)**2));
  return Math.sqrt(v);
}

function computeBaseline(){
  const sessions = getSessions().slice(-10);

  const rtMed = sessions.map(s => s.pvt?.medianRT).filter(x=>Number.isFinite(x));
  const rtVar = sessions.map(s => s.pvt?.sdRT).filter(x=>Number.isFinite(x));
  const lapses = sessions.map(s => s.pvt?.lapses).filter(x=>Number.isFinite(x));

  const tlxTotals = sessions.map(s => tlxTotal(s.checkin?.tlx)).filter(x=>Number.isFinite(x));
  const temporal = sessions.map(s => s.checkin?.tlx?.temporal).filter(x=>Number.isFinite(x));
  const frustration = sessions.map(s => s.checkin?.tlx?.frustration).filter(x=>Number.isFinite(x));

  const baseline = {
    n: sessions.length,
    medianRT: mean(rtMed),
    sdRT: mean(rtVar),
    lapses: mean(lapses),
    tlxTotal: mean(tlxTotals),
    temporal: mean(temporal),
    frustration: mean(frustration),
    updatedAt: new Date().toISOString()
  };
  localStorage.setItem(BASELINE_KEY, JSON.stringify(baseline));
  return baseline;
}

function getBaseline(){
  try {
    const b = JSON.parse(localStorage.getItem(BASELINE_KEY) || "null");
    return b || computeBaseline();
  } catch {
    return computeBaseline();
  }
}

function fmt(ms){
  if(!Number.isFinite(ms)) return "—";
  return Math.round(ms) + " ms";
}

// ---------------- PVT task ----------------
let pvtRunning = false;
let pvtStartAt = 0;
let pvtEndAt = 0;
let foreTimer = null;
let tickTimer = null;
let stimulusOn = false;
let stimOnAt = 0;
let trials = 0;
let lapses = 0;
let rts = [];

function resetPvtUI(){
  $("timer").textContent = "3:00";
  $("trials").textContent = "0";
  $("lapses").textContent = "0";
  $("pvtState").textContent = "Press “Start test”";
  $("pvtTarget").classList.remove("ready","go");
  $("pvtTarget").disabled = true;
  setCircleVisible(false);
  $("startPvtBtn").disabled = false;
}

function stopPvt(){
  pvtRunning = false;
  stimulusOn = false;
  clearTimeout(foreTimer);
  clearInterval(tickTimer);
  foreTimer = null;
  tickTimer = null;
  $("pvtTarget").disabled = true;
  setCircleVisible(false);
  $("startPvtBtn").disabled = false;
}

function scheduleNextStimulus(){
  if(!pvtRunning) return;
  stimulusOn = false;
  $("pvtTarget").classList.remove("go");
  $("pvtTarget").classList.add("ready");
  $("pvtState").textContent = "Ждите…";
  setCircleVisible(false);
  $("pvtTarget").disabled = true;
  setCircleVisible(false);

  const delay = 2000 + Math.random()*8000; // 2–10s
  foreTimer = setTimeout(() => {
    if(!pvtRunning) return;
    stimulusOn = true;
    stimOnAt = performance.now();
    $("pvtTarget").classList.remove("ready");
    $("pvtTarget").classList.add("go");
    $("pvtState").textContent = "ЖМИ!";
    setCircleVisible(true);
    $("pvtTarget").disabled = false;
  }, delay);
}

function startPvt(){
  setCircleVisible(false);
  resetPvtState();
  pvtRunning = true;
  $("startPvtBtn").disabled = true;

  pvtStartAt = performance.now();
  pvtEndAt = pvtStartAt + 3*60*1000;

  tickTimer = setInterval(() => {
    const now = performance.now();
    const left = Math.max(0, pvtEndAt - now);
    const sec = Math.ceil(left/1000);
    const mm = Math.floor(sec/60);
    const ss = sec%60;
    $("timer").textContent = `${mm}:${String(ss).padStart(2,"0")}`;
    if(left<=0){
      finishPvt();
    }
  }, 200);

  scheduleNextStimulus();
}

function resetPvtState(){
  trials = 0; lapses = 0; rts = [];
  $("trials").textContent = "0";
  $("lapses").textContent = "0";
}

function finishPvt(){
  stopPvt();
  // go to results and compute
  currentSession.pvt = summarizePvt();
  computeAndRenderResults();
  show("results");
}

function summarizePvt(){
  const med = median(rts);
  const s = sd(rts);
  return {
    n: rts.length,
    medianRT: med,
    meanRT: mean(rts),
    sdRT: s,
    lapses,
    rts
  };
}

$("startPvtBtn").addEventListener("click", startPvt);
$("cancelPvtBtn").addEventListener("click", () => {
  stopPvt();
  resetPvtUI();
  show("checkin");
});

$("pvtTarget").addEventListener("click", () => {
  if(!pvtRunning || !stimulusOn) return;
  const rt = performance.now() - stimOnAt;
  trials += 1;
  $("trials").textContent = String(trials);

  rts.push(rt);
  if(rt >= 500) { lapses += 1; $("lapses").textContent = String(lapses); }

  // lock until next stimulus
  stimulusOn = false;
  $("pvtTarget").disabled = true;
  setCircleVisible(false);
  $("pvtState").textContent = "Записано";
  setCircleVisible(false);
  $("pvtTarget").classList.remove("go");
  $("pvtTarget").classList.add("ready");

  scheduleNextStimulus();
});

// ---------------- Results & scoring ----------------
let currentSession = null;

function makeSession(){
  return {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + "_" + Math.random().toString(16).slice(2),
    createdAt: new Date().toISOString(),
    checkin: {
      tlx: {
        mental: Number(document.getElementById("tlx_mental").value),
        physical: Number(document.getElementById("tlx_physical").value),
        temporal: Number(document.getElementById("tlx_temporal").value),
        performance: Number(document.getElementById("tlx_performance").value), // 0 плохо, 100 отлично
        effort: Number(document.getElementById("tlx_effort").value),
        frustration: Number(document.getElementById("tlx_frustration").value),
      }
    },
    pvt: null,
    flags: [],
    score: null
  };
}

function tlxTotal(tlx){
  if(!tlx) return null;
  const perfWorkload = 100 - tlx.performance;
  const vals = [tlx.mental, tlx.physical, tlx.temporal, perfWorkload, tlx.effort, tlx.frustration]
    .filter(v => Number.isFinite(v));
  if(!vals.length) return null;
  return vals.reduce((s,x)=>s+x,0)/vals.length;
}

function tlxDrivers(tlx){
  if(!tlx) return [];
  const perfWorkload = 100 - tlx.performance;
  const items = [
    ["Умственная загрузка", tlx.mental],
    ["Физическая нагрузка", tlx.physical],
    ["Давление времени", tlx.temporal],
    ["Низкая производительность (вклад в нагрузку)", perfWorkload],
    ["Уровень усилий, чтобы продолжать", tlx.effort],
    ["Разочарование/Раздражение", tlx.frustration],
  ].filter(x=>Number.isFinite(x[1]));
  items.sort((a,b)=>b[1]-a[1]);
  return items;
}

function zScore(x, m, s){
  if(!Number.isFinite(x) || !Number.isFinite(m) || !Number.isFinite(s) || s===0) return 0;
  return (x - m)/s;
}

function computeScore(session, baseline){
  const tlx = session.checkin?.tlx;
  const tlxTot = tlxTotal(tlx);

  const sdRTv = session.pvt?.sdRT;
  const laps = session.pvt?.lapses;

  const relVar = baseline.n>=3 ? zScore(sdRTv, baseline.sdRT, Math.max(1, baseline.sdRT*0.25)) : 0;
  const relLap = baseline.n>=3 ? zScore(laps, baseline.lapses, Math.max(1, baseline.lapses*0.8 + 1)) : 0;

  const tlx01 = Number.isFinite(tlxTot) ? (tlxTot/100) : 0.5;

  let risk = 0.60*tlx01 + 0.25*clamp01((relVar+2)/6) + 0.15*clamp01((relLap+2)/6);
  const score = Math.round(clamp01(risk)*100);

  const flags = [];
  if(Number.isFinite(tlxTot) && tlxTot>=70) flags.push("Высокая нагрузка по NASA‑TLX (≥70).");
  if(Number.isFinite(sdRTv) && sdRTv>=180) flags.push("Высокая вариативность реакции (нестабильное внимание).");
  if(Number.isFinite(laps) && laps>=3) flags.push("Много «провалов» (≥3 реакции ≥500 мс).");

  if(tlx){
    if(tlx.temporal>=75) flags.push("Сильное давление времени (≥75).");
    if(tlx.frustration>=75) flags.push("Высокое раздражение/разочарование (≥75).");
    if(tlx.effort>=75) flags.push("Очень высокий уровень усилий, чтобы продолжать (≥75).");
    if(tlx.mental>=75) flags.push("Очень высокая умственная загрузка (≥75).");
    if(tlx.performance<=35) flags.push("Низкая производительность (≤35).");
  }

  return {score, flags, tlxTot};
}

function clamp01(x){ return Math.max(0, Math.min(1, x)); }

function level(score){
  if(score < 35) return {name:"Green", cls:"ok", text:"Низкий риск сегодня"};
  if(score < 65) return {name:"Amber", cls:"warn", text:"Средний риск — используйте «ограничители»"};
  return {name:"Red", cls:"bad", text:"Высокий риск — отложите необратимые решения"};
}

function computeAndRenderResults(){
  const baseline = getBaseline();
  const out = computeScore(currentSession, baseline);
  currentSession.score = out.score;
  currentSession.flags = out.flags;

  const lv = level(out.score);
  const drivers = tlxDrivers(currentSession.checkin.tlx).slice(0,2);

  const dot = `<span class="dot ${lv.cls}"></span>`;
  const badge = `<div class="badge">${dot}<strong>${lv.text}</strong> <span class="muted small">(${lv.name}, score ${out.score}/100)</span></div>`;

  const pvtLine = `
    <div class="kv">
      <div><span class="muted small">NASA‑TLX (итог)</span><div><strong>${Number.isFinite(out.tlxTot)? out.tlxTot.toFixed(1):"—"}</strong></div></div>
      <div><span class="muted small">Главные драйверы</span><div><strong>${drivers.length? drivers.map(d=>d[0]).join(" + "):"—"}</strong></div></div>
      <div><span class="muted small">Медиана RT</span><div><strong>${fmt(currentSession.pvt.medianRT)}</strong></div></div>
      <div><span class="muted small">Вариативность RT (SD)</span><div><strong>${fmt(currentSession.pvt.sdRT)}</strong></div></div>
      <div><span class="muted small">Провалы</span><div><strong>${currentSession.pvt.lapses}</strong></div></div>
      <div><span class="muted small">Попытки</span><div><strong>${currentSession.pvt.n}</strong></div></div>
    </div>
  `;

  const flagsHtml = out.flags.length
    ? `<div class="muted small">Signals</div><ul class="actions">${out.flags.map(f=>`<li>${escapeHtml(f)}</li>`).join("")}</ul>`
    : `<div class="muted small">Signals</div><p class="muted">No strong red flags detected.</p>`;

  $("scoreSummary").innerHTML = `${badge}${pvtLine}${flagsHtml}`;

  const actions = recommendActions(currentSession.score, currentSession.checkin, currentSession.pvt);
  $("actionsList").innerHTML = actions.map(a=>`<li>${escapeHtml(a)}</li>`).join("");

  // Save button state
  $("saveBtn").disabled = false;
}

function recommendActions(score, checkin, pvt){
  const list = [];
  const tlx = checkin?.tlx;
  const drivers = tlxDrivers(tlx);
  const top = drivers.slice(0,2).map(x=>x[0]);

  if(score < 35){
    list.push("Можно принимать важные решения, но для high‑stakes используйте короткий чек‑лист.");
    list.push("Защитите 60–90 минут глубокой работы до встреч, чтобы сохранить темп.");
    if(tlx && tlx.temporal>=60) list.push("Снизьте давление времени: добавьте буферы между встречами (хотя бы 5–10 минут).");
    list.push("Пейте воду и делайте короткие разминки (2–3 минуты каждый час).");
    return list;
  }

  if(score < 65){
    list.push("Сегодня используйте «ограничители решений»: чек‑листы, второй взгляд, фиксируйте допущения письменно.");
    list.push("Пакетируйте коммуникации; избегайте частых переключений (2–3 окна ответов в день).");
    list.push("Сделайте 10–20 минут восстановления: прогулка, NSDR/дыхание или короткий сон.");
    if(tlx){
      if(tlx.temporal >= 65) list.push("Главное: снизьте давление времени — меньше срочных задач, больше буферов, перенос «не горящего».");
      if(tlx.frustration >= 65) list.push("Если раздражение высокое: отложите конфликтные разговоры, выбирайте письменный формат и паузы.");
      if(tlx.effort >= 65) list.push("Если «держаться тяжело»: сократите объём на 20–30% и делегируйте операционку.");
      if(pvt?.lapses >= 2) list.push("Если внимание «плавает»: не мультизадачьте и отложите контрактные обязательства.");
      if(tlx.performance <= 40) list.push("Если производительность низкая: уточните критерий успеха на сегодня (1 измеримый результат).");
    }
    if(top.length) list.push("Фокус‑подсказка: сейчас главные источники нагрузки — " + top.join(" и ") + ".");
    return list;
  }

  list.push("Если возможно, отложите необратимые решения (кадры, крупные утверждения, конфликтные разговоры) на 12–24 часа.");
  list.push("Перейдите в режим «минимально эффективного дня»: 1–2 ключевые задачи, остальное — делегировать/перенести.");
  list.push("Добавьте структуру: письменный чек‑лист + быстрый peer review всего, что нужно подписать.");
  if(tlx){
    if(tlx.temporal >= 70) list.push("Сразу снимите давление времени: отмените/перенесите часть встреч, добавьте буферы, уберите «срочно» где можно.");
    if(tlx.frustration >= 70) list.push("Не заходите в переговоры на эмоциях: пауза 30–60 минут, затем краткий план/скрипт.");
    if(tlx.effort >= 70) list.push("Снизьте когнитивную нагрузку: меньше открытых контуров, всё фиксируйте письменно.");
  }
  list.push("Сфокусируйтесь на восстановлении вечером: лечь раньше, меньше экранов, ограничить кофеин.");
  list.push("Если такой уровень повторяется несколько дней, это сигнал пересобрать нагрузку (сон, поездки, стрессоры).");
  if(top.length) list.push("Фокус‑подсказка: главные источники нагрузки — " + top.join(" и ") + ".");
  return list;
}

function escapeHtml(str){
  return String(str).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
}

// Save / Export / History
$("saveBtn").addEventListener("click", () => {
  const sessions = getSessions();
  sessions.push(currentSession);
  setSessions(sessions);
  computeBaseline(); // update baseline
  $("saveBtn").disabled = true;
  alert("Сессия сохранена на этом устройстве.");
});

$("exportBtn").addEventListener("click", () => {
  const data = JSON.stringify(currentSession, null, 2);
  const blob = new Blob([data], {type:"application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "exec-readiness-session.json";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
});

$("deleteAllBtn").addEventListener("click", () => {
  if(!confirm("Удалить все сохранённые сессии на этом устройстве?")) return;
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(BASELINE_KEY);
  renderHistory();
  alert("Удалено.");
});

$("recalcBaselineBtn").addEventListener("click", () => {
  const b = computeBaseline();
  renderBaseline(b);
  alert("База обновлена.");
});

function renderBaseline(b){
  const baseline = b || getBaseline();
  if(!baseline || baseline.n===0){
    $("baselineBox").innerHTML = "Базы ещё нет. Сохраните несколько сессий, чтобы она сформировалась.";
    return;
  }
  $("baselineBox").innerHTML = `
    <div class="kv">
      <div><span class="muted small">Sessions</span><div><strong>${baseline.n}</strong></div></div>
      <div><span class="muted small">Median RT (avg)</span><div><strong>${fmt(baseline.medianRT)}</strong></div></div>
      <div><span class="muted small">RT SD (avg)</span><div><strong>${fmt(baseline.sdRT)}</strong></div></div>
      <div><span class="muted small">Lapses (avg)</span><div><strong>${Number.isFinite(baseline.lapses)? baseline.lapses.toFixed(1):"—"}</strong></div></div>
    </div>
    <div class="muted small">Обновлено: ${new Date(baseline.updatedAt).toLocaleString()}</div>
  `;
}

function renderHistory(){
  const sessions = getSessions();
  renderBaseline(getBaseline());

  if(!sessions.length){
    $("historyList").innerHTML = `<div class="muted">Сохранённых сессий пока нет.</div>`;
    return;
  }
  const items = sessions.slice().reverse().map(s=>{
    const when = new Date(s.createdAt).toLocaleString();
    return `
      <div class="item">
        <div class="itemTop">
          <strong>${when}</strong>
          <span class="badge"><span class="dot ${level(s.score||0).cls}"></span><span class="small">Score ${s.score||0}/100</span></span>
        </div>
        <div class="kv">
          <div><span class="muted small">NASA‑TLX</span><div><strong>${Number.isFinite(tlxTotal(s.checkin?.tlx))? tlxTotal(s.checkin.tlx).toFixed(1):"—"}</strong></div></div>
          <div><span class="muted small">Median RT</span><div><strong>${fmt(s.pvt?.medianRT)}</strong></div></div>
          <div><span class="muted small">RT SD</span><div><strong>${fmt(s.pvt?.sdRT)}</strong></div></div>
          <div><span class="muted small">Lapses</span><div><strong>${s.pvt?.lapses ?? "—"}</strong></div></div>
        </div>
      </div>
    `;
  }).join("");
  $("historyList").innerHTML = items;
}

// Initialize app
function init(){
  resetPvtUI();
  // When entering PVT screen, create a fresh session snapshot from current sliders
  const toPvt = () => {
    currentSession = makeSession();
  };
  $("toPvtBtn").addEventListener("click", toPvt);

  // If user goes straight to history/home, still fine.
  renderHistory();
}
init();
