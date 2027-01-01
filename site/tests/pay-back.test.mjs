// 2027-01-02 결제창에서 취소한 손님을 결제 화면으로 바로 돌려보내기.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const os = fs.readFileSync(new URL('../public/order-status.html', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const code = os.slice(os.indexOf('function forgetAttempt('), os.indexOf('const esc=v=>'));
const run = (items, v) => {
  const m = new Map(Object.entries(items)), went = [], title = {};
  const ss = { getItem: k => m.get(k) ?? null, setItem: (k, x) => m.set(k, x), removeItem: k => m.delete(k) };
  const f = new Function('sessionStorage', 'location', '$', code + ';return {forgetAttempt,returnToPay}')(ss, { replace: u => went.push(u) }, () => title);
  f.forgetAttempt(v); return { back: f.returnToPay(v), went, m };
};
const drafts = JSON.stringify({ intimate: { self: { birth: '1995-03-12' } } }), slot = 'unmyeong.order-attempt.intimate';

test('취소하면 그 상품 결제 화면으로 가고, 쓴 주문 열쇠는 지운다', () => {
  const r = run({ 'unmyeong.drafts': drafts, [slot]: 'x' }, { status: 'payment_failed', productId: 'intimate' });
  assert.equal(r.back, true); assert.deepEqual(r.went, ['/#/f/intimate/checkout']);
  assert.equal(r.m.has(slot), false); assert.equal(r.m.get('unmyeong.payBack'), 'intimate');
});
test('입력한 내용이 없거나 이미 결제된 주문이면 옮기지 않고, 결제된 주문의 열쇠는 남긴다', () => {
  assert.equal(run({}, { status: 'payment_failed', productId: 'intimate' }).back, false);
  const paid = run({ 'unmyeong.drafts': drafts, [slot]: 'x' }, { status: 'queued', productId: 'intimate' });
  assert.equal(paid.back, false); assert.equal(paid.went.length, 0); assert.equal(paid.m.has(slot), true);
});
test('사용자가 취소한 때만 옮기고, 결제 화면은 안내를 한 번만 띄운다', () => {
  assert.ok(os.includes("code==='PAY_PROCESS_CANCELED'&&returnToPay(v)"));
  assert.ok(html.includes('payBackNote(p)}') && html.includes("sessionStorage.removeItem('unmyeong.payBack')"));
});
