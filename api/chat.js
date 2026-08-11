/**
 * 말로 물으면 답한다.
 *
 * 원칙 — 계산도 답 문장도 우리 것. CLOVA 는 알아듣기만 한다.
 *   1) CLOVA 가 문장에서 조건(목적지/편명)만 뽑는다.              ← 자연어 이해
 *      역·도시·날짜는 문자열로 직접 맞춘다(LLM 이 목포·내일을 놓친 실기록)
 *   2) 우리 엔진이 실제 공공 API 로 계산한다.                    ← 숫자의 출처
 *   3) 답 문장은 계산 결과를 그대로 조립한다. LLM 생성 없음.      ← 날조가 구조적으로 불가
 *      (v1 은 CLOVA 가 옮기고 시각을 대조했는데, 숫자는 맞고 라벨이
 *       틀리는 답이 통과했다 — 아래 answer 조립부 주석 참조)
 *
 * POST /api/chat  { message, date?, stn?, lead? }   lead = 출발 몇 분 전까지 공항 도착 (60~300)
 */

const KEY = process.env.CLOVASTUDIO_API_KEY?.trim();
const MODEL = process.env.CLOVA_MODEL?.trim() || "HCX-005";
const CLOVA = `https://clovastudio.stream.ntruss.com/v3/chat-completions/${MODEL}`;

const ASM = { close: 60, walk: 12, trSeoul: 8, trYongsan: 20 };
// 공항에 도착할 시각 = 비행기 출발 몇 분 전. 이용자가 정한다. public/core.js 의 LEAD 와 같은 값.
const LEAD = { min: 60, max: 300, step: 15, def: 120 };
const clampLead = (m) => Number.isFinite(+m)
  ? Math.min(LEAD.max, Math.max(LEAD.min, Math.round(+m / LEAD.step) * LEAD.step))
  : LEAD.def;
const pad = (n) => String(n).padStart(2, "0");
const hm = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
const dur = (m) =>
  m < 60 ? `${m}분`
    : m % 60 === 0 ? `${m / 60}시간`
      : `${Math.floor(m / 60)}시간 ${pad(m % 60)}분`;
const kstToday = () =>
  new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, "");
const addDays = (d, n) => {
  const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)));
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10).replace(/-/g, "");
};
const wdOf = (d) =>
  (new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8))).getUTCDay() + 6) % 7;

async function clova(messages, { maxTokens = 400, temperature = 0.2 } = {}) {
  const res = await fetch(CLOVA, {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messages, maxTokens, temperature, topP: 0.8, repeatPenalty: 1.1 }),
  });
  if (!res.ok) throw new Error(`clova ${res.status}`);
  const j = await res.json();
  return j?.result?.message?.content?.trim() || "";
}

function solve(S, L, stnName, flt, lead = ASM.close) {
  const st = S.stn[stnName];
  if (!st || !flt) return [];
  const goal = flt.m - lead;
  const ok = (L.arex[flt.tm] || []).filter((r) => r[1] <= goal - ASM.walk);
  if (!ok.length) return [];
  const best = new Map();
  for (const [hub, trains] of Object.entries(st.to)) {
    const tf = hub === "서울" ? ASM.trSeoul : ASM.trYongsan;
    for (const t of trains) {
      const a = ok.find((r) => r[0] >= t.a + tf);
      if (!a) continue;
      const row = { trn: t.t, dep: t.d, hub, via: t.a, ax: a[0], arr: a[1],
        wait: flt.m - a[1], early: goal - a[1] };
      const p = best.get(t.t);
      if (!p || row.early < p.early) best.set(t.t, row);
    }
  }
  return [...best.values()].sort((a, b) => a.dep - b.dep);
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST 로 보내주세요" });
  if (!KEY) return res.status(500).json({ error: "CLOVASTUDIO_API_KEY 가 없습니다" });

  const { message = "", date: dateHint, stn: stnHint, lead: leadHint } = req.body || {};
  const lead = clampLead(leadHint);   // pad 는 모듈 스코프의 자릿수 함수라 이 이름을 쓰면 안 된다
  if (!message.trim()) return res.status(400).json({ error: "질문이 비어 있습니다" });

  const origin = `https://${req.headers.host}`;
  const today = kstToday();

  try {
    // 1) 조건 뽑기 — 계산은 시키지 않는다
    const S0 = await fetch(`${origin}/data/stations-${wdOf(today)}.json`).then((r) => r.json());
    const stationList = Object.keys(S0.stn).join(", ");
    const days = Array.from({ length: 7 }, (_, k) => addDays(today, k));

    const parsed = await clova([
      {
        role: "system",
        content:
          "너는 사용자의 말에서 조건만 뽑아 JSON 으로 답한다. 계산하거나 설명하지 않는다.\n" +
          `오늘은 ${today} 이다. 고를 수 있는 날짜: ${days.join(", ")}\n` +
          `고를 수 있는 출발역(이 목록에 없는 역은 null): ${stationList}\n` +
          '형식: {"date":"YYYYMMDD 또는 null","stn":"역이름 또는 null","dest":"도시나 공항 이름 또는 null","flightId":"편명 또는 null"}\n' +
          "JSON 만 출력한다. 다른 말은 하지 않는다.",
      },
      { role: "user", content: message },
    ], { maxTokens: 200, temperature: 0 });

    let want = {};
    try { want = JSON.parse(parsed.replace(/```json|```/g, "").trim()); } catch { want = {}; }

    // 날짜도 말이 먼저다. "내일"이라고 했는데 화면의 오늘 날짜로 답하면 하루를 틀리게 안내한다(실기 확인).
    const dayWord = message.includes("모레") ? 2 : message.includes("내일") ? 1
      : message.includes("오늘") ? 0 : null;
    const date = dayWord !== null ? addDays(today, dayWord)
      : /^\d{8}$/.test(want.date) && days.includes(want.date)
        ? want.date : (/^\d{8}$/.test(dateHint) ? dateHint : today);

    // 역 이름은 글자 그대로 있으면 그걸 쓴다. 여기서 LLM 을 믿을 이유가 없다(목포를 놓쳤다).
    // 긴 이름부터 봐야 "천안"이 "천안아산"을 가로채지 않는다.
    const hit = Object.keys(S0.stn)
      .sort((a, b) => b.length - a.length)
      .find((s) => message.includes(s));
    const stn = hit || ((want.stn && S0.stn[want.stn]) ? want.stn : (stnHint || null));

    if (!stn) {
      return res.status(200).json({
        ok: true, needs: "stn",
        answer: "어느 역에서 출발하시나요? 예를 들어 “광주송정에서 내일 오사카 가는데 몇 시 기차 타야 해?”처럼 말씀해 주세요.",
      });
    }

    // 2) 우리 엔진으로 계산 — 숫자는 전부 여기서 나온다
    const [S, L] = await Promise.all([
      wdOf(date) === wdOf(today) ? S0 : fetch(`${origin}/data/stations-${wdOf(date)}.json`).then((r) => r.json()),
      fetch(`${origin}/api/live?date=${date}`).then((r) => r.json()),
    ]);
    if (L.error) return res.status(502).json({ error: L.error });

    // 편명은 글자로, 도시도 글자로. 목적지가 "도쿄/나리타"처럼 붙어 있어 앞부분만 봐도 맞는다.
    const said = message.replace(/\s/g, "").toUpperCase();
    const byId = L.flights.find((f) => said.includes(f.i.replace(/\s/g, "").toUpperCase()));
    const cities = [...new Set(L.flights.map((f) => f.to || "").flatMap((t) => t.split("/")))]
      .filter((c) => c.length >= 2)
      .sort((a, b) => b.length - a.length);
    const city = cities.find((c) => message.includes(c))
      || (want.dest ? cities.find((c) => want.dest.includes(c) || c.includes(want.dest)) : null);

    if (!byId && !city) {
      return res.status(200).json({
        ok: true, needs: "flight",
        answer: "어느 도시로 가세요? 도시 이름(예: 오사카)이나 편명(예: KE873)을 알려 주시면 그 비행기에 맞춰 계산해 드립니다.",
      });
    }

    const cands = byId
      ? [byId]
      : L.flights.filter((f) => (f.to || "").includes(city));

    // 그날 첫 편이 새벽 0시대면 아무 열차로도 못 탄다. 실제로 탈 수 있는 가장 이른 편을 고른다.
    const flt = cands.find((f) => solve(S, L, stn, f, lead).length) || cands[0];
    const rows = solve(S, L, stn, flt, lead);
    const goal = flt.m - lead;
    if (!rows.length) {
      return res.status(200).json({
        ok: true, date, stn, lead, flight: flt,
        answer: `${stn}에서 ${flt.i}(${hm(flt.m)} 출발)은 그날 출발해서는 탈 수 없습니다. 첫 열차를 타도 목표한 ${hm(flt.m - lead)}까지 인천공항 ${flt.tm}에 닿지 못합니다. 전날 올라가셔야 합니다.`,
      });
    }

    const best = rows.reduce((a, b) => (b.early < a.early ? b : a));
    const bi = rows.indexOf(best);
    const prev = bi > 0 ? rows[bi - 1] : null;

    const facts = {
      date, stn, flight: `${flt.i} ${flt.al} ${flt.to}행`,
      "비행기 출발": hm(flt.m), "탑승 수속 마감": hm(flt.m - ASM.close),
      "타야 할 열차": `${best.trn}열차 ${hm(best.dep)}`,
      [`${best.hub} 도착`]: hm(best.via), "공항철도": hm(best.ax),
      "공항 도착": hm(best.arr),
      // 도착~이륙 전체를 "기다림"이라 부르면 수속 시간까지 낭비로 세게 된다. 마감까지 남는 시간만 센다.
      "공항에 닿는 목표 시각": `${hm(goal)} (출발 ${dur(lead)} 전, 이용자가 정한 값)`,
      "목표보다 이른 시간": dur(best.early),
      "고를 수 있는 열차 수": rows.length,
      ...(cands.length > 1 ? { "같은 도시로 가는 다른 항공편": `${cands.length - 1}편 더 있음(그중 탈 수 있는 가장 이른 편으로 골랐음)` } : {}),
      ...(prev ? { "한 편 앞 열차": `${hm(prev.dep)}`, "그걸 타면 더 기다리는 시간": dur(prev.early - best.early) } : {}),
    };

    /* 답 문장은 인공지능이 쓰지 않는다. 계산 결과를 그대로 문장 틀에 끼운다.
       처음에는 CLOVA 가 결과를 사람 말로 옮기고 시각을 대조해 거르게 했는데,
       실기 시험에서 숫자는 맞는데 라벨이 틀리는 답이 나왔다 —
       도착 시각(10:36)을 두고 목표 시각(11:00)에 "도착합니다"라고 하거나,
       한 편 앞(더 이른) 열차를 "다음 열차"라고 부르는 식.
       시각 화이트리스트 검증은 숫자만 보고 숫자에 붙은 말은 못 본다.
       그래서 옮기는 일을 아예 빼앗았다. 이제 답의 모든 문장은 정의상 계산값이다. */
    const answer =
      `${stn}에서 ${hm(best.dep)} ${best.trn}열차를 타세요. `
      + `${best.hub} ${hm(best.via)} 도착, 공항철도 ${hm(best.ax)}, 인천공항 ${flt.tm} ${hm(best.arr)} 도착입니다. `
      + `${flt.i}는 ${hm(flt.m)} 출발이라 목표한 ${hm(goal)}까지 공항에 닿으면 되고, 그보다 ${dur(best.early)}이 이릅니다.`
      + (prev ? ` 한 편 앞인 ${hm(prev.dep)} 열차를 타면 ${dur(prev.early - best.early)}을 더 기다립니다.` : "")
      + (cands.length > 1 ? ` 같은 도시로 가는 편이 ${cands.length}개라 그중 탈 수 있는 가장 이른 편으로 잡았습니다.` : "");

    return res.status(200).json({
      ok: true, date, stn, lead, flight: flt, best, rows: rows.length, answer, facts,
    });
  } catch (e) {
    return res.status(502).json({ error: "답을 만들지 못했습니다", detail: String(e.message || e) });
  }
}
