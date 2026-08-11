/** 계산과 데이터 로드. 도구 화면과 소개 화면이 같이 쓴다. */

export const ASM = {
  close: 60,     // 체크인 마감 = 출발 n분 전. 항공사별 값이 공공데이터에 없다
  walk: 12,      // 공항철도 하차 → 체크인카운터 도보
  trSeoul: 8,    // 서울역 KTX 하차 → 공항철도 승강장
  trYongsan: 20, // 용산역 하차 → 서울역 공항철도 승강장
};

/** 공항에 언제까지 닿을지 — 비행기 출발 몇 분 전이냐.
 *
 *  이 값은 우리가 정하지 않습니다. 체크인 마감(60분 전)까지만 가면 탑승은 되지만,
 *  그 뒤에 보안검색과 출국심사가 남습니다. 그게 몇 분인지는 공공데이터에 없습니다.
 *  없는 값을 기본값으로 심는 대신, 다이얼을 이용자에게 주고 우리는 두 지점만 알려 줍니다 —
 *  못 넘는 선(체크인 마감)과 권고선(인천국제공항공사 3시간).
 */
export const LEAD = {
  min: 60,      // 체크인 마감. 이보다 늦게 잡으면 아예 못 탄다
  max: 300,
  step: 15,
  def: 120,
  advise: 180,  // 인천국제공항공사 권고 도착 시각
};
export const clampLead = (m) =>
  Math.min(LEAD.max, Math.max(LEAD.min, Math.round(m / LEAD.step) * LEAD.step));

/** 들어오는 길 — 비행기에서 내려 공항철도 승강장에 서기까지.
 *
 *  입국심사와 수하물 찾는 시간이다. 이것도 공공데이터에 없다.
 *  나가는 길과 같은 원칙으로, 우리가 정하지 않고 이용자가 맞춘다. */
export const OFF = { min: 20, max: 150, step: 10, def: 60 };
export const clampOff = (m) =>
  Math.min(OFF.max, Math.max(OFF.min, Math.round(m / OFF.step) * OFF.step));

export const $ = (s, r = document) => r.querySelector(s);
export const pad = (n) => String(n).padStart(2, "0");
export const hm = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
export const dur = (m) =>
  m < 60 ? `${m}분`
    : m % 60 === 0 ? `${m / 60}시간`          // "2시간 00분"은 사람이 안 쓰는 말이다
      : `${Math.floor(m / 60)}시간 ${pad(m % 60)}분`;
export const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

export const todayKST = () =>
  new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, "");

export const addDays = (yyyymmdd, n) => {
  const d = new Date(Date.UTC(+yyyymmdd.slice(0, 4), +yyyymmdd.slice(4, 6) - 1, +yyyymmdd.slice(6, 8)));
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10).replace(/-/g, "");
};

export const wdOf = (yyyymmdd) => {
  const d = new Date(Date.UTC(+yyyymmdd.slice(0, 4), +yyyymmdd.slice(4, 6) - 1, +yyyymmdd.slice(6, 8)));
  return (d.getUTCDay() + 6) % 7; // 파일은 월=0, JS Date 는 일=0
};

export const WD = "월화수목금토일";

const stnCache = new Map();
export async function loadStations(date) {
  const wd = wdOf(date);
  if (!stnCache.has(wd)) {
    stnCache.set(wd, fetch(`/data/stations-${wd}.json`).then((r) => r.json()));
  }
  return stnCache.get(wd);
}

const liveCache = new Map();
export async function loadLive(date) {
  if (!liveCache.has(date)) {
    liveCache.set(date, fetch(`/api/live?date=${date}`).then((r) => r.json()));
  }
  return liveCache.get(date);
}

/** 역 하나 × 항공편 하나 → 탈 수 있는 열차 목록.
 *  서울·용산 두 갈래가 다 있는 역은 열차마다 늦게 나가도 되는 쪽을 남긴다. */
export function solve(S, L, stnName, flt, lead = ASM.close) {
  const st = S.stn[stnName];
  if (!st || !flt) return [];
  const goal = flt.m - lead;                       // 이 시각까지 공항에 닿는 게 목표
  const ok = (L.arex[flt.tm] || []).filter((r) => r[1] <= goal - ASM.walk);
  if (!ok.length) return [];

  const best = new Map();
  for (const [hub, trains] of Object.entries(st.to)) {
    const tf = hub === "서울" ? ASM.trSeoul : ASM.trYongsan;
    for (const t of trains) {
      const a = ok.find((r) => r[0] >= t.a + tf);
      if (!a) continue;
      const limit = a[0] - tf;
      const row = {
        trn: t.t, dep: t.d, hub, via: t.a, ax: a[0], arr: a[1], dirc: a[2],
        wait: flt.m - a[1],   // 도착~이륙 전체
        early: goal - a[1],   // 목표보다 이른 시간 = 진짜 남는 시간
        p: t.s.length >= 3 ? t.s.filter((x) => x > limit).length / t.s.length : null,
        n: t.s.length,
      };
      const prev = best.get(t.t);
      if (!prev || row.wait < prev.wait) best.set(t.t, row);
    }
  }
  return [...best.values()].sort((a, b) => a.dep - b.dep);
}

export const pickBest = (rows) => rows.reduce((a, b) => (b.wait < a.wait ? b : a));

const arrCache = new Map();
export async function loadArrive(date) {
  const wd = wdOf(date);
  if (!arrCache.has(wd)) {
    arrCache.set(wd, fetch(`/data/arrive-${wd}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  }
  return arrCache.get(wd);
}

/** 들어오는 길 — 인천공항에 내린 사람이 탈 열차.
 *
 *  나가는 길과 같은 사슬을 거꾸로 걷는다.
 *    비행기 도착 → (입국·수하물) → 공항철도 → 허브 → 하행 열차 → 목적지역
 *
 *  나가는 길에서는 늦으면 비행기를 놓치니 '마감'이 지배했다.
 *  들어오는 길에는 마감이 없다. 그래서 고르는 기준이 '언제 도착하느냐'로 바뀐다.
 */
export function solveIn(A, L, stnName, flt, off = OFF.def) {
  const st = A?.stn?.[stnName];
  if (!st || !flt) return [];
  const ready = (flt.em ?? flt.m) + off;            // 공항철도 승강장에 설 수 있는 시각
  const ok = (L.arexIn?.[flt.tm] || []).filter((r) => r[0] >= ready);
  if (!ok.length) return [];

  const best = new Map();
  for (const [hub, trains] of Object.entries(st.from)) {
    const tf = hub === "서울" ? ASM.trSeoul : ASM.trYongsan;
    for (const t of trains) {
      // 서울역에 닿은 뒤 승강장까지 걸어 그 열차를 탈 수 있어야 한다
      const a = ok.find((r) => r[1] + tf <= t.d);
      if (!a) continue;
      const row = {
        trn: t.t, dep: t.d, hub, arr: t.a, ax: a[0], axa: a[1], dirc: a[2],
        idle: t.d - (a[1] + tf),                    // 허브에서 기다리는 시간
        total: t.a - (flt.em ?? flt.m),             // 비행기 내려서 목적지까지
        p: t.s.length >= 3 ? t.s.filter((x) => x < a[1] + tf).length / t.s.length : null,
        n: t.s.length,
      };
      const prev = best.get(t.t);
      if (!prev || row.idle < prev.idle) best.set(t.t, row);
    }
  }
  // 목적지에 일찍 닿는 순서. 들어오는 길에서 사람이 원하는 건 '빨리 집에 가는 것'이다.
  return [...best.values()].sort((a, b) => a.arr - b.arr || a.dep - b.dep);
}

/** 달력에 넣을 파일. 서버 없이 알림까지 붙는다. */
export function icsFor({ date, row, flt, station }) {
  const y = date.slice(0, 4), mo = date.slice(4, 6), d = date.slice(6, 8);
  const stamp = (m) => `${y}${mo}${d}T${pad(Math.floor(m / 60))}${pad(m % 60)}00`;
  const esc = (s) => String(s).replace(/([,;\\])/g, "\\$1");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ddakmatcha//KR", "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${date}-${row.trn}-${flt.i}@ddakmatcha`,
    `DTSTAMP:${stamp(row.dep)}`,
    `DTSTART;TZID=Asia/Seoul:${stamp(row.dep)}`,
    `DTEND;TZID=Asia/Seoul:${stamp(row.via)}`,
    `SUMMARY:${esc(`${row.trn}열차 · ${station} → ${row.hub} (${flt.i} ${flt.to})`)}`,
    `LOCATION:${esc(station + "역")}`,
    `DESCRIPTION:${esc(
      `${station} ${hm(row.dep)} 출발 → ${row.hub} ${hm(row.via)} → 공항철도 ${hm(row.ax)} → 인천공항 ${flt.tm} ${hm(row.arr)}\\n` +
      `${flt.i} ${flt.al} ${flt.to}행 ${hm(flt.m)} 출발 · 체크인 마감 ${hm(flt.m - ASM.close)} (출발 ${ASM.close}분 전 가정)\\n` +
      `공항 대기 ${dur(row.wait)}\\n딱맞차 ddakmatcha.vercel.app`
    )}`,
    "BEGIN:VALARM", "TRIGGER:-PT40M", "ACTION:DISPLAY",
    `DESCRIPTION:${esc(`${hm(row.dep)} ${row.trn}열차 — 이제 나가세요`)}`,
    "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ];
  return lines.join("\r\n");
}

export function download(name, text, mime = "text/calendar;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const store = {
  get: (k, d) => { try { return localStorage.getItem("ms:" + k) ?? d } catch { return d } },
  set: (k, v) => { try { localStorage.setItem("ms:" + k, v) } catch { /* 사파리 시크릿 */ } },
};
