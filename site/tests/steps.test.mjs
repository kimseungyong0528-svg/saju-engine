// 일별 단계 집계(사장님 2027-01-01): 프로필 링크 손님이 어디까지 갔는지 4시간마다 센다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeApi, memoryStore } from '../netlify/functions/lib/api.mjs';
import { countDay, recordStep, runFunnel, readFunnel, nextAt, rememberOwner, BEFORE, STEPS } from '../netlify/functions/lib/funnel.mjs';

const env = { WORKER_SECRET: 'w', STUDIO_PASSWORD: 'pw' };
const NOW = new Date('2027-01-05T03:00:00Z'), D = '2027-01-05';
const v = n => String(n).padStart(16, '0'), O = '11111111-1111-1111-1111-111111111111';
const put = (s, n, step, x = {}) => recordStep(s, env, { v: v(n), d: D, s: step, ...x }, { now: NOW, ...x.ctx });

test('같은 사람은 단계마다 한 번, 링크를 누른 손님만, 결제는 주문 기록으로 센다', async () => {
  const s = memoryStore(), orders = memoryStore();
  for (const n of [1, 1, 2, 3]) await put(s, n, 'link');
  await put(s, 1, 'free'); await put(s, 1, 'free'); await put(s, 2, 'free'); await put(s, 9, 'free');
  await put(s, 1, 'detail'); await put(s, 1, 'pay'); await put(s, 1, 'press'); await put(s, 1, 'order', { o: O });
  assert.deepEqual(await countDay(s, orders, D), { link: 3, free: 2, detail: 1, pay: 1, press: 1, paid: 0 });
  await orders.set(`orders/${O}`, { paidAt: NOW.toISOString(), testOnly: true });
  assert.equal((await countDay(s, orders, D)).paid, 0);
  await orders.set(`orders/${O}`, { paidAt: NOW.toISOString() });
  assert.equal((await countDay(s, orders, D)).paid, 1);
});
test('로봇, 사장님 인터넷, 스튜디오에 로그인한 기기, 엉뚱한 값은 세지 않는다', async () => {
  const s = memoryStore();
  await rememberOwner(s, env, '1.2.3.4');
  assert.ok(!JSON.stringify([...s.data]).includes('1.2.3.4'));
  assert.equal(await put(s, 1, 'link', { ctx: { ip: '1.2.3.4' } }), false);
  assert.equal(await put(s, 1, 'link', { ctx: { ua: 'facebookexternalhit/1.1' } }), false);
  assert.equal(await put(s, 1, 'link', { ctx: { owner: true } }), false);
  assert.equal(await recordStep(s, env, { v: 'x/../y', d: D, s: 'link' }, { now: NOW }), false);
  assert.equal(await recordStep(s, env, { v: v(1), d: '2026-12-01', s: 'link' }, { now: NOW }), false);
  assert.equal(await put(s, 1, 'paid'), false);
  assert.equal(await put(s, 1, 'link', { ctx: { ip: '5.6.7.8', ua: 'Instagram' } }), true);
});
test('자정을 넘긴 손님은 링크를 누른 날에 붙고, 집계는 어제도 다시 센다', async () => {
  const s = memoryStore(), orders = memoryStore();
  await put(s, 1, 'link');
  const next = new Date('2027-01-05T16:00:00Z');   // 한국 1월 6일 새벽 1시
  assert.equal(await recordStep(s, env, { v: v(1), d: D, s: 'detail' }, { now: next }), true);
  const t = await runFunnel(s, orders, new Date('2027-01-05T19:00:00Z'));
  assert.equal(t.days[D].detail, 1); assert.equal(t.days['2027-01-06'].link, 0);
  await runFunnel(s, orders, new Date('2027-01-10T03:00:00Z'));
  assert.equal((await s.list('step/')).length, 0);
  const r = await readFunnel(s, NOW);
  assert.equal(r.days.find(d => d.date === D).detail, 1);   // 낱개 기록을 지워도 그날 숫자는 남는다
  assert.equal(r.days[0].date, '2027-01-10');
});
test('켜기 전 날짜의 숫자와 켠 날의 더하기', async () => {
  const s = memoryStore(), now = new Date('2027-01-01T14:00:00Z');
  await recordStep(s, env, { v: v(1), d: '2027-01-01', s: 'link' }, { now });
  const t = await runFunnel(s, memoryStore(), now);
  assert.equal(t.days['2027-01-01'].link, BEFORE['2027-01-01'].link + 1);
  assert.deepEqual(t.days['2026-12-31'], BEFORE['2026-12-31']);
});
test('다음 집계는 한국 시각 0·4·8·12·16·20시, 예약 시간도 같다', () => {
  assert.equal(nextAt(new Date('2027-01-01T11:30:00Z')).toISOString(), '2027-01-01T15:00:00.000Z');
  assert.equal(nextAt(new Date('2027-01-01T15:00:00Z')).toISOString(), '2027-01-01T19:00:00.000Z');
  assert.ok(fs.readFileSync(new URL('../netlify/functions/funnel.mjs', import.meta.url), 'utf8').includes("'0 3,7,11,15,19,23 * * *'"));
});
test('스튜디오 표는 로그인해야 보이고, 단계는 로그인 없이 보낼 수 있다', async () => {
  const studioStore = memoryStore(), api = makeApi({ store: memoryStore(), studioStore, services: {}, env });
  const req = (m, p, b, h = {}) => api(new Request('https://x.test' + p, { method: m, headers: { 'Content-Type': 'application/json', ...h }, body: b && JSON.stringify(b) }));
  assert.equal((await req('GET', '/api/studio/steps')).status, 401);
  const cookie = (await req('POST', '/api/studio/login', { password: 'pw' })).headers.get('set-cookie').split(';')[0];
  const r = await (await req('GET', '/api/studio/steps', null, { cookie })).json();
  assert.ok(r.next && r.days.length >= 2 && STEPS.every(k => k in r.days[0]));
  const d = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  assert.equal((await req('POST', '/api/step', { v: v(1), d, s: 'link' })).status, 204);
  assert.equal((await studioStore.list(`step/${d}/`)).length, 1);
  await req('POST', '/api/step', { v: v(2), d, s: 'link' }, { cookie });
  assert.equal((await studioStore.list(`step/${d}/`)).length, 1);
});
test('손님 화면: 링크·무료 결과·상세·결제 화면·결제하기·주문에서 단계를 보낸다', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes("uStep('link')") && html.includes("uStep('order',body.orderId)"));
  for (const e of ['taster_result', 'cw_result', 'view_preview', 'view_checkout', 'add_payment_info']) assert.ok(html.includes(`uTrack('${e}'`) && html.includes(`${e}:'`));
});
