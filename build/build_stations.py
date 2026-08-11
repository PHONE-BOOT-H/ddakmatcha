# -*- coding: utf-8 -*-
"""나가는 방향 — 지방역에서 인천공항으로. 설정·호출부는 _rail_common.py 공용.

  python build_stations.py            # 7개 요일 전부
  python build_stations.py 20260806   # 그 날짜의 요일 하나만
"""
import json, statistics, sys
from collections import defaultdict
from datetime import datetime, timedelta
from _rail_common import HUBS, STATIONS, WEEKS, ROOT, fetch_day, mins

sys.stdout.reconfigure(encoding="utf-8")

DST = ROOT / "public" / "data"
DST.mkdir(parents=True, exist_ok=True)
WD = "월화수목금토일"


def build(target):
    d0 = datetime.strptime(target, "%Y%m%d")
    days = [(d0 - timedelta(weeks=w + 1)).strftime("%Y%m%d") for w in range(WEEKS)]
    print(f"\n=== {WD[d0.weekday()]}요일 (기준 {target}) · 과거 {WEEKS}주 {days[-1]}~{days[0]}")

    # 허브 도착 실적 — 전 역 공용이라 한 번만 받는다
    hub_arr = {h: defaultdict(list) for h in HUBS}
    for h in HUBS:
        for day in days:
            for i in fetch_day(day, h):
                if i.get("trn_arvl_dt"):
                    hub_arr[h][i["trn_no"]].append(mins(i["trn_arvl_dt"]))

    out, skipped = {}, []
    for stn in STATIONS:
        dep, line = defaultdict(list), defaultdict(int)
        for day in days:
            for i in fetch_day(day, stn):
                if i.get("trn_dptre_dt") and i.get("uppln_dn_se_cd") == "U":
                    dep[i["trn_no"]].append(mins(i["trn_dptre_dt"]))
                    line[i.get("mrnt_nm") or ""] += 1
        if not dep:
            skipped.append(stn)
            continue

        to = {}
        for h in HUBS:
            trains = []
            for trn, ds in dep.items():
                arrs = hub_arr[h].get(trn)
                if not arrs:
                    continue
                d, a = int(statistics.median(ds)), int(statistics.median(arrs))
                if a <= d:
                    continue  # 자정을 넘겨 도착하는 심야편
                trains.append({"t": trn.lstrip("0"), "d": d, "a": a, "s": sorted(arrs)})
            if trains:
                trains.sort(key=lambda x: x["d"])
                to[h] = trains
        if not to:
            skipped.append(stn)
            continue
        out[stn] = {"line": max(line, key=line.get) if line else "", "to": to}

    data = {
        "gen": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "base": target, "weekday": WD[d0.weekday()], "wd": d0.weekday(),
        "weeks": WEEKS, "days": days, "stn": out,
    }
    p = DST / f"stations-{d0.weekday()}.json"
    p.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    n_tr = sum(len(v) for s in out.values() for v in s["to"].values())
    print(f"    역 {len(out)}개 · 열차 {n_tr}편 · {p.name} ({p.stat().st_size // 1024}KB)"
          + (f" · 제외 {len(skipped)}역" if skipped else ""))
    return len(out), n_tr


if len(sys.argv) > 1:
    build(sys.argv[1])
else:
    # 다음 7일을 돌면 요일이 정확히 한 번씩 나온다
    base = datetime.now() + timedelta(days=1)
    for k in range(7):
        build((base + timedelta(days=k)).strftime("%Y%m%d"))
    print(f"\n7개 요일 완료 → {DST}")
