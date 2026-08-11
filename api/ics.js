/**
 * 달력 파일을 서버가 헤더까지 붙여 내려준다.
 *
 * 왜 필요한가 — iOS Safari 는 Blob URL + download 속성을 무시한다. 브라우저 안에서 만든
 * 파일은 캘린더로 넘어가지 않는다(실기 확인). 서버가 text/calendar 로 응답하면
 * Safari 가 파일을 캘린더 앱에 넘긴다.
 *
 * GET /api/ics?date=20260812&stn=광주송정&trn=406&dep=463&via=588&ax=610&arr=677
 *              &fid=KE873&fal=대한항공&fto=다롄&fm=780&ftm=T2&close=60
 */

const pad = (n) => String(n).padStart(2, "0");
const hm = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
const dur = (m) =>
  m < 60 ? `${m}분`
    : m % 60 === 0 ? `${m / 60}시간`
      : `${Math.floor(m / 60)}시간 ${pad(m % 60)}분`;
const esc = (s) => String(s).replace(/([,;\\])/g, "\\$1").replace(/\r?\n/g, "\\n");

export default function handler(req, res) {
  const q = req.query || {};
  const date = /^\d{8}$/.test(q.date || "") ? q.date : null;
  const dep = Number(q.dep);
  if (!date || !Number.isFinite(dep)) {
    return res.status(400).send("잘못된 요청입니다");
  }

  const y = date.slice(0, 4), mo = date.slice(4, 6), d = date.slice(6, 8);
  const stamp = (m) => `${y}${mo}${d}T${pad(Math.floor(m / 60) % 24)}${pad(m % 60)}00`;

  const n = (v, f = 0) => (Number.isFinite(Number(v)) ? Number(v) : f);
  const via = n(q.via, dep), ax = n(q.ax, dep), arr = n(q.arr, dep), fm = n(q.fm, dep);
  const stn = q.stn || "출발역", trn = q.trn || "", hub = q.hub || "서울";
  const fid = q.fid || "", fal = q.fal || "", fto = q.fto || "", ftm = q.ftm || "";
  const close = n(q.close, 60), lead = n(q.lead, close);
  const wait = Math.max(fm - arr, 0);

  const body = [
    `${stn} ${hm(dep)} 출발 → ${hub} ${hm(via)} → 공항철도 ${hm(ax)} → 인천공항 ${ftm} ${hm(arr)}`,
    `${fid} ${fal} ${fto}행 ${hm(fm)} 출발 · 탑승 수속 마감 ${hm(fm - close)} (출발 ${close}분 전으로 계산)`,
    `공항에 닿는 목표 ${hm(fm - lead)} (출발 ${dur(lead)} 전) · 그보다 ${dur(Math.max(wait - lead, 0))} 이릅니다`,
    ``,
    `딱맞차 ddakmatcha.vercel.app`,
  ].join("\n");

  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ddakmatcha//KR", "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VTIMEZONE", "TZID:Asia/Seoul",
    "BEGIN:STANDARD", "DTSTART:19700101T000000", "TZOFFSETFROM:+0900", "TZOFFSETTO:+0900",
    "TZNAME:KST", "END:STANDARD", "END:VTIMEZONE",
    "BEGIN:VEVENT",
    `UID:${date}-${trn}-${fid}@ddakmatcha`,
    `DTSTAMP:${stamp(dep)}Z`,
    `DTSTART;TZID=Asia/Seoul:${stamp(dep)}`,
    `DTEND;TZID=Asia/Seoul:${stamp(Math.max(via, dep + 1))}`,
    `SUMMARY:${esc(`${trn}열차 ${hm(dep)} · ${stn} → 인천공항 (${fid})`)}`,
    `LOCATION:${esc(stn + "역")}`,
    `DESCRIPTION:${esc(body)}`,
    "BEGIN:VALARM", "TRIGGER:-PT40M", "ACTION:DISPLAY",
    `DESCRIPTION:${esc(`${hm(dep)} ${trn}열차 — 이제 나가세요`)}`,
    "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");

  // Safari 가 캘린더로 넘기려면 이 두 헤더가 필요하다.
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="ddakmatcha-${date}.ics"`);
  res.setHeader("Cache-Control", "no-store");
  res.status(200).send(ics);
}
