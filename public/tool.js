/** 앱 화면. 셋을 고르면 큰 답 하나와 여정 막대가 나오고, 거기서 행동으로 이어진다.
 *  역이 63개, 항공편이 550편이라 고르는 건 시트 + 검색으로 한다. */
import {
  $, ASM, LEAD, OFF, WD, addDays, clampLead, clampOff, dur, hm, loadArrive, loadLive,
  loadStations, pickBest, solve, solveIn, store, todayKST, wdOf,
} from "/core.js";
import { ico, paintIcons } from "/icons.js";
import { sleep, startDemo, tapper } from "/demo.js";

let S = null, A = null, L = null, best = null, flt = null;
const sel = {
  mode: store.get("mode", "out") === "in" ? "in" : "out",
  date: todayKST(), stn: store.get("stn", "광주송정"), flt: null,
  lead: clampLead(+store.get("lead", LEAD.def) || LEAD.def),
  off: clampOff(+store.get("off", OFF.def) || OFF.def),
};
const IN = () => sel.mode === "in";
/** 그 모드에서 고를 수 있는 항공편 목록 */
const fleet = () => (IN() ? L?.arrivals : L?.flights) || [];
const fltLabel = (f) => (IN() ? `${hm(f.m)} ${f.fr}발` : `${hm(f.m)} ${f.to}`);

const el = {
  answer: $("#answer"), acts: $("#acts"), more: $("#more"), rows: $("#rows"),
  fine: $("#fine"), tail: $("#tail"), recents: $("#recents"),
  vDate: $("#v-date"), vStn: $("#v-stn"), vFlt: $("#v-flt"),
  sheet: $("#sheet"), sList: $("#sheet-list"), sTitle: $("#sheet-title"),
  sSearch: $("#sheet-search"), sQ: $("#sheet-q"),
};

const dateLabel = (d) => {
  const t = todayKST();
  const label = d === t ? "오늘" : d === addDays(t, 1) ? "내일" : `${+d.slice(4, 6)}.${+d.slice(6)}`;
  return `${label} ${WD[wdOf(d)]}`;
};

/* ── 바텀시트 ─────────────────────────────────────────────── */
let onPick = null;
let items = [];

function openSheet({ title, list, current, search, pick }) {
  el.sTitle.textContent = title;
  items = list;
  onPick = pick;
  el.sSearch.hidden = !search;
  el.sQ.value = "";
  drawList(current);
  clearTimeout(closing);
  el.sheet.classList.remove("closing");
  el.sheet.hidden = false;
  document.body.style.overflow = "hidden";
  if (search) setTimeout(() => el.sQ.focus({ preventScroll: true }), 120);
  const cur = el.sList.querySelector('[aria-selected="true"]');
  if (cur) cur.scrollIntoView({ block: "center" });
}

/** 나가는 동작은 들어오는 것보다 짧고 부드럽게. 사라지는 순간을 감춰야 문맥이 안 끊긴다. */
let closing = null;
function closeSheet(instant) {
  if (el.sheet.hidden) return;
  clearTimeout(closing);
  document.body.style.overflow = "";
  if (instant || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    el.sheet.hidden = true;
    el.sheet.classList.remove("closing");
    return;
  }
  el.sheet.classList.add("closing");
  closing = setTimeout(() => {
    el.sheet.hidden = true;
    el.sheet.classList.remove("closing");
  }, 220);
}

function drawList(current, q = "") {
  const k = q.trim().toLowerCase();
  const hit = k ? items.filter((it) => it.search.toLowerCase().includes(k)) : items;
  if (!hit.length) {
    el.sList.innerHTML = `<div class="none">찾는 게 없습니다</div>`;
    return;
  }
  let html = "", group = null;
  for (const it of hit) {
    if (it.group && it.group !== group) {
      group = it.group;
      html += `<div class="grp">${group}</div>`;
    }
    html += `<button type="button" role="option" data-v="${it.value}"
      aria-selected="${it.value === current}">${it.label}${it.sub ? `<em>${it.sub}</em>` : ""}</button>`;
  }
  el.sList.innerHTML = html;
}

el.sheet.addEventListener("click", (e) => {
  if (e.target.closest("[data-close]")) return closeSheet();
  const b = e.target.closest("button[data-v]");
  if (!b) return;
  closeSheet();
  onPick?.(b.dataset.v);
});
el.sQ.addEventListener("input", () => drawList(null, el.sQ.value));
addEventListener("keydown", (e) => { if (e.key === "Escape" && !el.sheet.hidden) closeSheet(); });

/* ── 고르기 ───────────────────────────────────────────────── */
document.querySelector(".asks").addEventListener("click", (e) => {
  const b = e.target.closest("[data-pick]");
  if (!b || !L) return;
  const kind = b.dataset.pick;

  if (kind === "date") {
    const t = todayKST();
    openSheet({
      title: "언제 떠나세요",
      current: sel.date,
      list: Array.from({ length: 7 }, (_, k) => {
        const d = addDays(t, k);
        return { value: d, label: dateLabel(d), search: d, sub: `${+d.slice(4, 6)}월 ${+d.slice(6)}일` };
      }),
      pick: async (v) => { sel.date = v; syncLabels(); if (await loadDay(v)) render(); },
    });
  }

  if (kind === "stn") {
    const byLine = {};
    for (const [name, v] of Object.entries((IN() ? A : S)?.stn || {})) (byLine[v.line || "기타"] ??= []).push(name);
    const list = [];
    for (const [line, names] of Object.entries(byLine)) {
      for (const n of names) list.push({ value: n, label: n, group: line, search: n + " " + line });
    }
    openSheet({
      title: IN() ? "어디로 가세요" : "어디서 출발하세요", current: sel.stn, list, search: true,
      pick: (v) => { sel.stn = v; store.set("stn", v); syncLabels(); render(); },
    });
  }

  if (kind === "flt") {
    openSheet({
      title: IN() ? "어느 편으로 도착하세요" : "어떤 비행기예요", current: sel.flt, search: true,
      list: fleet().map((f) => ({
        value: f.i, label: fltLabel(f),
        sub: `${f.i} ${f.al} · ${f.tm}`,
        search: `${f.i} ${f.al} ${f.to || f.fr} ${hm(f.m)}`,
      })),
      pick: (v) => { sel.flt = v; syncLabels(); render(); pushRecent(); },
    });
  }
});

/* ── 다이얼 — 정하는 건 이용자다 ──
   나가는 길은 "공항에 언제까지 닿을까", 들어오는 길은 "내려서 공항철도까지 몇 분".
   둘 다 우리가 모르는 값이라 기본값으로 심지 않고 넘긴다. */
function syncLead() {
  const cfg = IN() ? OFF : LEAD;
  const val = IN() ? sel.off : sel.lead;
  $("#lead-q").textContent = IN() ? "내려서 공항철도까지" : "공항에 도착할 시각";
  $("#lead-v").textContent = IN() ? dur(val) : `출발 ${dur(val)} 전`;
  for (const b of $("#lead").querySelectorAll("button[data-lead]")) {
    const next = val + (+b.dataset.lead) * cfg.step;
    b.disabled = next < cfg.min || next > cfg.max;
  }

  const note = [];
  if (IN()) {
    note.push(`비행기에서 내려 <b>입국심사와 수하물</b>을 마치고 공항철도 승강장에 서기까지입니다.`);
    note.push(`몇 분이 걸리는지는 공공 데이터에 없어, 저희가 정하지 않았습니다. 직접 맞춰 보세요.`);
  } else {
    if (val <= LEAD.min) {
      note.push(`<b>체크인 마감에 딱 맞춘 값입니다.</b> 짐도 이때까지 부쳐야 합니다.`);
    } else if (val >= LEAD.advise) {
      note.push(`인천국제공항공사가 권한 도착 시각입니다.`);
    } else {
      note.push(`체크인 마감(출발 ${dur(ASM.close)} 전)보다 ${dur(val - ASM.close)} 이릅니다. `
        + `공항공사는 <b>출발 ${dur(LEAD.advise)} 전</b> 도착을 권합니다.`);
    }
    note.push(`보안검색과 출국심사가 몇 분 걸리는지는 공공 데이터에 없어, 저희가 정하지 않았습니다.`);
  }
  $("#lead-note").innerHTML = note.join(" ");
}

$("#lead").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-lead]");
  if (!b || b.disabled) return;
  const d = +b.dataset.lead;
  if (IN()) { sel.off = clampOff(sel.off + d * OFF.step); store.set("off", sel.off); }
  else { sel.lead = clampLead(sel.lead + d * LEAD.step); store.set("lead", sel.lead); }
  syncLead();
  render();
});

/* ── 방향 전환 ── */
async function setMode(m) {
  if (m === sel.mode) return;
  sel.mode = m;
  store.set("mode", m);
  for (const b of $("#mode").children) b.setAttribute("aria-checked", String(b.dataset.mode === m));
  $("#screen-title").innerHTML = IN() ? "공항에서<br>몇 시 열차" : "공항 갈 때<br>몇 시 열차";
  $("#askai-eg").textContent = IN()
    ? "“KE086으로 내려서 부산 가는데 몇 시 기차?”"
    : "“광주송정에서 내일 오사카 가는데 몇 시 기차?”";
  syncLead();
  if (await loadDay(sel.date)) render();
}
$("#mode").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-mode]");
  if (b) setMode(b.dataset.mode);
});

function syncLabels() {
  el.vDate.textContent = dateLabel(sel.date);
  $("#q-stn").textContent = IN() ? "어디로" : "어디서";
  $("#q-flt").textContent = IN() ? "어느 편으로" : "어떤 비행기";
  el.vStn.textContent = sel.stn || "—";
  const f = fleet().find((x) => x.i === sel.flt);
  el.vFlt.textContent = f ? `${fltLabel(f)} · ${f.i}` : "—";
}

/* ── 최근에 본 것 ── */
function pushRecent() {
  if (!sel.flt) return;
  const key = `${sel.stn}|${sel.flt}`;
  const list = (store.get("recent", "") || "").split(",").filter(Boolean);
  const next = [key, ...list.filter((x) => x !== key)].slice(0, 6);
  store.set("recent", next.join(","));
  drawRecents();
}

function drawRecents() {
  const list = (store.get("recent", "") || "").split(",").filter(Boolean);
  const usable = list.filter((k) => L?.flights.some((f) => f.i === k.split("|")[1]));
  el.recents.hidden = usable.length < 2;
  el.recents.innerHTML = usable.map((k) => {
    const [stn, fid] = k.split("|");
    const f = L.flights.find((x) => x.i === fid);
    return `<button type="button" data-r="${k}">${stn} · ${hm(f.m)} ${f.to}</button>`;
  }).join("");
}

el.recents.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-r]");
  if (!b) return;
  const [stn, fid] = b.dataset.r.split("|");
  sel.stn = stn; sel.flt = fid;
  syncLabels(); render();
});

/* ── 데이터 ───────────────────────────────────────────────── */
function busy() {
  el.answer.className = "answer busy";
  el.answer.innerHTML = `<div class="ans-in"><div class="loading">`
    + `<span class="sk big"></span><span class="sk mid"></span><span class="sk sm"></span>`
    + `</div></div>`;
  el.acts.hidden = true;
  el.more.hidden = true;
}

async function loadDay(date) {
  busy();
  const [s_, a_, l] = await Promise.all([loadStations(date), loadArrive(date), loadLive(date)]);
  if (l.error) {
    el.answer.className = "answer oops";
    el.answer.innerHTML = `<div class="ans-in"><div class="oops-body">`
      + `<b>${ico("alert")}지금은 조회할 수 없습니다</b><span>${l.error}</span></div></div>`;
    return false;
  }
  S = s_; A = a_; L = l;

  if (IN() && !A) {   // 그 요일 하행 시각표가 아직 없으면 나가는 길로 돌린다
    el.answer.className = "answer oops";
    el.answer.innerHTML = `<div class="ans-in"><div class="oops-body">`
      + `<b>${ico("alert")}그날은 아직 들어오는 방향을 못 만들었습니다</b>`
      + `<span>하행 시각표를 요일별로 만들고 있습니다. 다른 날짜를 골라 보세요.</span></div></div>`;
    return false;
  }

  const stns = (IN() ? A : S).stn;
  if (!stns[sel.stn]) sel.stn = Object.keys(stns)[0];

  const list = fleet();
  if (!list.some((f) => f.i === sel.flt)) {
    // 첫 화면이 "못 탑니다"로 시작하면 안 된다. 실제로 답이 나오는 편 중 가장 이른 것.
    const usable = IN()
      ? list.find((f) => solveIn(A, L, sel.stn, f, sel.off).length >= 2)
      : list.find((f) => solve(S, L, sel.stn, f, sel.lead).length >= 2);
    sel.flt = (usable || list[0])?.i ?? null;
  }
  syncLabels();
  drawRecents();
  return true;
}

/** 여정 막대 — 출발부터 이륙까지 한 줄.
 *  마지막 구간을 둘로 쪼갠다: 빗금은 진짜 버려지는 시간, 무채색은 수속에 쓰는 시간.
 *  한 덩어리로 칠하면 어차피 해야 하는 수속까지 낭비로 세게 된다. */
function bar(r, endMin, startMin, closeMin) {
  const span = Math.max(endMin - startMin, 1);
  const pc = (m) => ((m - startMin) / span) * 100;
  // 폭 100% 짜리를 옮기고(translateX) 줄여서(scaleX) 그린다. left/width 를 쓰면 합성기를 못 탄다.
  const seg = (from, to) =>
    `transform:translateX(${pc(from)}%) scaleX(${Math.max(pc(to) - pc(from), 0) / 100})`;
  return `<div class="jbar">
      <span class="s r" style="${seg(r.dep, r.via)}"></span>
      <span class="s a" style="${seg(r.ax, r.arr)}"></span>
      <span class="s w" style="${seg(r.arr, closeMin)}"></span>
      <span class="s c" style="${seg(closeMin, endMin)}"></span>
    </div>`;
}

function render() {
  if (!S || !L) return;
  return IN() ? renderIn() : renderOut();
}

function renderOut() {
  flt = L.flights.find((f) => f.i === sel.flt);
  if (!flt) return;
  const station = sel.stn;
  const goal = flt.m - sel.lead;          // 이 시각까지 공항에 닿는 게 목표
  const rows = solve(S, L, station, flt, sel.lead);

  if (!rows.length) {
    best = null;
    const looser = sel.lead > LEAD.min && solve(S, L, station, flt, LEAD.min).length;
    el.answer.className = "answer oops";
    el.answer.innerHTML = `<div class="ans-in"><div class="oops-body">
      <b>${ico("alert")}그날 출발해서는 못 탑니다</b>
      <span>${station}에서 첫 열차를 타도 ${hm(goal)}까지
      인천공항 ${flt.tm}에 닿지 못합니다. 전날 올라가셔야 합니다.${
        looser ? ` (도착 목표를 체크인 마감인 출발 ${dur(ASM.close)} 전까지 늦추면 ${looser}편이 나옵니다)` : ""}</span></div></div>`;
    el.acts.hidden = true;
    el.more.hidden = true;
    el.tail.textContent = "";
    return;
  }

  best = pickBest(rows);
  const bi = rows.indexOf(best);
  const prev = bi > 0 ? rows[bi - 1] : null;

  el.answer.className = "answer";
  el.answer.innerHTML = `<div class="ans-in">
    <div class="lead-in">이 열차를 타세요</div>
    <div class="head">
      <div class="time">${hm(best.dep)}</div>
      <div class="train"><b>${ico("train")}${best.trn}열차</b>${station} 출발</div>
    </div>
    <div class="jrn">
      ${bar(best, flt.m, best.dep, goal)}
      <div class="jlab"><span>${hm(best.dep)} 출발</span><span>${hm(flt.m)} 이륙</span></div>
      <div class="jlegend">
        <span class="lg r">열차 ${dur(best.via - best.dep)}</span>
        <span class="lg a">공항철도 ${dur(best.arr - best.ax)}</span>
        <span class="lg w">그냥 남는 시간 ${dur(best.early)}</span>
        <span class="lg c">공항에서 ${dur(sel.lead)}</span>
      </div>
      <div class="jkey">
        <span><i>${best.hub}</i> <b>${hm(best.via)}</b></span>
        <span><i>공항철도</i> <b>${hm(best.ax)}</b>${best.dirc ? " 직통" : ""}</span>
        <span><i>인천공항 ${flt.tm}</i> <b>${hm(best.arr)}</b></span>
      </div>
    </div>
    <div class="wait">공항에 <b>${hm(best.arr)}</b> 도착 ·
      목표한 <b>${hm(goal)}</b>보다 <b>${dur(best.early)}</b> 이릅니다</div>
    ${prev ? `<div class="hint">${hm(prev.dep)} 열차를 타면 여기서
      <b>${dur(prev.early - best.early)}</b>을 더 기다리게 됩니다</div>` : ""}
  </div>`;

  el.acts.hidden = false;
  el.more.hidden = false;
  $("#more-label").textContent = `다른 열차도 보기 (${rows.length - 1}편)`;

  const t0 = rows[0].dep, span = Math.max(flt.m - t0, 1);
  const pc = (m) => ((m - t0) / span) * 100;
  const close = goal;
  el.rows.innerHTML = rows.map((r) => `
    <div class="row${r === best ? " pick" : ""}">
      <span class="tn">${r.trn}</span>
      <span class="dep">${hm(r.dep)}</span>
      <span class="trk" title="${hm(r.dep)} 출발 · ${r.hub} ${hm(r.via)} · 공항철도 ${hm(r.ax)} · 공항 ${hm(r.arr)} · 목표 ${hm(goal)}">
        <span class="s r" style="left:${pc(r.dep)}%;width:${pc(r.via) - pc(r.dep)}%"></span>
        <span class="s a" style="left:${pc(r.ax)}%;width:${pc(r.arr) - pc(r.ax)}%"></span>
        <span class="s w" style="left:${pc(r.arr)}%;width:${pc(close) - pc(r.arr)}%"></span>
        <span class="s c" style="left:${pc(close)}%;width:${100 - pc(close)}%"></span>
      </span>
      <span class="wt">${dur(r.early)}</span>
      <span class="pp${r.p >= 0.3 ? " hi" : ""}">${r.p === null ? "–" : Math.round(r.p * 100) + "%"}</span>
    </div>`).join("");

  el.fine.textContent =
    `맨 오른쪽은 그 열차가 늦어 목표한 공항철도를 놓칠 확률입니다. `
    + `같은 열차의 지난 ${S.weeks}주 도착 기록으로 계산했고, 기록이 3번보다 적으면 표시하지 않습니다.`;

  el.tail.innerHTML =
    `표의 오른쪽에서 두 번째 숫자는 <b>목표 시각(${hm(goal)})보다 얼마나 이른가</b>입니다.<br>`
    + `체크인 마감은 출발 ${ASM.close}분 전으로 잡았습니다(항공사마다 다릅니다). `
    + `공항 도착 목표는 위에서 정하신 <b>출발 ${dur(sel.lead)} 전</b>입니다. `
    + `보안검색과 출국심사에 실제로 몇 분이 걸리는지는 공공 데이터에 없어, `
    + `저희가 정하지 않았습니다.<br>`
    + `${best.hub === "서울" ? "서울역" : "용산역"} 환승 ${best.hub === "서울" ? ASM.trSeoul : ASM.trYongsan}분, `
    + `공항철도에서 내려 수속 창구까지 ${ASM.walk}분으로 계산했습니다.<br>`
    + `열차 시각은 ${S.weekday}요일 지난 ${S.weeks}주 실제 운행 기록, `
    + `비행기와 공항철도는 지금 조회한 값입니다.`;
}


/** 들어오는 길 — 마감이 없다. 그래서 기준이 "언제 집에 닿느냐"로 바뀐다. */
function renderIn() {
  flt = L.arrivals.find((f) => f.i === sel.flt);
  if (!flt || !A) return;
  const station = sel.stn;
  const land = flt.em ?? flt.m;
  const ready = land + sel.off;
  const rows = solveIn(A, L, station, flt, sel.off);

  if (!rows.length) {
    best = null;
    el.answer.className = "answer oops";
    el.answer.innerHTML = `<div class="ans-in"><div class="oops-body">
      <b>${ico("alert")}그날 안에는 못 갑니다</b>
      <span>${hm(land)}에 내려 ${hm(ready)}에 공항철도를 타면,
      ${station}까지 가는 열차가 그날 안에 없습니다. 공항 근처에서 하루 묵거나 다음 날 첫차를 타야 합니다.</span>
      </div></div>`;
    el.acts.hidden = true;
    el.more.hidden = true;
    el.tail.textContent = "";
    return;
  }

  best = rows[0];                       // 목적지에 가장 일찍 닿는 편
  const next = rows[1] || null;

  el.answer.className = "answer";
  el.answer.innerHTML = `<div class="ans-in">
    <div class="lead-in">이 열차를 타세요</div>
    <div class="head">
      <div class="time">${hm(best.dep)}</div>
      <div class="train"><b>${ico("train")}${best.trn}열차</b>${best.hub} 출발</div>
    </div>
    <div class="jrn">
      ${barIn(best, land, ready)}
      <div class="jlab"><span>${hm(land)} 착륙</span><span>${hm(best.arr)} ${station}</span></div>
      <div class="jlegend">
        <span class="lg c">입국·수하물 ${dur(sel.off)}</span>
        <span class="lg a">공항철도 ${dur(best.axa - best.ax)}</span>
        <span class="lg w">${best.hub === "용산" ? "서울역→용산역 이동과 대기" : "서울역에서 기다림"} ${dur(best.idle + (best.hub === "용산" ? ASM.trYongsan : ASM.trSeoul))}</span>
        <span class="lg r">열차 ${dur(best.arr - best.dep)}</span>
      </div>
      <div class="jkey">
        <span><i>공항철도</i> <b>${hm(best.ax)}</b>${best.dirc ? " 직통" : ""}</span>
        <span><i>서울역 도착</i> <b>${hm(best.axa)}</b></span>
        ${best.hub === "용산" ? `<span><i>용산역까지</i> <b>${ASM.trYongsan}분</b></span>` : ""}
        <span><i>${station} 도착</i> <b>${hm(best.arr)}</b></span>
      </div>
    </div>
    <div class="wait">착륙부터 ${station}까지 <b>${dur(best.total)}</b> 걸립니다</div>
    ${next ? `<div class="hint">이걸 놓치면 다음은 ${hm(next.dep)} 열차입니다.
      ${station} 도착이 <b>${dur(next.arr - best.arr)}</b> 늦어집니다</div>` : ""}
  </div>`;

  el.acts.hidden = false;
  el.more.hidden = false;
  $("#more-label").textContent = `다른 열차도 보기 (${rows.length - 1}편)`;

  const t0 = land, span = Math.max(rows[rows.length - 1].arr - t0, 1);
  const pc = (m) => ((m - t0) / span) * 100;
  el.rows.innerHTML = rows.map((r) => `
    <div class="row${r === best ? " pick" : ""}">
      <span class="tn">${r.trn}</span>
      <span class="dep">${hm(r.dep)}</span>
      <span class="trk" title="공항철도 ${hm(r.ax)} · 서울역 ${hm(r.axa)} · ${r.hub}에서 ${r.trn}열차 ${hm(r.dep)} · ${station} ${hm(r.arr)}">
        <span class="s c" style="left:0;width:${pc(ready)}%"></span>
        <span class="s a" style="left:${pc(r.ax)}%;width:${pc(r.axa) - pc(r.ax)}%"></span>
        <span class="s w" style="left:${pc(r.axa)}%;width:${pc(r.dep) - pc(r.axa)}%"></span>
        <span class="s r" style="left:${pc(r.dep)}%;width:${pc(r.arr) - pc(r.dep)}%"></span>
      </span>
      <span class="wt">${hm(r.arr)}</span>
      <span class="pp${r.p >= 0.3 ? " hi" : ""}">${r.p === null ? "–" : Math.round(r.p * 100) + "%"}</span>
    </div>`).join("");

  el.fine.textContent =
    `가운데 숫자는 ${station} 도착 시각입니다. 맨 오른쪽은 그 열차가 계획보다 일찍 떠나 `
    + `놓칠 확률로, 같은 열차의 지난 ${A.weeks}주 출발 기록으로 계산했습니다. `
    + `기록이 3번보다 적으면 표시하지 않습니다.`;

  el.tail.innerHTML =
    `내려서 공항철도 승강장까지 <b>${dur(sel.off)}</b>로 잡았습니다(위에서 바꿀 수 있습니다). `
    + `입국심사와 수하물 찾는 시간이 실제로 몇 분인지는 공공 데이터에 없습니다.<br>`
    + `${best.hub === "서울" ? "서울역" : "서울역에서 용산역"} 환승 `
    + `${best.hub === "서울" ? ASM.trSeoul : ASM.trYongsan}분으로 계산했습니다.<br>`
    + `열차 시각은 ${A.weekday}요일 지난 ${A.weeks}주 실제 운행 기록, `
    + `비행기와 공항철도는 지금 조회한 값입니다.`
    + (flt.em && flt.em !== flt.m ? `<br>이 편은 예정 ${hm(flt.m)}보다 늦은 <b>${hm(flt.em)}</b> 도착으로 조회됩니다. 그 시각으로 계산했습니다.` : "");
}

/** 들어오는 길 막대 — 착륙부터 목적지 도착까지 */
function barIn(r, land, ready) {
  const span = Math.max(r.arr - land, 1);
  const pc = (m) => ((m - land) / span) * 100;
  const seg = (from, to) =>
    `transform:translateX(${pc(from)}%) scaleX(${Math.max(pc(to) - pc(from), 0) / 100})`;
  return `<div class="jbar">
      <span class="s c" style="${seg(land, ready)}"></span>
      <span class="s a" style="${seg(r.ax, r.axa)}"></span>
      <span class="s w" style="${seg(r.axa, r.dep)}"></span>
      <span class="s r" style="${seg(r.dep, r.arr)}"></span>
    </div>`;
}

/* ── 행동 — 계산으로 끝나지 않게 ── */
/* 아이폰 사파리는 브라우저가 만든 Blob 다운로드를 무시한다(실기 확인).
   서버가 text/calendar 헤더를 붙여 내려주면 캘린더 앱이 받는다. */
$("#ics").addEventListener("click", () => {
  if (!best || !flt || IN()) return;   // 들어오는 길은 아직 달력을 안 만든다
  const q = new URLSearchParams({
    date: sel.date, stn: sel.stn, trn: best.trn, hub: best.hub,
    dep: best.dep, via: best.via, ax: best.ax, arr: best.arr,
    fid: flt.i, fal: flt.al || "", fto: flt.to || "", fm: flt.m, ftm: flt.tm,
    close: ASM.close, lead: sel.lead,
  });
  location.href = `/api/ics?${q}`;
});

$("#share").addEventListener("click", async () => {
  if (!best) return;
  if (IN()) {
    const t = `${hm(flt.m)} ${flt.fr}발 ${flt.i} 도착
${best.hub} ${hm(best.dep)} ${best.trn}열차 타면 ${sel.stn} ${hm(best.arr)} 도착입니다`;
    try {
      if (navigator.share) await navigator.share({ title: "딱맞차", text: t, url: location.origin });
      else await navigator.clipboard.writeText(`${t}
${location.origin}`);
    } catch { /* 사용자가 닫음 */ }
    return;
  }
  const d = sel.date;
  const text = `${+d.slice(4, 6)}/${+d.slice(6)} ${flt.i} ${flt.to}행 ${hm(flt.m)} 출발\n`
    + `${sel.stn} ${hm(best.dep)} ${best.trn}열차 타면 됩니다 (출발 ${dur(sel.lead)} 전 도착 기준, ${dur(best.early)} 여유)`;
  try {
    if (navigator.share) await navigator.share({ title: "딱맞차", text, url: location.origin });
    else {
      await navigator.clipboard.writeText(`${text}\n${location.origin}`);
      const b = $("#share"), old = b.textContent;
      b.textContent = "복사했습니다";
      setTimeout(() => (b.textContent = old), 1600);
    }
  } catch { /* 사용자가 닫음 */ }
});

/* ── 말로 물어보기 ──
   AI 는 두 곳에만 쓴다. 문장에서 조건을 뽑을 때, 그리고 계산 결과를 말로 옮길 때.
   시각·분은 전부 서버의 엔진이 실제 조회값으로 계산한다(api/chat.js 주석 참조). */
const chat = {
  wrap: $("#chat"), log: $("#chat-log"), form: $("#chat-form"), q: $("#chat-q"),
  send: $("#chat-form button[type=submit]"),
};
let chatClosing = null;
let asking = false;

function say(cls, text) {
  const n = document.createElement("div");
  n.className = cls;
  n.textContent = text;
  chat.log.appendChild(n);
  chat.log.scrollTop = chat.log.scrollHeight;
  return n;
}

function openChat() {
  if (!chat.log.children.length) {
    say("tip", "날짜·출발역·목적지를 말로 알려 주시면 타야 할 열차를 찾아 드립니다.");
    const ex = document.createElement("div");
    ex.className = "ex";
    ex.innerHTML = [
      `${sel.stn}에서 내일 오사카 가는데 몇 시 기차 타야 돼?`,
      "부산에서 KE873 타려면?",
    ].map((s) => `<button type="button" data-ex="${s}">${s}</button>`).join("");
    chat.log.appendChild(ex);
  }
  clearTimeout(chatClosing);
  chat.wrap.classList.remove("closing");
  chat.wrap.hidden = false;
  document.body.style.overflow = "hidden";
  setTimeout(() => chat.q.focus({ preventScroll: true }), 120);
}

function closeChat() {
  if (chat.wrap.hidden) return;
  document.body.style.overflow = "";
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    chat.wrap.hidden = true;
    runQueued();
    return;
  }
  chat.wrap.classList.add("closing");
  chatClosing = setTimeout(() => {
    chat.wrap.hidden = true;
    chat.wrap.classList.remove("closing");
    runQueued();
  }, 220);
}

/* ── AI 가 대신 눌러 준다 ──
   답만 글로 주고 화면은 그대로면 "그래서 어디를 눌러야 하나"가 남는다.
   그래서 손끝을 띄우고 실제 버튼을 순서대로 눌러 넣는다 — 진짜 클릭이라 결과도 진짜다. */
let queued = null;

async function pickInSheet(t, ask, value) {
  if (!(await t.tap(ask))) return false;
  ask.click();
  await sleep(700);
  if (!t.alive()) return false;
  const target = el.sList.querySelector(`button[data-v="${CSS.escape(value)}"]`);
  if (!target) { closeSheet(); return false; }
  target.scrollIntoView({ block: "center" });
  await sleep(480);
  if (!(await t.tap(target, 160))) { closeSheet(); return false; }
  target.click();                 // 시늉이 아니라 실제 선택
  await sleep(820);               // 날짜는 다시 불러오느라 한 박자 더 걸린다
  return true;
}

async function runQueued() {
  const q = queued;
  queued = null;
  if (!q || !L) return;
  stopDemo?.();

  // 움직임을 줄여 달라고 한 사람에게 손끝을 띄우지 않는다. 결과만 바로 넣는다.
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    sel.stn = q.stn; store.set("stn", q.stn); sel.date = q.date;
    if (await loadDay(q.date)) { sel.flt = q.fid; syncLabels(); render(); pushRecent(); }
    return;
  }

  await sleep(320);               // 시트가 내려간 뒤에 시작한다
  const t = tapper();
  try {
    if (q.date !== sel.date) await pickInSheet(t, document.querySelector('[data-pick="date"]'), q.date);
    if (q.stn !== sel.stn) await pickInSheet(t, document.querySelector('[data-pick="stn"]'), q.stn);
    if (q.fid !== sel.flt) await pickInSheet(t, document.querySelector('[data-pick="flt"]'), q.fid);
    t.hide();
    await sleep(400);
  } finally {
    t.end();
  }
}

async function ask(text) {
  if (asking) return;
  asking = true;
  chat.send.disabled = true;   // 점만으로는 "보내는 중"이 안 읽힌다
  chat.log.querySelector(".ex")?.remove();
  say("me", text);
  const wait = document.createElement("div");
  wait.className = "dots";
  wait.innerHTML = "<i></i><i></i><i></i>";
  chat.log.appendChild(wait);
  chat.log.scrollTop = chat.log.scrollHeight;

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, date: sel.date, stn: sel.stn, lead: sel.lead }),
    });
    const d = await res.json();
    wait.remove();
    if (!res.ok || d.error) {
      say("ai bad", d.error || "지금은 답할 수 없습니다.");
      return;
    }
    say("ai", d.answer);
    // 조용히 바꿔 놓지 않는다. 시트를 닫으면 AI 가 직접 눌러서 넣는 걸 보여 준다.
    if (d.flight && d.stn) {
      queued = { date: d.date, stn: d.stn, fid: d.flight.i };
      const n = say("applied", "닫으면 이 조건을 화면에 직접 넣어 드립니다");
      const now = Object.assign(document.createElement("button"), {
        className: "applied-now", type: "button", textContent: "지금 넣기",
      });
      now.addEventListener("click", () => closeChat());
      n.appendChild(now);
    }
  } catch {
    wait.remove();
    say("ai bad", "답을 받지 못했습니다. 잠시 뒤 다시 해보세요.");
  } finally {
    asking = false;
    chat.send.disabled = false;
  }
}

$("#askai").addEventListener("click", () => {
  if (IN()) { setMode("out"); return; }   // 말로 묻기는 아직 나가는 길만 안다
  openChat();
});
chat.wrap.addEventListener("click", (e) => {
  if (e.target.closest("[data-close]")) return closeChat();
  const b = e.target.closest("button[data-ex]");
  if (b) ask(b.dataset.ex);
});
chat.form.addEventListener("submit", (e) => {
  e.preventDefault();
  const t = chat.q.value.trim();
  if (!t) return;
  chat.q.value = "";
  ask(t);
});
addEventListener("keydown", (e) => { if (e.key === "Escape" && !chat.wrap.hidden) closeChat(); });

/* ── 자동 시연 — 가만히 있는 화면은 뭘 눌러야 하는지 못 알려 준다 ── */
let stopDemo = null;

function runDemo() {
  const pickStn = (name) => { sel.stn = name; store.set("stn", name); syncLabels(); render(); };
  const askStn = document.querySelector('[data-pick="stn"]');
  const askFlt = document.querySelector('[data-pick="flt"]');

  stopDemo = startDemo({
    onStop: () => { closeSheet(true); },
    onReplay: () => runDemo(),
    steps: [
      // 역을 고른다
      async ({ tap, sleep, alive }) => {
        if (!(await tap(askStn))) return;
        askStn.click();
        await sleep(700);
        if (!alive()) return;
        const cands = [...el.sList.querySelectorAll("button[data-v]")]
          .filter((b) => b.dataset.v !== sel.stn);
        const target = cands[Math.floor(cands.length * 0.55)] || cands[0];
        if (target) {
          target.scrollIntoView({ block: "center" });
          await sleep(600);
          if (!(await tap(target, 160))) return;
          closeSheet();
          pickStn(target.dataset.v);
        }
        await sleep(1100);
      },
      // 항공편을 고른다
      async ({ tap, sleep, alive }) => {
        if (!(await tap(askFlt))) return;
        askFlt.click();
        await sleep(700);
        if (!alive()) return;
        const cands = [...el.sList.querySelectorAll("button[data-v]")]
          .filter((b) => solve(S, L, sel.stn, L.flights.find((f) => f.i === b.dataset.v), sel.lead).length >= 3);
        const target = cands[Math.floor(Math.random() * Math.min(cands.length, 8))];
        if (target) {
          target.scrollIntoView({ block: "center" });
          await sleep(600);
          if (!(await tap(target, 160))) return;
          closeSheet();
          sel.flt = target.dataset.v;
          syncLabels();
          render();
        }
        await sleep(1600);
      },
      // 다른 열차를 펼쳐 한 편씩 짚는다. 빗금이 줄어드는 게 이 제품의 주장이다.
      async ({ tap, sleep, alive, hide }) => {
        const sum = el.more.querySelector("summary");
        if (el.more.hidden) return;
        if (!(await tap(sum, 120))) return;
        el.more.open = true;
        await sleep(500);
        const rowEls = [...el.rows.children];
        for (const r of rowEls.slice(0, 4)) {
          if (!alive()) return;
          r.classList.add("pick");
          await sleep(520);
          if (!rowEls.indexOf(r)) r.classList.remove("pick");
          r.classList.remove("pick");
        }
        el.rows.querySelector(".row")?.classList.remove("pick");
        render();
        await sleep(700);
        el.more.open = false;
        hide();
        await sleep(900);
      },
    ],
  });
}

paintIcons();

for (const b of $("#mode").children) b.setAttribute("aria-checked", String(b.dataset.mode === sel.mode));
$("#screen-title").innerHTML = IN() ? "공항에서<br>몇 시 열차" : "공항 갈 때<br>몇 시 열차";
$("#askai-eg").textContent = IN()
  ? "“KE086으로 내려서 부산 가는데 몇 시 기차?”"
  : "“광주송정에서 내일 오사카 가는데 몇 시 기차?”";
syncLead();

(async () => {
  if (await loadDay(sel.date)) { render(); if (!IN()) runDemo(); }
})().catch(() => busy());

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => { /* 없어도 동작한다 */ });
}
