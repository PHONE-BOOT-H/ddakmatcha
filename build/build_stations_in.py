# -*- coding: utf-8 -*-
"""들어오는 방향 — 인천공항에 내린 사람이 탈 하행 열차 패턴을 만든다.

나가는 방향(build_stations.py)과 데이터도 방식도 같다. 방향만 뒤집는다.

  나감:  지방역 출발 → 허브 도착 → 공항철도 → 공항        (uppln_dn_se_cd = U)
  들어옴: 공항 → 공항철도 → 허브 출발 → 지방역 도착        (uppln_dn_se_cd = D)

허브 '출발' 실적은 모든 목적지역이 공용이라 6주 x 2역 = 12회만 받아 재사용한다.
역별로는 도착 실적만 6회씩 받는다. 호출량은 나가는 방향과 같다.

  python build_stations_in.py            # 7개 요일 전부
  python build_stations_in.py 20260806   # 그 날짜의 요일 하나만

산출: public/data/arrive-0.json ~ arrive-6.json (0=월)
"""
import json
import statistics
import sys
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _rail_common import HUBS, STATIONS, WEEKS, ROOT, fetch_day, mins  # noqa: E402

DST = ROOT / "public" / "data"
WD = "월화수목금토일"

sys.stdout.reconfigure(encoding="utf-8")


def build(target):
    d0 = datetime.strptime(target, "%Y%m%d")
    days = [(d0 - timedelta(weeks=w + 1)).strftime("%Y%m%d") for w in range(WEEKS)]
    print(f"\n=== {WD[d0.weekday()]}요일 (기준 {target}) · 과거 {WEEKS}주 {days[-1]}~{days[0]}")

    # 허브 '출발' 실적 — 전 역 공용
    hub_dep = {h: defaultdict(list) for h in HUBS}
    for h in HUBS:
        for day in days:
            for i in fetch_day(day, h):
                if i.get("trn_dptre_dt") and i.get("uppln_dn_se_cd") == "D":
                    hub_dep[h][i["trn_no"]].append(mins(i["trn_dptre_dt"]))
        print(f"    허브 {h} 하행 출발 {len(hub_dep[h])}개 열차번호")

    out, skipped = {}, []
    for stn in STATIONS:
        arr, line = defaultdict(list), defaultdict(int)
        for day in days:
            for i in fetch_day(day, stn):
                if i.get("trn_arvl_dt") and i.get("uppln_dn_se_cd") == "D":
                    arr[i["trn_no"]].append(mins(i["trn_arvl_dt"]))
                    line[i.get("mrnt_nm") or ""] += 1
        if not arr:
            skipped.append(stn)
            continue

        frm = {}
        for h in HUBS:
            trains = []
            for trn, as_ in arr.items():
                deps = hub_dep[h].get(trn)
                if not deps:
                    continue
                d, a = int(statistics.median(deps)), int(statistics.median(as_))
                if a <= d:
                    continue  # 자정을 넘겨 도착하는 심야편
                # d = 허브 출발, a = 목적지역 도착, s = 허브 출발 실적(정시성)
                trains.append({"t": trn.lstrip("0"), "d": d, "a": a, "s": sorted(deps)})
            if trains:
                trains.sort(key=lambda x: x["d"])
                frm[h] = trains
        if not frm:
            skipped.append(stn)
            continue
        out[stn] = {"line": max(line, key=line.get) if line else "", "from": frm}

    data = {
        "gen": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "base": target, "weekday": WD[d0.weekday()], "wd": d0.weekday(),
        "weeks": WEEKS, "days": days, "dir": "arrive", "stn": out,
    }
    p = DST / f"arrive-{d0.weekday()}.json"
    p.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    n_tr = sum(len(v) for s in out.values() for v in s["from"].values())
    print(f"    역 {len(out)}개 · 열차 {n_tr}편 · {p.name} ({p.stat().st_size // 1024}KB)"
          + (f" · 제외 {len(skipped)}역" if skipped else ""))
    return len(out), n_tr


if len(sys.argv) > 1:
    build(sys.argv[1])
else:
    base = datetime.now() + timedelta(days=1)
    for k in range(7):
        build((base + timedelta(days=k)).strftime("%Y%m%d"))
    print(f"\n7개 요일 완료 → {DST}")
