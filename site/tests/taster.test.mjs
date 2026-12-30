import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as eng from '../public/assets/free/engine.mjs';

const data = JSON.parse(readFileSync(new URL('../public/assets/free/saju-data.json', import.meta.url)));
const all = JSON.parse(readFileSync(new URL('./fixtures/taster-parity.json', import.meta.url)));
const cases = all.filter(c => !c.edge);   // 경계 근처 정확 시간 100건(edge)은 경계 안내 검사에만 쓴다
const T = JSON.parse(readFileSync(new URL('../public/assets/free/texts.json', import.meta.url)));

test('맛보기 계산기가 파이썬 사주 엔진과 같은 명식·분석을 낸다', () => {
  const bad = [];
  for (const c of cases) {
    const fp = eng.chartFromPerson(data, c.person, c.person.birth);
    const key = [fp.year, fp.month, fp.day, fp.hour].map(p => p ? p.ko : '??').join(' ');
    const an = eng.analyze(fp);
    const got = {
      key, groups: an.groups, strength: an.strength.score, gyeokguk: an.gyeokguk.name,
      shinsal: an.shinsal.map(s => s.name + '|' + s.pillar).sort(),
    };
    const want = { key: c.key, groups: c.groups, strength: c.strength, gyeokguk: c.gyeokguk, shinsal: c.shinsal };
    const elOk = eng.ELEMENTS.every(e => Math.abs(an.elements[e] - c.elements[e]) <= 0.1001);
    try { assert.deepEqual(got, want); assert.ok(elOk, 'elements'); } catch { bad.push({ birth: c.person.birth, time: c.person.time, got, want }); }
  }
  assert.equal(bad.length, 0, JSON.stringify(bad.slice(0, 3), null, 1));
});

test('맛보기 결과: 좋은 운 3개·조심할 운 3개, 빈칸 없는 글, 파이썬(결제 리포트 쪽)과 같은 결과', async () => {
  const { reading } = await import('../public/assets/free/taster.mjs');
  const ids = new Set(['newyear', 'romance', 'intimate', 'reunion', 'wealth', 'lifetime']);   // 파는 6가지만(사장님 2026-12-30)
  for (const c of cases) {
    const r = reading(eng.chartFromPerson(data, c.person, c.person.birth), c.person, T);
    assert.equal(r.good.length, 3); assert.equal(r.bad.length, 3);
    const all = [...r.good, ...r.bad];
    assert.equal(new Set(all.map(a => a.id)).size, 6);
    for (const a of all) {
      assert.ok(ids.has(a.product));
      assert.ok(!/[{}]|undefined|NaN/.test(a.text), a.text);
      assert.ok(!/참고용|재미로/.test(a.text));
      assert.ok(a.hook && !/[{}]|undefined|NaN/.test(a.hook), a.hook);
      // 후킹 적정선(사장님 2026-10-27): 반발심이 들 만큼 겁주는 말은 쓰지 않는다. docs/free-taster.md
      assert.ok(!/돌이킬/.test(a.hook), a.hook);
    }
    const pick = x => x.map(a => [a.id, a.reason, a.text, a.hook]);
    assert.deepEqual({ good: pick(r.good), bad: pick(r.bad), scores: r.scores },
      { good: pick(c.reading.good), bad: pick(c.reading.bad), scores: c.reading.scores }, c.person.birth + ' ' + c.person.time);
    assert.ok(r.chart.columns.length === 4 && r.chart.elements.length === 5);
  }
});

test('파는 6가지만 모두 한 번씩 순위에 나오고, 근거와 반대되는 기본 글은 나오지 않는다(사장님 2026-12-30)', async () => {
  const { reading, areaParts } = await import('../public/assets/free/taster.mjs');
  const six = ['intimate', 'lifetime', 'newyear', 'reunion', 'romance', 'wealth'];
  for (const c of cases) {
    const fp = eng.chartFromPerson(data, c.person, c.person.birth), r = reading(fp, c.person, T);
    assert.deepEqual([...r.good, ...r.bad].map(a => a.id).sort(), six);
    assert.deepEqual(Object.keys(r.scores).sort(), six);
    for (const [items, other] of [[r.good, 'bad'], [r.bad, 'good']]) for (const a of items) {
      if (a.id !== 'lifetime' && a.reason.includes('_base_')) assert.equal(areaParts(fp, c.person, T, a.id)[other], null, `${c.person.birth} ${a.reason}`);
    }
  }
});

test('결제 전 이야기 화면: 상품별 점수 글과 해·달 지도가 파이썬(결제 리포트 쪽)과 같다', async () => {
  const { areaView, areaParts } = await import('../public/assets/free/taster.mjs');
  const { luckMap } = await import('../public/assets/free/reveal.mjs');
  for (const c of cases) {
    const fp = eng.chartFromPerson(data, c.person, c.person.birth);
    for (const [id, want] of Object.entries(c.areas)) {
      const a = areaView(fp, c.person, T, id);
      assert.deepEqual({ id: a.id, score: a.score, reason: a.reason, text: a.text, hook: a.hook, sign: a.sign }, want, c.person.birth + ' ' + id);
    }
    for (const [id, want] of Object.entries(c.parts)) assert.deepEqual(areaParts(fp, c.person, T, id), want, c.person.birth + ' parts ' + id);
    for (const [pid, want] of Object.entries(c.maps)) {
      const m = luckMap(fp, c.person.sex, pid, T);
      assert.deepEqual(m, want, c.person.birth + ' ' + pid);
      // 지도마다 좋은 표시가 적어도 하나 있어야 화면이 비지 않는다
      assert.ok(Object.keys(m.good).length > 0 || pid === 'reunion' || pid === 'intimate', pid + ' 좋은 표시 없음');
    }
  }
});

test('두 사람 궁합 점수(연인궁합·재회사주 결제 전 화면)가 파이썬 리포트와 같다', async () => {
  const { pairScore } = await import('../public/assets/free/reveal.mjs');
  const bad = [];
  for (const c of cases) {
    const o = cases[c.pair.with];
    const got = pairScore(eng.chartFromPerson(data, c.person, c.person.birth), eng.chartFromPerson(data, o.person, o.person.birth)).score;
    if (got !== c.pair.score) bad.push({ me: c.person.birth, other: o.person.birth, got, want: c.pair.score });
  }
  assert.equal(bad.length, 0, JSON.stringify(bad.slice(0, 3)));
});

test('태어난 시각 경계 안내(결제 전 화면 STEP 1)가 리포트 사주표와 같다', async () => {
  const { boundaryLines } = await import('../public/assets/free/reveal.mjs');
  const bad = [];
  for (const c of all) {
    const got = boundaryLines(data, c.person, c.person.birth);
    try { assert.deepEqual(got, c.boundary); } catch { bad.push({ birth: c.person.birth, time: c.person.time, got, want: c.boundary }); }
  }
  assert.equal(bad.length, 0, JSON.stringify(bad.slice(0, 3)));
});

test("무료 사주 첫 화면 '어떤 게 궁금해서 오셨나요?'는 파는 6가지이고, 결과 칸과 빠짐없이 이어진다", async () => {
  const { AREA_ORDER } = await import('../public/assets/free/taster.mjs');
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const list = html.match(/const TASTER_TOPICS=(\[\[.*?\]\]);/);
  assert.ok(list, '고르는 목록을 찾지 못했어요');
  const ids = [...list[1].matchAll(/\['(\w+)','/g)].map(m => m[1]);
  assert.deepEqual([...ids].sort(), [...AREA_ORDER].sort());
  for (const id of ids) assert.equal(T.AREAS[id].product, id);
  // 사이트에 들어가는 코드와 원본(tools/taster_page.js)이 같아야 다시 만들어도 되돌아가지 않는다.
  const src = readFileSync(new URL('../tools/taster_page.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const cut = t => t.slice(t.indexOf('const TASTER_TOPICS='), t.indexOf('function tasterPage('));
  assert.ok(cut(src).length > 500);
  assert.equal(cut(html), cut(src));
});

test('무료 사주에서 바로 온 손님은 질문 답이 비어도 접수되고, 틀린 답은 막는다 (사장님 2026-12-30)', async () => {
  const { evaluateIntake } = await import('../netlify/functions/lib/intake.mjs');
  const self = { schemaVersion: 3, name: '홍길동', birth: '1987-03-15', solarDate: '1987-03-15', calendar: 'solar', leap: false, leapStatus: 'not_applicable', timeAccuracy: 'unknown', time: '', unknown: true, timeRange: null, birthPlace: { status: 'unknown', countryCode: 'KR', countryName: '대한민국', regionChoice: null, regionCode: null, regionName: null, districtCode: null, city: null, inputMode: null }, sex: 'female' };
  for (const productId of ['newyear', 'wealth', 'romance', 'lifetime', 'reunion', 'intimate'])
    assert.equal(evaluateIntake({ productId, self, partner: { ...self, sex: 'male' }, answers: {} }).inputAccepted, true, productId);
  assert.equal(evaluateIntake({ productId: 'wealth', self, answers: { occupation: '없는 답' } }).code, 'QUESTION_REQUIRED');
  assert.equal(evaluateIntake({ productId: 'wealth', self, answers: {} }, { needAnswers: true }).code, 'QUESTION_REQUIRED');
});

test('인스타 프로필 링크로 홈에 온 손님만 질문 화면으로 바로 간다 (사장님 2026-12-30)', () => {
  const page = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const src = page.match(/function igProfileVisit\(href,ref\)\{.*\}/)[0];
  const f = new Function(src + ';return igProfileVisit')();
  const H = 'https://unmyeong-saju.com/', IG = 'https://l.instagram.com/';
  assert.equal(f(H + '?utm_source=ig&utm_medium=social&utm_content=link_in_bio&fbclid=abc', ''), true);
  assert.equal(f(H + '?fbclid=abc', IG), true);
  assert.equal(f(H, 'https://www.instagram.com/'), true);
  assert.equal(f(H, ''), false);
  assert.equal(f(H, 'https://www.google.com/'), false);
  assert.equal(f(H, 'https://notinstagram.com/'), false);
  assert.equal(f(H + '?utm_source=instagram&utm_medium=dm&utm_campaign=village01', IG), false);
  assert.equal(f(H + '?from=f', IG), false);
  assert.equal(f(H + '?coupon=UNM-ABC234', IG), false);
  assert.equal(f(H + '#/f/wealth/intro', IG), false);
  assert.equal(f(H + 'p/newyear/?fbclid=a', IG), false);
});
