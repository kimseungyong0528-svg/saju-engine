// 갤럭시 인스타 안 결제는 크롬(pay.html)에서 끝낸다(사장님 2027-01-01: 페이 앱에서 못 돌아와 승인이 끊김).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const pay = readFileSync(new URL('../public/pay.html', import.meta.url), 'utf8');
const line = n => html.split(/\r?\n/).find(l => l.startsWith('const ' + n + '='));
const { inAppAndroid, chromePayUrl } = new Function(line('inAppAndroid') + line('chromePayUrl') + 'return {inAppAndroid,chromePayUrl}')();

test('안드로이드 인스타만 크롬으로 넘기고 아이폰·크롬은 그대로 둔다', () => {
  assert.equal(inAppAndroid('Mozilla/5.0 (Linux; Android 16; SM-S906N; wv) Chrome/159 Instagram 460 Android'), true);
  assert.equal(inAppAndroid('Mozilla/5.0 (iPhone; CPU iPhone OS 27) Instagram 460 (iPhone13,2)'), false);
  assert.equal(inAppAndroid('Mozilla/5.0 (Linux; Android 16; SM-S906N) Chrome/159 Mobile Safari/537.36'), false);
});
test('주문 열쇠는 # 뒤에만 있고 마지막 #이 Intent다', () => {
  const u = chromePayUrl({ orderId: 'o-1', accessToken: 'a+b/c=' }, 'NAVERPAY', 2, 'unmyeong-saju.com');
  assert.ok(u.startsWith('intent://unmyeong-saju.com/pay.html#'));
  assert.ok(!u.includes('?'));
  const i = u.lastIndexOf('#');
  assert.equal(u.slice(i), '#Intent;scheme=https;package=com.android.chrome;end');
  const h = new URLSearchParams(u.slice(u.indexOf('#') + 1, i));
  assert.deepEqual([h.get('o'), h.get('t'), h.get('m'), h.get('x')], ['o-1', 'a+b/c=', 'NAVERPAY', '2']);
});
test('pay.html: 금액은 서버 주문에서 읽고, 성공하면 주문 화면으로, 실패하면 다시 결제', () => {
  assert.match(pay, /value:order\.amount/);
  assert.match(pay, /successUrl:location\.origin\+'\/order-status\.html'/);
  assert.match(pay, /failUrl:location\.origin\+'\/pay\.html/);
});
