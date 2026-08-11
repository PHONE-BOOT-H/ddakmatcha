/** 우리가 내세우는 숫자가 현실적인지 스스로 검산한다.
 *  전 조합 평균은 "새벽 첫차 타고 밤 비행기" 같은, 아무도 안 하는 조합까지 섞는다. */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
if (!process.env.DATA_GO_KR_KEY) {
  const env = await readFile(join(ROOT, "..", ".env"), "utf8");
  process.env.DATA_GO_KR_KEY = env.split(/\r?\n/)
    .find((l) => l.startsWith("DATA_GO_KR_KEY")).split("=")[1].trim();
}
const { default: live } = await import(new URL("../api/live.js", import.meta.url));

const DATE = process.argv[2] || "20260806";
const A = { close: 60, walk: 12, trSeoul: 8, trYongsan: 20 };

const L = await new Promise((res, rej) => {
  const sh = { status: () => sh, setHeader: () => sh, json: res };
  live({ query: { date: DATE } }, sh).catch(rej);
});
if (L.error) throw new Error(L.error);

const d = new Date(Date.UTC(+DATE.slice(0, 4), +DATE.slice(4, 6) - 1, +DATE.slice(6, 8)));
const S = JSON.parse(await readFile(join(ROOT, "public", "data", `stations-${(d.getUTCDay() + 6) % 7}.json`), "utf8"));

function solve(name, flt) {
  const st = S.stn[name];
  const ok = (L.arex[flt.tm] || []).filter((r) => r[1] <= flt.m - A.close - A.walk);
  if (!ok.length) return [];
  const best = new Map();
  for (const [hub, trains] of Object.entries(st.to)) {
    const tf = hub === "서울" ? A.trSeoul : A.trYongsan;
    for (const t of trains) {
      const a = ok.find((r) => r[0] >= t.a + tf);
      if (!a) continue;
      const row = { dep: t.d, wait: flt.m - a[1] };
      const p = best.get(t.t);
      if (!p || row.wait < p.wait) best.set(t.t, row);
    }
  }
  return [...best.values()].sort((x, y) => x.dep - y.dep);
}

const early = [], late = [], ones = [], bestW = [], twoBack = [];
for (const f of L.flights) {
  for (const n of Object.keys(S.stn)) {
    const rows = solve(n, f);
    if (rows.length < 2) continue;
    const b = rows.reduce((a, c) => (c.wait < a.wait ? c : a));
    const bi = rows.indexOf(b);
    bestW.push(b.wait);
    if (bi > 0) ones.push(rows[bi - 1].wait - b.wait);
    if (bi > 1) twoBack.push(rows[bi - 2].wait - b.wait);
    rows.forEach((r, k) => {
      const q = k / Math.max(rows.length - 1, 1);
      if (q <= 0.34) early.push(r.wait); else if (q >= 0.67) late.push(r.wait);
    });
  }
}

const pct = (a, p) => a.slice().sort((x, y) => x - y)[Math.floor(a.length * p)];
const avg = (a) => Math.round(a.reduce((x, y) => x + y, 0) / a.length);
const hm = (m) => `${Math.floor(m / 60)}시간 ${String(m % 60).padStart(2, "0")}분`;
const share = (a, f) => `${(a.filter(f).length / a.length * 100).toFixed(0)}%`;

console.log(`\n기준 ${DATE} · 역 ${Object.keys(S.stn).length} · 항공편 ${L.flights.length}\n`);
console.log("── 지금 기획서에 쓴 숫자 ─────────────────────");
console.log(`  이른 1/3 평균 공항 대기   ${hm(avg(early))}   (중앙값 ${hm(pct(early, .5))})`);
console.log(`     그중 6시간 초과 ${share(early, w => w > 360)} · 10시간 초과 ${share(early, w => w > 600)} · 최대 ${hm(Math.max(...early))}`);
console.log(`  늦은 1/3 평균 공항 대기   ${hm(avg(late))}`);
console.log("\n── 실제로 사람이 겪는 범위 ───────────────────");
console.log(`  권장 편의 공항 대기       중앙값 ${hm(pct(bestW, .5))} · 평균 ${hm(avg(bestW))}`);
console.log(`     2시간 이하 ${share(bestW, w => w <= 120)} · 3시간 이하 ${share(bestW, w => w <= 180)}`);
console.log(`  한 편 앞당기면            중앙값 ${pct(ones, .5)}분 · 사분위 ${pct(ones, .25)}~${pct(ones, .75)}분`);
console.log(`     2시간 초과 ${share(ones, o => o > 120)}`);
console.log(`  두 편 앞당기면            중앙값 ${pct(twoBack, .5)}분 (n=${twoBack.length})`);
