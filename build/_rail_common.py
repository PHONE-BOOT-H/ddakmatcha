# -*- coding: utf-8 -*-
"""(build_stations_in.py 가 공용으로 쓰는 설정·호출부)

왜 미리 만드나 — 코레일이 여는 미래 시각표(운행계획)는 시발 열차만 준다.
광주송정은 시발이 12편인데 실제 정차는 40편이다. 나머지 3/4는 과거 실적으로 복원한다.
같은 요일 4주를 대조하면 광주송정은 38편 중 36편이 시각 편차 3분 이내(중간값 1분)다.
다만 역마다 다르다 — 천안 70편 중 39편, 동대구 110편 중 72편. 열차가 잦은 역일수록 흔들린다.
(같은 방식으로 API를 다시 불러 재현 가능)

호출을 아끼는 지점: 서울역·용산역 '도착' 실적은 모든 출발역이 공용이다.
6주 x 2역 = 12회만 받아 재사용하고, 역별로는 출발 실적만 6회씩 받는다.

요일마다 시각표가 다르므로 7개 요일치를 각각 만든다(stations-0.json ~ stations-6.json, 0=월).
호출량은 63역 x 6주 x 7요일 + 허브 84 = 약 2,700회로 개발계정 하루 한도(10,000) 안이다.

  python build_stations.py            # 7개 요일 전부
  python build_stations.py 20260806   # 그 날짜의 요일 하나만
"""
import json
import os
import statistics
import sys
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parents[1]
KEY = os.environ.get("DATA_GO_KR_KEY")
if not KEY:
    env = ROOT.parent / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            if line.startswith("DATA_GO_KR_KEY"):
                KEY = line.split("=", 1)[1].strip()
if not KEY:
    sys.exit("DATA_GO_KR_KEY 없음")

API = "https://apis.data.go.kr/B551457/run/v2/travelerTrainRunInfo2"
HUBS = ["서울", "용산"]          # 공항철도를 탈 수 있는 도착역
WEEKS = int(os.environ.get("WEEKS", 6))

# 수도권 밖 주요역. 상행 정차 편수 상위에서 고르되, 서울·용산·광명·영등포·수원 등
# 이미 서울권인 역은 출발지로서 의미가 없어 뺀다.
STATIONS = [
    "부산", "구포", "물금", "밀양", "삼랑진", "울산", "북울산", "태화강", "경주", "포항",
    "동대구", "대구", "경산", "청도", "하양", "왜관", "구미", "김천", "김천구미", "영동",
    "대전", "서대전", "신탄진", "계룡", "논산", "조치원", "오송", "천안", "천안아산",
    "익산", "김제", "정읍", "장성", "광주송정", "나주", "목포",
    "전주", "남원", "곡성", "구례구", "순천", "여천", "여수엑스포",
    "마산", "창원", "창원중앙", "진영", "진주",
    "원주", "만종", "서원주", "제천", "영주", "안동", "강릉", "동해", "평창", "횡성",
    "춘천", "양평", "홍성", "예산", "온양온천", "아산",
]


def call(params, tries=3):
    q = dict(params)
    q["serviceKey"] = KEY
    url = API + "?" + urllib.parse.urlencode(q, safe=":")
    for k in range(tries):
        try:
            with urllib.request.urlopen(
                urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=60
            ) as r:
                return r.read().decode("utf-8", "ignore")
        except Exception:
            if k == tries - 1:
                return ""
    return ""


def rows(body):
    try:
        it = json.loads(body)["response"]["body"]["items"]
    except Exception:
        return []
    if isinstance(it, dict):
        it = it.get("item") or []
    return it if isinstance(it, list) else [it]


def fetch_day(day, station):
    return rows(call({
        "cond[run_ymd::GTE]": day, "cond[run_ymd::LTE]": day,
        "cond[stn_nm::EQ]": station, "pageNo": 1, "numOfRows": 10000, "returnType": "JSON",
    }))


def mins(dt):
    return int(dt[11:13]) * 60 + int(dt[14:16])


