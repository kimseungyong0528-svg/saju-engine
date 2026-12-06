// 결과 화면(청월식 웹툰 결과)의 사주표·대운표·용신 계산. 파이썬 엔진과 같은 규칙이다(제1조항):
// - 12운성: saju/analysis.py twelve_stage
// - 대운:   saju/luck.py daewoon (대운수 = 절까지 날수 ÷ 3, 반올림, 최소 1)
// - 용신:   saju/classics.py judge 의 yongsin(화기격 → 종격 → 급한 조후 → 통관 → 격국 상신 → 억부)
// 같은 답인지는 site/tests/detail.test.mjs 가 파이썬 정답표(site/tools/make_detail_fixture.py)로 확인한다.
import { STEMS, ELEMENTS, PILLAR_NAMES, tenGod, branchTenGod, strength, gyeokguk, elementStrength,
  computePillars, civilToUtc, dayPillarForDate } from './engine.mjs';

const STEM_ELEMENT = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4];
const BRANCH_ELEMENT = [4, 2, 0, 0, 2, 1, 1, 2, 3, 3, 2, 4];
const STEM_YANG = i => i % 2 === 0;
const list = fp => [fp.year, fp.month, fp.day, fp.hour];

export const TWELVE_STAGES = ['장생', '목욕', '관대', '건록', '제왕', '쇠', '병', '사', '묘', '절', '태', '양'];
const STAGE_START = { 0: 11, 2: 2, 4: 2, 6: 5, 8: 8, 1: 6, 3: 9, 5: 9, 7: 0, 9: 3 };
export function twelveStage(stem, branch) {
  const start = STAGE_START[stem];
  const step = STEM_YANG(stem) ? ((branch - start) % 12 + 12) % 12 : ((start - branch) % 12 + 12) % 12;
  return TWELVE_STAGES[step];
}

// 파이썬 round(): 0.5는 짝수 쪽으로
function pyRound(x) { const f = Math.floor(x), r = x - f; if (Math.abs(r - 0.5) < 1e-12) return f % 2 === 0 ? f : f + 1; return Math.round(x); }
const bisectRight = (arr, x) => { let lo = 0, hi = arr.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (x < arr[mid][0]) hi = mid; else lo = mid + 1; } return lo; };
const idx60 = p => { for (let i = 0; i < 60; i++) if (i % 10 === p.stem && i % 12 === p.branch) return i; return -1; };
const fromIndex = i => { const k = ((i % 60) + 60) % 60; return { stem: k % 10, branch: k % 12, ko: STEMS[k % 10] + ['자', '축', '인', '묘', '진', '사', '오', '미', '신', '유', '술', '해'][k % 12] }; };
const keyOf = fp => list(fp).map(p => p ? p.stem + '.' + p.branch : '-').join('|');

// 리포트(saju/chart.py)가 대운에 쓰는 출생 시각(UTC 분). 정확: 그 시각, 대략: 범위 시작, 모름: 그 날 첫 분 중 대표 명식과 같은 첫 시각.
export function birthUtc(data, person, solarDate, fp) {
  const [y, m, d] = (solarDate || person.birth).split('-').map(Number);
  const place = person.birthPlace || {};
  const lon = (['known', 'region-only'].includes(place.status) && data.regions[place.regionChoice || place.regionCode]) || data.defaultLon;
  let time = null;
  if (person.timeAccuracy === 'exact' && person.time) time = person.time;
  else if (person.timeAccuracy === 'approximate' && person.timeRange?.start) time = person.timeRange.start;
  if (time) { const [hh, mm] = time.split(':').map(Number); return civilToUtc(data, y, m, d, hh, mm); }
  const want = keyOf(fp), day = dayPillarForDate(y, m, d);
  const at = (hh, mm) => { const u = civilToUtc(data, y, m, d, hh, mm); const q = computePillars(data, u, lon, false); return [u, keyOf({ ...q, day })]; };
  const [u0, k0] = at(0, 0);
  if (k0 === want) return u0;
  for (let t = 1; t < 1440; t++) { const [u, k] = at(Math.floor(t / 60), t % 60); if (k === want) return u; }
  return u0;
}

export function daewoon(data, fp, utc, sex, count = 10) {
  const direction = STEM_YANG(fp.year.stem) === (sex === 'male') ? 1 : -1;
  // 절 시각은 초 단위(jieS)로 센다. 분 단위(jie)는 올림한 값이라 대운수가 경계에서 1 달라진다.
  const S = data.jieS, us = utc * 60;
  let i = 0; while (i < S.length && S[i] <= us) i++;
  const target = direction > 0 ? S[i] : S[i - 1];
  const days = Math.abs(target - us) / 86400, exact = days / 3;
  const number = Math.max(1, pyRound(exact));
  const tz = data.tz, off = tz[Math.max(0, bisectRight(tz, utc) - 1)][1];
  const birthLocalMs = (utc + off) * 60000;
  const ds = fp.day.stem, base = idx60(fp.month), periods = [];
  for (let k = 1; k <= count; k++) {
    const p = fromIndex(base + direction * k);
    const ageExact = Math.round(exact * 100) / 100 + (k - 1) * 10;   // 파이썬 start['exact_years'] 는 소수 둘째 자리로 반올림한 값
    const start = new Date(birthLocalMs + ageExact * 365.2425 * 86400000);
    periods.push({ order: k, ko: p.ko, stem: p.stem, branch: p.branch, ageFrom: number + (k - 1) * 10, ageTo: number + k * 10 - 1,
      startYear: start.getUTCFullYear(), stemGod: tenGod(ds, p.stem), branchGod: branchTenGod(ds, p.branch), stage: twelveStage(ds, p.branch) });
  }
  return { direction: direction > 0 ? '순행' : '역행', number, periods };
}

// ── 용신 (saju/classics.py judge) ──────────────────────────────
const GROUP_OFFSET = { 비겁: 0, 식상: 1, 재성: 2, 관성: 3, 인성: 4 };
const groupElement = (ds, g) => ELEMENTS[(STEM_ELEMENT[ds] + GROUP_OFFSET[g]) % 5];
const SEASON = { 2: '봄', 3: '봄', 4: '봄', 5: '여름', 6: '여름', 7: '여름', 8: '가을', 9: '가을', 10: '가을', 11: '겨울', 0: '겨울', 1: '겨울' };
const STEM_COMBINE = { '0,5': '토', '1,6': '금', '2,7': '수', '3,8': '목', '4,9': '화' };

function gods(fp) {
  const ds = fp.day.stem, c = {};
  list(fp).forEach((p, i) => { if (!p) return; if (i !== 2) c[tenGod(ds, p.stem)] = (c[tenGod(ds, p.stem)] || 0) + 1; const b = branchTenGod(ds, p.branch); c[b] = (c[b] || 0) + 1; });
  return c;
}
const n = (c, ...g) => g.reduce((a, x) => a + (c[x] || 0), 0);

function sangsinOf(gname, c, strong) {
  const gwan = n(c, '정관'), sal = n(c, '편관'), jae = n(c, '정재', '편재'), in_ = n(c, '정인', '편인'), sik = n(c, '식신'), sang = n(c, '상관');
  if (gname === '정관격') return jae && strong ? '재성' : in_ ? '인성' : (strong ? '재성' : '인성');
  if (gname === '편관격') return strong ? ((sik || sang) ? '식상' : '재성') : ((in_ || !(sik || sang)) ? '인성' : '식상');
  if (gname === '정재격' || gname === '편재격') return strong ? ((sik || sang) ? '식상' : '관성') : '비겁';
  if (gname === '정인격' || gname === '편인격') return (gwan || sal) ? '관성' : (strong ? '식상' : '관성');
  if (gname === '식신격') return (jae || !sal) ? '재성' : '식상';
  if (gname === '상관격') return strong ? '재성' : '인성';
  if (gname === '건록격') return (gwan || sal) ? '관성' : jae ? '재성' : '식상';
  return '관성';
}

function jong(fp, st, el) {
  const ds = fp.day.stem, c = gods(fp), me = STEM_ELEMENT[ds];
  if (st.score <= 25 && n(c, '비견', '겁재', '정인', '편인') === 0) {
    const shares = Object.fromEntries(['식상', '재성', '관성'].map(g => [g, el[groupElement(ds, g)]]));
    let top = '식상'; for (const g of ['재성', '관성']) if (shares[g] > shares[top]) top = g;
    const total = shares.식상 + shares.재성 + shares.관성 || 1;
    if (shares[top] / total >= 0.5) {
      const f = { 식상: ['식상', ['재성'], ['인성', '관성']], 재성: ['재성', ['식상', '관성'], ['비겁', '인성']], 관성: ['관성', ['재성'], ['식상', '비겁']] }[top];
      return { name: { 식상: '종아격', 재성: '종재격', 관성: '종살격' }[top], use: f[0], hee: f[1], gi: f[2] };
    }
    return { name: '종세격', use: '재성', hee: ['식상', '관성'], gi: ['인성', '비겁'] };
  }
  if (st.score >= 80 && n(c, '정관', '편관') === 0) {
    if (el[ELEMENTS[me]] >= el[groupElement(ds, '인성')]) return { name: '종왕격', use: '비겁', hee: ['인성', '식상'], gi: ['관성', '재성'] };
    return { name: '종강격', use: '인성', hee: ['비겁'], gi: ['재성', '식상'] };
  }
  return null;
}

function hwagi(fp) {
  const ds = fp.day.stem, L = list(fp);
  for (const i of [1, 3]) {
    const p = L[i]; if (!p) continue;
    const el = STEM_COMBINE[[Math.min(ds, p.stem), Math.max(ds, p.stem)].join(',')]; if (!el) continue;
    const e = ELEMENTS.indexOf(el);
    if (BRANCH_ELEMENT[fp.month.branch] !== e) continue;
    const breaker = (e + 3) % 5;
    if (L.some((q, j) => q && j !== 2 && j !== i && STEM_ELEMENT[q.stem] === breaker)) continue;
    const a = Math.min(ds, p.stem), b = Math.max(ds, p.stem);
    return { name: STEMS[a] + STEMS[b] + ' 합화' + el + '격', element: el, hee: ELEMENTS[(e + 4) % 5], gi: ELEMENTS[breaker] };
  }
  return null;
}

function johu(fp, el) {
  const mb = fp.month.branch, season = SEASON[mb], hwa = el.화, su = el.수;
  if (season === '겨울' || (mb === 2 && hwa < 10)) return { state: '한', need: ['화'], urgent: hwa < 8 };
  if (season === '여름') return { state: '난', need: ['수'], urgent: su < 8 };
  if (mb === 10 || (el.화 + el.토 >= 60 && su < 10)) return { state: '조', need: ['수'], urgent: su < 8 };
  if ((mb === 1 || mb === 4) && el.수 + el.금 >= 50 && hwa < 10) return { state: '습', need: ['화'], urgent: true };
  return { state: '평', need: [], urgent: false };
}

function tonggwan(el) {
  let best = null;
  for (let a = 0; a < 5; a++) { const b = (a + 2) % 5, va = el[ELEMENTS[a]], vb = el[ELEMENTS[b]];
    if (va >= 25 && vb >= 25 && (best === null || Math.min(va, vb) > best[0])) best = [Math.min(va, vb), a, b]; }
  if (!best) return null;
  const bridge = ELEMENTS[(best[1] + 1) % 5];
  return { bridge, present: el[bridge] >= 15 };
}

function eokbu(fp, st, sangsin) {
  const g = (...gs) => gs.map(x => groupElement(fp.day.stem, x));
  if (st.score >= 55) return [g(['식상', '재성', '관성'].includes(sangsin) ? sangsin : '식상')[0], g('식상', '재성', '관성'), g('인성', '비겁')];
  if (st.score <= 45) return [g('인성')[0], g('비겁'), g('재성', '관성')];
  return ['', [], []];
}

const uniq = a => [...new Set(a)];
export function yongsin(fp) {
  const ds = fp.day.stem, st = strength(fp), el = elementStrength(fp);
  const sang = sangsinOf(gyeokguk(fp).name, gods(fp), st.score >= 50), sangEl = groupElement(ds, sang);
  const jo = johu(fp, el), tg = tonggwan(el), hwa = hwagi(fp), jg = hwa ? null : jong(fp, st, el);
  const [ebUse, ebHee, ebGi] = eokbu(fp, st, sang);
  let use, method, hee, gi;
  if (hwa) { use = hwa.element; method = hwa.name; hee = [hwa.hee]; gi = [hwa.gi]; }
  else if (jg) { use = groupElement(ds, jg.use); method = jg.name; hee = jg.hee.map(x => groupElement(ds, x)); gi = jg.gi.map(x => groupElement(ds, x)); }
  else if (jo.urgent) { use = jo.need[0]; method = '조후'; hee = [...ebHee, ...(ebUse ? [ebUse] : [])].filter(e => e !== use); gi = ebGi.filter(e => e !== use); }
  else if (tg && !tg.present) { use = tg.bridge; method = '통관'; hee = ebHee.filter(e => e !== use); gi = ebGi.filter(e => e !== use); }
  else {
    const weak = new Set([groupElement(ds, '인성'), groupElement(ds, '비겁')]);
    const agrees = (st.score > 45 && !weak.has(sangEl)) || (st.score < 55 && weak.has(sangEl));
    if (agrees) { use = sangEl; method = '격국 상신'; } else { use = ebUse || sangEl; method = '억부'; }
    hee = ebHee.filter(e => e !== use); gi = ebGi.filter(e => e !== use);
  }
  const tooMuch = { 난: '화', 조: '화', 한: '수', 습: '수' }[jo.state];
  if (tooMuch && tooMuch !== use && (jo.urgent || method === '조후')) { hee = hee.filter(e => e !== tooMuch); gi = [...gi, tooMuch]; }
  return { element: use, method, heesin: uniq(hee), gisin: uniq(gi.filter(e => e !== use)) };
}

// 오행 개수(여덟 글자: 천간 + 지지 본 오행), saju/analysis.py element_counts
export function elementCounts(fp) {
  const c = [0, 0, 0, 0, 0];
  list(fp).forEach(p => { if (!p) return; c[STEM_ELEMENT[p.stem]]++; c[BRANCH_ELEMENT[p.branch]]++; });
  return Object.fromEntries(ELEMENTS.map((e, i) => [e, c[i]]));
}
export { PILLAR_NAMES };

// 재물사주 '돈 버는 형'·'투자 성향' (saju/report/wealth.py _money_type · _risk 와 같다. 리포트 2장 표에 그대로 나온다)
const godN = (fp, god) => list(fp).reduce((a, p, i) => !p ? a : a + (i !== 2 && tenGod(fp.day.stem, p.stem) === god) + (branchTenGod(fp.day.stem, p.branch) === god), 0);
const GROUP_GODS = { 비겁: ['비견', '겁재'], 식상: ['식신', '상관'], 재성: ['편재', '정재'], 관성: ['편관', '정관'], 인성: ['편인', '정인'] };
const groupN = (fp, g) => GROUP_GODS[g].reduce((a, x) => a + godN(fp, x), 0);
export function moneyType(fp) {
  const jae = groupN(fp, '재성'), sik = groupN(fp, '식상');
  const weak = ['신약', '극신약'].includes(strength(fp).label);
  if (jae >= 3 && weak) return '체력이 먼저인 형';
  if (jae === 0) return '운에서 들어오는 돈형';
  if (sik >= 2) return '재능이 돈이 되는 형';
  if (godN(fp, '편재') > godN(fp, '정재')) return '큰 흐름을 잡는 형';
  return '꾸준히 쌓는 형';
}
export function riskType(fp) {
  const bold = godN(fp, '편재') + godN(fp, '상관') + godN(fp, '겁재');
  const safe = godN(fp, '정재') + godN(fp, '정관') + groupN(fp, '인성');
  return bold > safe + 1 ? '도전형' : safe > bold + 1 ? '안정형' : '균형형';
}

// 연애사주 결과 화면의 '연애 유형'·'연애 성향'. saju/report/romance.py love_type·love_risk 와 같은 규칙(제1조항).
// 배우자 별: 남자 = 재성, 여자 = 관성.
export function loveType(fp, sex) {
  const spouse = groupN(fp, sex === 'male' ? '재성' : '관성');
  const bold = sex === 'male' ? godN(fp, '편재') > godN(fp, '정재') : godN(fp, '편관') > godN(fp, '정관');
  if (spouse === 0) return '운에서 인연이 오는 형';
  if (groupN(fp, '식상') >= 2) return '마음을 표현하는 형';
  if (bold) return '먼저 다가가는 형';
  return '천천히 깊어지는 형';
}
export function loveRisk(fp) {
  const bold = godN(fp, '상관') + godN(fp, '편관') + godN(fp, '겁재');
  const safe = godN(fp, '정관') + godN(fp, '정재') + groupN(fp, '인성');
  return bold > safe + 1 ? '직진형' : safe > bold + 1 ? '신중형' : '균형형';
}
