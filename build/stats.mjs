/**
 * 기획서·발표에 넣을 수치를 만든다. 앱과 같은 계산을 쓴다.
 *   node build/stats.mjs [YYYYMMDD]
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
if (!process.env.DATA_GO_KR_KEY) {
  const env = await readFile(join(ROOT, "..", ".env"), "utf8").catch(() => "");
  for (const l of env.split(/\r?\n/)) {
    if (l.startsWith("DATA_GO_KR_KEY")) process.env.DATA_GO_KR_KEY = l.split("=")[1].trim();
  }
}
const { default: live } = await import(new URL("../api/live.js", import.meta.url));

const DATE = process.argv[2] || new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, "");
const ASM = { close: 60, walk: 12, trSeoul: 8, trYongsan: 20 };

// api/live.js 를 그대로 불러 쓴다. 배포와 같은 코드다.
const L = await new Promise((resolve, reject) => {
  const shim = { status: () => shim, setHeader: () => shim, json: resolve };
  live({ query: { date: DATE } }, shim).catch(reject);
});
if (L.error) throw new Error(L.error + " " + (L.detail || ""));

const d = new Date(Date.UTC(+DATE.slice(0, 4), +DATE.slice(4, 6) - 1, +DATE.slice(6, 8)));
const wd = (d.getUTCDay() + 6) % 7;
const S = JSON.parse(await readFile(join(ROOT, "public", "data", `stations-${wd}.json`), "utf8"));

function solve(name, flt) {
  const st = S.stn[name];
  const ok = (L.arex[flt.tm] || []).filter((r) => r[1] <= flt.m - ASM.close - ASM.walk);
  if (!ok.length) return [];
  const best = new Map();
  for (const [hub, trains] of Object.entries(st.to)) {
    const tf = hub === "서울" ? ASM.trSeoul : ASM.trYongsan;
    for (const t of trains) {
      const a = ok.find((r) => r[0] >= t.a + tf);
      if (!a) continue;
      const row = { trn: t.t, dep: t.d, wait: flt.m - a[1] };
      const p = best.get(t.t);
      if (!p || row.wait < p.wait) best.set(t.t, row);
    }
  }
  return [...best.values()].sort((x, y) => x.dep - y.dep);
}

const ones = [], early = [], late = [], perStation = {};
let cases = 0, none = 0;
for (const f of L.flights) {
  for (const name of Object.keys(S.stn)) {
    const rows = solve(name, f);
    if (rows.length < 2) { if (!rows.length) none++; continue }
    cases++;
    const best = rows.reduce((a, b) => (b.wait < a.wait ? b : a));
    const bi = rows.indexOf(best);
    if (bi > 0) {
      const gap = rows[bi - 1].wait - best.wait;
      ones.push(gap);
      (perStation[name] ??= []).push(gap);
    }
    rows.forEach((r, k) => {
      const q = k / Math.max(rows.length - 1, 1);
      if (q <= 0.34) early.push(r.wait); else if (q >= 0.67) late.push(r.wait);
    });
  }
}

const med = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
const avg = (a) => Math.round(a.reduce((x, y) => x + y, 0) / a.length);
const hm = (m) => `${Math.floor(m / 60)}시간 ${String(m % 60).padStart(2, "0")}분`;

const ea = avg(early), la = avg(late);
console.log(`\n기준일 ${DATE} (${S.weekday}요일) · 역 ${Object.keys(S.stn).length}개 · 항공편 ${L.flights.length}편`);
console.log(`조합 ${cases.toLocaleString()}건 (선택지 2편 이상) · 당일 이동 불가 ${none.toLocaleString()}건\n`);
console.log(`  한 편 앞당길 때 늘어나는 대기   중앙값 ${med(ones)}분 · 평균 ${avg(ones)}분 · 최대 ${Math.max(...ones)}분`);
console.log(`  30분 이상 늘어나는 비율        ${Math.round(ones.filter((o) => o >= 30).length / ones.length * 100)}%  (표본 ${ones.length.toLocaleString()})`);
console.log(`  이른 1/3 열차 평균 공항 대기    ${hm(ea)}`);
console.log(`  늦은 1/3 열차 평균 공항 대기    ${hm(la)}`);
console.log(`  차이                          ${hm(ea - la)}\n`);

const rank = Object.entries(perStation)
  .map(([k, v]) => [k, med(v), v.length]).sort((a, b) => b[1] - a[1]);
console.log("  역별 한 편 앞당기는 비용 (중앙값) — 상위 8 / 하위 5");
for (const [k, v, n] of rank.slice(0, 8)) console.log(`    ${k.padEnd(9)} ${String(v).padStart(3)}분  (n=${n})`);
console.log("    ...");
for (const [k, v, n] of rank.slice(-5)) console.log(`    ${k.padEnd(9)} ${String(v).padStart(3)}분  (n=${n})`);

// --json 을 주면 그림용 원자료를 파일로 뽑는다. 화면에 찍는 수치와 같은 계산이다.
if (process.argv.includes("--json")) {
  const { writeFile } = await import("node:fs/promises");
  const out = {
    date: DATE, weekday: S.weekday,
    stations: Object.keys(S.stn).length, flights: L.flights.length,
    cases, none,
    oneStep: { median: med(ones), mean: avg(ones), max: Math.max(...ones), n: ones.length,
               over30: Math.round(ones.filter((o) => o >= 30).length / ones.length * 100) },
    perStation: rank.map(([name, median, n]) => ({ name, median, n })),
  };
  await writeFile(join(ROOT, "..", "out", "figdata.json"), JSON.stringify(out, null, 1), "utf8");
  console.log("  → out/figdata.json");
}
