/** 소개 화면. 스크롤이 곧 열차 선택이고, 내려갈수록 주황 구간이 줄어든다. */
import {
  $, ASM, dur, hm, loadLive, loadStations, pad, pickBest, solve, still, todayKST,
} from "/core.js";

const HERO_STN = "광주송정";
let S, L, heroRows = [], heroFlt = null, heroIdx = -1;

function heroSetup() {
  /* 선택지가 가장 많은 편을 고르면 심야편이 잡힌다. 그러면 대기가 15시간이 되고
     열차가 24편 늘어서서, 정작 보여주려던 "한 편 차이"가 안 보인다.
     사람이 실제로 타는 낮 시간대에서, 비교가 되는 정도로만 고른다. */
  const day = L.flights.filter((f) => f.m >= 540 && f.m <= 900); // 09:00~15:00
  let bestF = null, bestScore = -1;
  for (const f of (day.length ? day : L.flights)) {
    const n = solve(S, L, HERO_STN, f).length;
    if (n < 3) continue;
    const score = Math.min(n, 6) * 10 - Math.abs(f.m - 780) / 60; // 13시에 가까울수록
    if (score > bestScore) { bestScore = score; bestF = f; }
  }
  heroFlt = bestF || L.flights[0];
  heroRows = solve(S, L, HERO_STN, heroFlt);
  if (!heroRows.length) return false;

  // 권장 편에서 거슬러 올라가며 최대 6편. 24칸짜리 스크롤은 한 칸 변화가 안 읽힌다.
  const bi = heroRows.indexOf(pickBest(heroRows));
  heroRows = heroRows.slice(Math.max(0, bi - 5), bi + 1);
  $("#hticks").innerHTML = heroRows.map(() => '<span class="tk"></span>').join("");
  // 눈금만 있으면 무엇의 눈금인지 모른다. 실제 출발 시각을 같이 적는다.
  $("#htlist").innerHTML = heroRows
    .map((r, k) => `<span class="tl" data-k="${k}">${hm(r.dep)}</span>`).join("");
  heroDraw(0, true);
  return true;
}

function heroDraw(i, init) {
  if (!heroRows.length || i === heroIdx) return;
  heroIdx = i;
  const r = heroRows[i];
  const t0 = heroRows[0].dep, t1 = heroFlt.m, span = Math.max(t1 - t0, 1);
  const pc = (m) => ((m - t0) / span) * 100;

  const rail = $("#hrail");
  if (init || !rail.children.length) {
    rail.innerHTML = '<span class="s r"></span><span class="s a"></span><span class="s w"></span><span class="cap"></span>';
  }
  const [sr, sa, sw] = rail.querySelectorAll(".s");
  const seg = (node, from, to) => {
    node.style.left = pc(from) + "%";
    node.style.width = pc(to) - pc(from) + "%";
  };
  seg(sr, r.dep, r.via);
  seg(sa, r.ax, r.arr);
  seg(sw, r.arr, t1);

  /* 막대 안에 글자를 넣으면 구간이 좁을 때 잘리거나 아예 사라진다.
     색이 무슨 뜻인지는 항상 보여야 하므로 막대 밖에 고정으로 적는다. */
  $("#hseg").innerHTML = [
    ["r", "철도", r.via - r.dep],
    ["a", "공항철도", r.arr - r.ax],
    ["w", "공항에서 그냥 기다리는 시간", r.wait],
  ].map(([c, name, m]) =>
    `<span class="sg ${c}"><i></i>${name} <b>${dur(m)}</b></span>`).join("");

  $("#hcap").innerHTML = `${HERO_STN}에서 <b>${heroFlt.i}</b>를 타려면`;
  $("#hwait").innerHTML = `${r.trn}열차 <b>${hm(r.dep)}</b> 출발`;
  $("#ht0").textContent = `${hm(t0)} 첫 열차`;
  $("#ht1").textContent = `${hm(t1)} 이륙`;

  const tks = $("#hticks").children;
  for (let k = 0; k < tks.length; k++) {
    tks[k].className = "tk" + (k === i ? " on" : k < i ? " done" : "");
  }

  // 첫 열차 대비 얼마나 덜 기다리게 됐는지 — 스크롤이 무엇을 바꾸는지 숫자로 보여준다
  const saved = heroRows[0].wait - r.wait;
  const sv = $("#hsaved"), lead = $("#hlead");
  sv.hidden = saved <= 0;
  lead.hidden = saved > 0;
  if (saved > 0) sv.innerHTML = `첫 열차보다 <b>${dur(saved)}</b> 덜 기다린다`;

  for (const b of $("#htlist").children) {
    b.classList.toggle("on", +b.dataset.k === i);
    b.classList.toggle("done", +b.dataset.k < i);
  }

  const bars = $("#logoBars").children;
  bars[2].style.height = `${16 - (i / Math.max(heroRows.length - 1, 1)) * 9}px`;
}

function onScroll() {
  const seq = $("#seq");
  const h = seq.offsetHeight - innerHeight;
  const q = Math.min(Math.max((scrollY - seq.offsetTop) / Math.max(h, 1), 0), 1);
  const i = Math.min(Math.floor(q * heroRows.length), heroRows.length - 1);
  if (i >= 0) heroDraw(i);
  $("#cue").style.opacity = q > 0.06 ? 0 : 1;
}

function evidence() {
  /* 전 조합을 평균 내면 "새벽 첫차 타고 밤 비행기" 같은, 아무도 안 하는 짝까지 섞인다.
     그래서 사람이 실제로 하는 행동 — 한 편 앞당겨 타기 — 의 값만 센다. */
  const ones = [], twos = [], bestW = [];
  let cases = 0;
  for (const f of L.flights) {
    for (const name of Object.keys(S.stn)) {
      const rows = solve(S, L, name, f);
      if (rows.length < 2) continue;
      cases++;
      const best = pickBest(rows), bi = rows.indexOf(best);
      bestW.push(best.wait);
      if (bi > 0) ones.push(rows[bi - 1].wait - best.wait);
      if (bi > 1) twos.push(rows[bi - 2].wait - best.wait);
    }
  }
  if (!ones.length) return 0;
  const q = (a, p) => a.slice().sort((x, y) => x - y)[Math.floor(a.length * p)];
  const med = (a) => q(a, 0.5);
  const bw = med(bestW);

  $("#stats").innerHTML = [
    [med(ones), "분", "한 편 앞당기면 이만큼 더 기다린다",
      `가장 좋은 열차에서 한 편만 앞당겼을 때 늘어나는 공항 대기의 중간값이다. `
      + `흔한 범위는 ${q(ones, 0.25)}분에서 ${q(ones, 0.75)}분 사이다.`, ""],
    [Math.round(ones.filter((o) => o >= 30).length / ones.length * 100), "%", "30분 넘게 늘어나는 비율",
      "한 편 차이가 30분을 넘는 경우가 열에 여덟이다. 드문 일이 아니라 보통 있는 일이다.", ""],
    [med(twos), "분", "두 편 앞당기면",
      "불안한 만큼 앞당기다 보면 금세 두 시간이 된다.", ""],
    [Math.floor(bw / 60), `시간 ${pad(bw % 60)}분`, "가장 좋은 열차를 골랐을 때 남는 대기",
      `열에 일곱은 2시간 안쪽이다. 탑승 수속에 필요한 만큼만 남는 셈이다.`, "alt"],
  ].map(([n, unit, t, d, cls]) => `
    <section class="stat ${cls}"><div class="in rise">
      <b><span class="cnt" data-to="${n}">0</span><small>${unit}</small></b>
      <div><div class="t">${t}</div><div class="d">${d}</div></div>
    </div></section>`).join("");

  return cases;
}

/** 숫자를 던지기 전에 장면을 보여준다. 같은 비행기·같은 역에서 열차만 바꾼 두 경우. */
function scene() {
  const rows = heroRows;
  if (rows.length < 2) return;
  const worst = rows[0], best = pickBest(rows);
  if (worst === best) return;
  const gap = worst.wait - best.wait;
  const t0 = rows[0].dep, t1 = heroFlt.m, span = Math.max(t1 - t0, 1);
  const pc = (m) => ((m - t0) / span) * 100;

  const card = (r, tag, cls) => `
    <div class="sc ${cls} rise">
      <div class="sc-tag">${tag}</div>
      <div class="sc-time">${hm(r.dep)}</div>
      <div class="sc-trn">${r.trn}열차 · ${HERO_STN} 출발</div>
      <div class="sc-bar">
        <span class="s r" style="left:${pc(r.dep)}%;width:${pc(r.via) - pc(r.dep)}%"></span>
        <span class="s a" style="left:${pc(r.ax)}%;width:${pc(r.arr) - pc(r.ax)}%"></span>
        <span class="s w" style="left:${pc(r.arr)}%;width:${100 - pc(r.arr)}%"></span>
      </div>
      <div class="sc-wait">공항에서 <b>${dur(r.wait)}</b></div>
    </div>`;

  $("#sceneLede").innerHTML =
    `${HERO_STN}에서 <b>${heroFlt.i}</b>(${hm(heroFlt.m)} 출발)을 탄다고 해 보겠습니다. `
    + `탈 수 있는 열차는 ${rows.length}편입니다. 그중 두 편만 나란히 놓습니다.`;

  $("#sceneGrid").innerHTML =
    card(worst, "불안해서 첫 열차를 탔을 때", "bad")
    + `<div class="sc-vs rise"><span>${dur(gap)}</span>차이</div>`
    + card(best, "계산하고 탔을 때", "good");

  $("#sceneNote").innerHTML =
    `열차를 <b>${rows.indexOf(best) - rows.indexOf(worst)}편</b> 늦게 탔을 뿐입니다. `
    + `비행기도 같고 역도 같습니다. 아낀 <b>${dur(gap)}</b>은 원래 공항 의자에서 보낼 시간이었습니다.`;
}

function countUp(el) {
  const to = +el.dataset.to;
  if (still) { el.textContent = to; return; }
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min((now - t0) / 700, 1);
    el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function reveal() {
  const els = [...document.querySelectorAll(".rise")];
  if (still) {
    els.forEach((e) => e.classList.add("on"));
    document.querySelectorAll(".cnt").forEach(countUp);
    return;
  }
  const io = new IntersectionObserver((es) => {
    for (const e of es) {
      if (!e.isIntersecting) continue;
      e.target.classList.add("on");
      e.target.querySelectorAll(".cnt").forEach(countUp);
      io.unobserve(e.target);
    }
  }, { rootMargin: "0px 0px -12% 0px", threshold: 0.15 });
  els.forEach((el, i) => { el.style.transitionDelay = `${Math.min(i % 4, 3) * 70}ms`; io.observe(el); });
}

(async () => {
  const date = todayKST();
  const [s, l] = await Promise.all([loadStations(date), loadLive(date)]);
  if (l.error) {
    $("#hcap").textContent = "실시간 데이터를 받지 못했습니다";
    $("#toolLede").textContent = l.error;
    return;
  }
  S = s; L = l;

  const ok = heroSetup();
  if (ok) scene();
  const cases = evidence();

  $("#toolLede").innerHTML =
    `<span class="live">실시간</span> ${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)} 기준 `
    + `인천공항 출발편 ${L.flights.length}편과 전국 ${Object.keys(S.stn).length}개 역, `
    + `${cases.toLocaleString()}가지 경우를 계산했습니다.`;

  $("#meta").innerHTML =
    `비행기·공항철도 = 열 때마다 새로 조회 · 열차 시각표 = ${S.weekday}요일 지난 ${S.weeks}주 실제 기록`
    + `(${S.days.at(-1)}~${S.days[0]}), 생성 ${S.gen} · 잡아 둔 값 — 수속 마감 출발 ${ASM.close}분 전, `
    + `서울역 환승 ${ASM.trSeoul}분, 용산역→서울역 ${ASM.trYongsan}분, 공항철도→수속 창구 ${ASM.walk}분`;

  reveal();
  if (!still && ok) { addEventListener("scroll", onScroll, { passive: true }); onScroll(); }
})().catch((e) => {
  $("#hcap").textContent = "불러오지 못했습니다";
  $("#toolLede").textContent = String(e.message || e);
});
