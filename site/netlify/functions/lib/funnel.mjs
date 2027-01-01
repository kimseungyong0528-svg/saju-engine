// 일별 단계 집계(사장님 2027-01-01 "이 단계 일별 단계, 4시간마다 한번 집계").
// 프로필 링크를 누른 손님이 그날 어디까지 갔는지 센다: 링크 → 무료 결과 → 상세 → 결제 화면 → 결제하기 → 결제.
// 손님 화면이 무작위 번호(v)와 단계 이름만 보낸다. 이름·생일·이메일·IP는 저장하지 않는다.
// 단계는 모두 '링크를 누른 날'에 붙인다(다음 날 새벽에 이어서 봐도 그 전날 손님).
import { createHmac } from 'node:crypto';

export const STEPS = ['link', 'free', 'detail', 'pay', 'press', 'paid'];
const SEND = ['link', 'free', 'detail', 'pay', 'press', 'order'];
const H = 3600_000, DAY = 24 * H;
const BOT = /bot|crawl|spider|facebookexternalhit|facebookcatalog|meta-external|page-preview|kakaotalk-scrap|headless/i;
export const kstDay = t => new Date(new Date(t).getTime() + 9 * H).toISOString().slice(0, 10);

// 이 프로그램을 켜기 전 날짜: 넷리파이 서버 기록으로 직접 센 숫자(같은 사람 한 번, 사장님 폰·로봇 뺌).
// 켠 날(2027-01-01)은 켜기 전까지의 숫자이고, 켠 뒤 숫자를 더한다.
export const BEFORE = {
  '2026-12-31': { link: 50, free: 40, detail: 23, pay: 3, press: 0, paid: 0 },
  '2027-01-01': { link: 414, free: 354, detail: 196, pay: 22, press: 1, paid: 1 },
};

// 한국 시각 0·4·8·12·16·20시
export const nextAt = now => new Date((Math.floor((now.getTime() + 9 * H) / (4 * H)) + 1) * 4 * H - 9 * H);

const ipHash = (env, ip) => createHmac('sha256', env.WORKER_SECRET || '').update(`owner-ip:${ip}`).digest('hex').slice(0, 24);

// 스튜디오를 연 인터넷은 사장님 것으로 보고 손님 수에서 뺀다(주소 그대로가 아니라 알아볼 수 없는 값으로 남긴다).
export async function rememberOwner(store, env, ip) {
  if (!ip || !env.WORKER_SECRET) return;
  const h = ipHash(env, ip), list = (await store.get('funnel/owner')) || [];
  if (list[0] === h) return;
  await store.set('funnel/owner', [h, ...list.filter(x => x !== h)].slice(0, 5));
}

// 손님 화면이 보낸 단계 하나를 적는다. 같은 사람의 같은 단계는 같은 자리에 적혀 한 번만 세어진다.
export async function recordStep(store, env, b, { ip = '', ua = '', owner = false, now = new Date() } = {}) {
  if (!b || !/^[a-f0-9]{16}$/.test(b.v || '') || !SEND.includes(b.s)) return false;
  const today = kstDay(now), yesterday = kstDay(now.getTime() - DAY);
  if (b.d !== today && !(b.d === yesterday && b.s !== 'link')) return false;
  if (owner || BOT.test(ua)) return false;
  if (ip && ((await store.get('funnel/owner')) || []).includes(ipHash(env, ip))) return false;
  if (b.s === 'order') {
    if (!/^[a-f0-9-]{36}$/.test(b.o || '')) return false;
    await store.set(`step/${b.d}/${b.v}/order-${b.o}`, 1);
  } else await store.set(`step/${b.d}/${b.v}/${b.s}`, 1);
  return true;
}

export async function countDay(store, orderStore, day) {
  const who = Object.fromEntries(STEPS.map(s => [s, new Set()]));
  for (const key of await store.list(`step/${day}/`)) {
    const [, , v, s] = key.split('/');
    if (s.startsWith('order-')) { const o = await orderStore.get(`orders/${s.slice(6)}`); if (o?.paidAt && !o.testOnly) who.paid.add(v); }
    else who[s]?.add(v);
  }
  // 링크를 누른 기록이 있는 손님만 센다(전송이 빠진 사람 때문에 뒤 단계가 앞 단계보다 많아지지 않게)
  const out = {};
  for (const s of STEPS) out[s] = [...who[s]].filter(v => who.link.has(v)).length;
  const b = BEFORE[day];
  if (b) for (const s of STEPS) out[s] += b[s];
  return out;
}

// 4시간마다: 오늘과 어제를 다시 세고(어제 손님이 오늘 결제할 수 있다), 사흘 지난 낱개 기록은 지운다.
export async function runFunnel(store, orderStore, now = new Date()) {
  const table = (await store.get('funnel/table')) || { days: {} };
  for (const [d, v] of Object.entries(BEFORE)) table.days[d] ||= { ...v };
  for (const t of [now.getTime() - DAY, now.getTime()]) { const d = kstDay(t); table.days[d] = await countDay(store, orderStore, d); }
  table.at = now.toISOString();
  await store.set('funnel/table', table);
  const old = kstDay(now.getTime() - 3 * DAY);
  for (const key of await store.list('step/')) if (key.split('/')[1] < old) await store.delete(key);
  return table;
}

export async function readFunnel(store, now = new Date()) {
  const t = (await store.get('funnel/table')) || { days: { ...BEFORE }, at: null };
  return { at: t.at, next: nextAt(now).toISOString(), days: Object.entries(t.days).sort((a, b) => b[0].localeCompare(a[0])).map(([date, v]) => ({ date, ...v })) };
}
