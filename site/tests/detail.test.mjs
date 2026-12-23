// 결과 화면(청월식) 사주표 12운성·오행 개수·대운·용신이 리포트(파이썬)와 같은지(제1조항).
// 정답표: python site/tools/make_detail_fixture.py
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as eng from '../public/assets/free/engine.mjs';
import { twelveStage, daewoon, birthUtc, yongsin, elementCounts, moneyType, riskType, loveType, loveRisk } from '../public/assets/free/detail.mjs';

const data = JSON.parse(readFileSync(new URL('../public/assets/free/saju-data.json', import.meta.url)));
const cases = JSON.parse(readFileSync(new URL('./fixtures/detail-parity.json', import.meta.url)));
const list = fp => [fp.year, fp.month, fp.day, fp.hour];

test('결과 화면 사주표·대운·용신 = 리포트 (600건)', () => {
  let bad = [];
  for (const c of cases) {
    const fp = eng.chartFromPerson(data, c.person, c.person.birth);
    const stages = list(fp).map(p => p ? twelveStage(fp.day.stem, p.branch) : null);
    const dw = daewoon(data, fp, birthUtc(data, c.person, c.person.birth, fp), c.person.sex);
    const ys = yongsin(fp);
    const got = {
      money: [moneyType(fp), riskType(fp)], love: [loveType(fp, c.person.sex), loveRisk(fp)], stages, counts: elementCounts(fp),
      daewoon: { direction: dw.direction, number: dw.number, periods: dw.periods.map(p => [p.ko, p.ageFrom, p.startYear]) },
      yongsin: { element: ys.element, method: ys.method, heesin: ys.heesin, gisin: ys.gisin },
    };
    const want = { money: c.money, love: c.love, stages: c.stages, counts: c.counts, daewoon: c.daewoon, yongsin: c.yongsin };
    try { assert.deepEqual(got, want); } catch { bad.push({ person: c.person, got, want }); }
  }
  if (bad.length) console.log(JSON.stringify(bad.slice(0, 3), null, 1));
  assert.equal(bad.length, 0, `${bad.length}건 다름`);
});
