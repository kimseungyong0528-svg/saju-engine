"""결과 화면 사주표·대운표·용신 계산기(site/public/assets/free/detail.mjs)가 파이썬 엔진과 같은 답을 내는지
비교할 정답표를 만든다 → site/tests/fixtures/detail-parity.json (정확 300 · 모름 100 · 대략 100 · 절기 날 100)

예) python site/tools/make_detail_fixture.py
"""

import json
import random
from datetime import date, timedelta
from pathlib import Path

from saju import astro
from saju.analysis import twelve_stage
from saju.chart import analyze_person
from saju.regions import REGIONS
from saju.timeutil import SEOUL_TZ
from saju.report import romance, wealth

OUT = Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "detail-parity.json"


def main() -> None:
    g = random.Random(20261205)
    codes = [c for c in REGIONS if not c.startswith("legacy")]
    cases = []
    while len(cases) < 600:
        k = len(cases)
        kind = "exact" if k < 300 else "unknown" if k < 400 else "approximate" if k < 500 else "term"
        d = date(1940, 1, 1) + timedelta(days=g.randrange(365 * 86))
        if kind == "term":
            d = g.choice(astro.solar_terms(g.randrange(1941, 2025)))[0].astimezone(SEOUL_TZ).date()
        t = f"{g.randrange(24):02d}:{g.randrange(60):02d}"
        person = {"name": "하늘", "sex": g.choice(["male", "female"]), "birth": d.isoformat(), "calendar": "solar",
                  "timeAccuracy": "exact", "time": t, "birthPlace": {"status": "known", "regionChoice": g.choice(codes)}}
        if kind in ("unknown", "term"):
            person.update(timeAccuracy="unknown", time=None)
        if kind == "approximate":
            h, mi = map(int, t.split(":"))
            e = h * 60 + mi + g.randrange(30, 240)
            person.update(timeAccuracy="approximate", time=None,
                          timeRange={"start": t, "end": f"{e // 60 % 24:02d}:{e % 60:02d}", "endDayOffset": int(e >= 1440)})
        r = analyze_person(person)
        if r["variant_count"] != 1 and kind == "exact":
            continue
        v = r["variants"][0]
        an = v["analysis"]
        fp = v["pillars"] if "pillars" in v else None
        dw = an["daewoon"]
        ys = an["classics"]["yongsin"]
        stages = [row.get("twelve_stage") for row in an["pillars"]]
        f = {"ten_god_groups": [{"group": g, "n": n} for g, n in an["ten_god_groups"].items()],
             "pillars": an["pillars"], "strength": an["strength"], "person": {"sex": person["sex"]}}
        cases.append({
            "money": [wealth._money_type(f)[0], wealth._risk(f)],
            "love": [romance.love_type(f)[0], romance.love_risk(f)],
            "person": person,
            "key": v["key"],
            "stages": stages,
            "counts": an["elements"]["count"],
            "daewoon": {"direction": dw["direction"], "number": dw["start"]["number"],
                        "periods": [[p["ganzhi"], p["age_from"], p["start_year"]] for p in dw["periods"]]},
            "yongsin": {"element": ys["element"], "method": ys["method"], "heesin": ys["heesin"], "gisin": ys["gisin"]},
        })
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(cases, ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"{len(cases)}건 → {OUT}")


if __name__ == "__main__":
    main()
