/**
 * 그날의 인천공항 항공편과 공항철도 편성을 실시간으로 가져온다.
 *
 * 나가는 방향(출발편 + 서울역→터미널)과 들어오는 방향(도착편 + 터미널→서울역)을 한 번에 준다.
 * 공항철도는 같은 응답 안에 양방향이 다 들어 있어 정차 순번으로만 가른다.
 *
 * 열차 시각표는 미리 만들어 두지만(코레일이 미래 경유편을 안 열어 준다),
 * 항공편과 공항철도는 날마다 바뀌므로 여기서 바로 조회한다.
 *
 * GET /api/live?date=YYYYMMDD   (생략하면 오늘, KST 기준)
 */

// 환경변수를 파이프로 넣으면 끝에 개행이 붙는다. 그대로 쓰면 URL 인코딩되며 다른 키가 된다.
const KEY = process.env.DATA_GO_KR_KEY?.trim();
const FLT = "https://apis.data.go.kr/B551177/statusOfAllFltDeOdp/getFltDeparturesDeOdp";
const FLT_IN = "https://apis.data.go.kr/B551177/statusOfAllFltDeOdp/getFltArrivalsDeOdp";
const AREX = "https://apis.data.go.kr/B551177/AirportRailroadOperationInfo/getAirportRailroad";

const SEOUL = "010"; // 공항철도 서울역
const TERM = { T1: "100", T2: "110" }; // 인천공항 1터미널 / 2터미널

const kstToday = () =>
  new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, "");

async function get(url, params) {
  const q = new URLSearchParams({ ...params, serviceKey: KEY, type: "json", returnType: "JSON" });
  const res = await fetch(`${url}?${q}`, {
    // 포털이 기본 UA를 막는 경우가 있어 브라우저 UA를 쓴다
    headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${res.status} ${url.split("/").pop()} :: ${text.slice(0, 300)}`);
  }
  const body = await res.json();
  if (body.OpenAPI_ServiceResponse) {
    throw new Error(body.OpenAPI_ServiceResponse.cmmMsgHeader?.errMsg || "api error");
  }
  let items = body?.response?.body?.items ?? [];
  if (items && !Array.isArray(items)) items = items.item ?? [];
  return Array.isArray(items) ? items : [items];
}

async function getAll(url, params, cap = 12) {
  const out = [];
  for (let page = 1; page <= cap; page++) {
    const items = await get(url, { ...params, pageNo: page, numOfRows: 10000 });
    if (!items.length) break;
    out.push(...items);
    if (items.length < 10000) break;
  }
  return out;
}

const hm = (s, i) => Number(s.slice(i, i + 2)) * 60 + Number(s.slice(i + 2, i + 4));

/** 정차 순번으로 방향을 가른다. out=서울역→터미널, in=터미널→서울역. */
function arexRuns(rows, termCd, dir = "out") {
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.trnNo)) by.set(r.trnNo, {});
    by.get(r.trnNo)[r.stnCd] = r;
  }
  const out = [];
  for (const stops of by.values()) {
    const s = stops[SEOUL], t = stops[termCd];
    if (!s || !t) continue;
    const outbound = Number(s.drvSer) < Number(t.drvSer);
    if (outbound !== (dir === "out")) continue;
    const [from, to] = dir === "out" ? [s, t] : [t, s];
    const dep = from.planDptrDttm, arr = to.planArrvDttm;
    if (!dep || !arr) continue;
    const d = hm(dep, 8), a = hm(arr, 8);
    if (a - d < 30 || a - d > 90) continue; // 직통 43분 / 일반 67분. 벗어나면 데이터 이상
    out.push([d, a, from.trnClsfNm === "Dirc" ? 1 : 0]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}

export default async function handler(req, res) {
  if (!KEY) {
    return res.status(500).json({ error: "DATA_GO_KR_KEY 환경변수가 없습니다" });
  }
  const date = /^\d{8}$/.test(req.query.date || "") ? req.query.date : kstToday();

  try {
    const [fltRows, inRows, arexRows] = await Promise.all([
      getAll(FLT, { searchDate: date, searchFrom: "0000", searchTo: "2359" }),
      getAll(FLT_IN, { searchDate: date, searchFrom: "0000", searchTo: "2359" }),
      getAll(AREX, { drvDt: date }),
    ]);

    // 공동운항 편(Slave)은 같은 비행기라 목록에서 뺀다
    const flights = fltRows
      .filter((f) => f.codeshare !== "Slave" && f.passengerOrCargo === "Passenger" && f.scheduleDatetime)
      .map((f) => ({
        i: f.flightId,
        al: f.airline,
        to: f.airport,
        m: hm(f.scheduleDatetime, 8),
        em: f.estimatedDatetime ? hm(f.estimatedDatetime, 8) : null,
        tm: ["P03", "T2", "2"].includes(f.terminalId) ? "T2" : "T1",
        ck: f.chkinRange && f.chkinRange !== "-" ? f.chkinRange : null,
        gt: f.gateNumber || null,
        st: f.remark || null,
      }))
      .sort((a, b) => a.m - b.m);

    // 들어오는 편. from = 어디서 왔나, m = 도착 예정, em = 실제 추정(있으면 이게 진짜다)
    const arrivals = inRows
      .filter((f) => f.codeshare !== "Slave" && f.passengerOrCargo === "Passenger" && f.scheduleDatetime)
      .map((f) => ({
        i: f.flightId,
        al: f.airline,
        fr: f.airport,
        m: hm(f.scheduleDatetime, 8),
        em: f.estimatedDatetime ? hm(f.estimatedDatetime, 8) : null,
        tm: ["P03", "T2", "2"].includes(f.terminalId) ? "T2" : "T1",
        bg: f.carousel || null,   // 수하물 수취대
        ex: f.exitNumber || null, // 입국장 출구
        st: f.remark || null,
      }))
      .sort((a, b) => a.m - b.m);

    const arex = { T1: arexRuns(arexRows, TERM.T1), T2: arexRuns(arexRows, TERM.T2) };
    const arexIn = { T1: arexRuns(arexRows, TERM.T1, "in"), T2: arexRuns(arexRows, TERM.T2, "in") };

    // 하루 안에서는 시각표가 바뀌지 않는다. 엣지에서 10분 캐시하고 1시간까지는 갱신 중에도 내어 준다.
    res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=3600");
    res.status(200).json({
      date,
      fetched: new Date().toISOString(),
      counts: {
        flights: flights.length, arrivals: arrivals.length,
        arexT1: arex.T1.length, arexT2: arex.T2.length,
        arexInT1: arexIn.T1.length, arexInT2: arexIn.T2.length,
      },
      flights,
      arrivals,
      arex,
      arexIn,
    });
  } catch (e) {
    res.status(502).json({ error: "공공데이터포털 응답을 받지 못했습니다", detail: String(e.message || e) });
  }
}
