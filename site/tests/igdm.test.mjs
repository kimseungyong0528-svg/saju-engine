// 인스타 댓글 → 디엠 자동 응답 시험: 실제 메타 없이 가짜 그래프 API 로 서명 확인·키워드·겹침 막기·띠 버튼 흐름을 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { verifySignature, hasKeyword, mediaAllowed, captionHas, makeIgDm, firstDm, finalMessage, joinLines, graphClient } from '../netlify/functions/lib/igdm.mjs';

const cfg = JSON.parse(readFileSync(new URL('../netlify/functions/lib/igdm-village01.json', import.meta.url), 'utf8'));
const cfg4 = JSON.parse(readFileSync(new URL('../netlify/functions/lib/igdm-village04.json', import.meta.url), 'utf8'));
const SECRET = 'app-secret';
const OWNER = '17841476113870391';
const sign = raw => 'sha256=' + crypto.createHmac('sha256', SECRET).update(raw).digest('hex');

function memStore() {
  const data = new Map();
  return { data, get: async k => data.get(k) ?? null, set: async (k, v) => { data.set(k, v); }, delete: async k => { data.delete(k); } };
}

function setup({ env = {}, config = cfg, fail = {}, follows = true, captions = { reel1: '이 마을에서는 사주가 100% 정확함 #이마을04' } } = {}) {
  const store = memStore();
  const calls = { privateReply: [], send: [], publicReply: [] };
  const graph = {
    privateReply: async (id, m) => { if (fail.privateReply) throw Error('boom'); calls.privateReply.push({ id, m }); },
    send: async (id, m) => { calls.send.push({ id, m }); },
    publicReply: async (id, m) => { calls.publicReply.push({ id, m }); },
    caption: async media => { calls.caption = (calls.caption || 0) + 1; return captions[media] ?? ''; },
    follows: async () => { if (follows instanceof Error) throw follows; return typeof follows === 'function' ? follows() : follows; },
  };
  const logs = [];
  const handler = makeIgDm({ env: { META_APP_SECRET: SECRET, IG_VERIFY_TOKEN: 'verify-me', IG_USER_ID: OWNER, ...env }, store, graph, config, sleep: async () => {}, random: () => 0, log: (...a) => logs.push(a.join(' ')) });
  const post = (body, { signature } = {}) => {
    const raw = JSON.stringify(body);
    return handler(new Request('https://x.test/hooks/instagram', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signature ?? sign(raw) }, body: raw }));
  };
  return { store, calls, logs, handler, post };
}

const comment = (id, text, { from = 'u1', media = 'reel1' } = {}) => ({
  object: 'instagram',
  entry: [{ id: OWNER, time: 1, changes: [{ field: 'comments', value: { id, text, from: { id: from, username: 'x' }, media: { id: media, media_product_type: 'REELS' } } }] }],
});
const tap = (payload, { from = 'u1', mid = 'm1', echo = false } = {}) => ({
  object: 'instagram',
  entry: [{ id: OWNER, time: 1, messaging: [{ sender: { id: from }, recipient: { id: OWNER }, timestamp: 1, message: { mid, text: '소띠', quick_reply: { payload }, ...(echo ? { is_echo: true } : {}) } }] }],
});

// ── 서명 확인 ──
test('서명: 앱 시크릿으로 만든 sha256 만 통과', () => {
  const raw = Buffer.from('{"object":"instagram"}');
  assert.equal(verifySignature(raw, sign(raw), SECRET), true);
  assert.equal(verifySignature(raw, sign(Buffer.from('{"object":"x"}')), SECRET), false);   // 본문이 바뀜
  assert.equal(verifySignature(raw, sign(raw), 'other-secret'), false);                        // 다른 시크릿
  assert.equal(verifySignature(raw, sign(raw).replace('sha256=', 'sha1='), SECRET), false);
  assert.equal(verifySignature(raw, 'sha256=abcd', SECRET), false);                             // 길이가 다름(오류 없이 거절)
  assert.equal(verifySignature(raw, undefined, SECRET), false);
  assert.equal(verifySignature(raw, sign(raw), ''), false);                                     // 시크릿이 비어 있으면 모두 거절
});

test('서명이 틀린 알림은 401, 아무것도 보내지 않는다', async () => {
  const t = setup();
  const r = await t.post(comment('c1', '사주'), { signature: 'sha256=' + '0'.repeat(64) });
  assert.equal(r.status, 401);
  assert.equal(t.calls.privateReply.length, 0);
});

test('웹훅 등록 확인(GET): 확인 토큰이 맞을 때만 challenge 를 돌려준다', async () => {
  const t = setup();
  const ok = await t.handler(new Request('https://x.test/hooks/instagram?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=12345'));
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), '12345');
  const bad = await t.handler(new Request('https://x.test/hooks/instagram?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=12345'));
  assert.equal(bad.status, 403);
});

// ── 키워드 ──
test("키워드: '사주'가 들어 있으면 맞음(띄어쓰기·아이폰 자모 분리도)", () => {
  for (const s of ['사주', '사주!!', '저 사주요', "'사주'", '사 주', '사주팔자 궁금', '사주'.normalize('NFD')]) assert.equal(hasKeyword(s), true, s);
  for (const s of ['사과주스', '주사', 'ㅅㅈ', '', null, undefined, 42]) assert.equal(hasKeyword(s), false, String(s));
});

test('게시물 고르기: * 는 전부, 아니면 적은 아이디만', () => {
  assert.equal(mediaAllowed({ media_ids: ['*'] }, 'any'), true);
  assert.equal(mediaAllowed({ media_ids: ['reel1'] }, 'reel1'), true);
  assert.equal(mediaAllowed({ media_ids: ['reel1'] }, 'reel2'), false);
  assert.equal(mediaAllowed({ media_ids: [] }, 'reel1'), false);
});

// ── 댓글 → 첫 디엠 ──
test("댓글 '사주' → 비공개 답장 1개(띠 버튼 4개) + 공개 답글 1개", async () => {
  const t = setup();
  const r = await t.post(comment('c1', '사주'));
  assert.equal(r.status, 200);
  assert.equal(t.calls.privateReply.length, 1);
  const { id, m } = t.calls.privateReply[0];
  assert.equal(id, 'c1');
  assert.match(m.text, /^금월선녀가 왔어요 🌙/);
  assert.deepEqual(m.quick_replies.map(q => q.title), ['🐮 소띠', '🐲 용띠', '🐶 개띠', '🐾 다른 띠']);
  assert.ok(m.quick_replies.every(q => q.content_type === 'text'));
  assert.deepEqual(t.calls.publicReply, [{ id: 'c1', m: cfg.public_replies[0] }]);
});

test('키워드 없는 댓글·우리 계정 댓글·설정에 없는 게시물은 답하지 않는다', async () => {
  const t = setup({ config: { ...cfg, media_ids: ['reel1'] } });
  await t.post(comment('c1', '대박'));
  await t.post(comment('c2', '사주 디엠 보냈어요', { from: OWNER }));
  await t.post(comment('c3', '사주', { media: 'other-post' }));
  assert.equal(t.calls.privateReply.length, 0);
  assert.equal(t.calls.publicReply.length, 0);
});

test('공개 답글은 IG_DM_PUBLIC_REPLY=off 면 안 단다', async () => {
  const t = setup({ env: { IG_DM_PUBLIC_REPLY: 'off' } });
  await t.post(comment('c1', '사주'));
  assert.equal(t.calls.privateReply.length, 1);
  assert.equal(t.calls.publicReply.length, 0);
});

// ── 겹침 막기 ──
test('같은 댓글 알림이 두 번 와도 디엠은 한 번', async () => {
  const t = setup();
  await t.post(comment('c1', '사주'));
  await t.post(comment('c1', '사주'));
  assert.equal(t.calls.privateReply.length, 1);
  assert.equal(t.calls.publicReply.length, 1);
});

test('같은 사람이 같은 게시물에 여러 번 달아도 디엠은 한 번, 다른 사람은 따로', async () => {
  const t = setup();
  await t.post(comment('c1', '사주'));
  await t.post(comment('c2', '사주 사주'));
  await t.post(comment('c3', '사주', { from: 'u2' }));
  assert.deepEqual(t.calls.privateReply.map(c => c.id), ['c1', 'c3']);
  // 공개 답글은 댓글마다 (두 번째 댓글 c2 에도)
  assert.deepEqual(t.calls.publicReply.map(c => c.id), ['c1', 'c2', 'c3']);
});

test('같은 사람이라도 다른 게시물에 달면 또 보낸다 (게시물마다 한 번)', async () => {
  const t = setup();
  await t.post(comment('c1', '사주', { media: 'reelA' }));
  await t.post(comment('c2', '사주', { media: 'reelA' }));
  await t.post(comment('c3', '사주', { media: 'reelB' }));
  await t.post(comment('c4', '사주', { media: 'reelB' }));
  assert.deepEqual(t.calls.privateReply.map(c => c.id), ['c1', 'c3']);
});

test('첫 디엠이 실패하면 표시를 지워서 다음에 다시 보낼 수 있다', async () => {
  const t = setup({ fail: { privateReply: true } });
  const r = await t.post(comment('c1', '사주'));
  assert.equal(r.status, 200);                                     // 메타가 웹훅을 끄지 않게 200
  assert.equal(t.store.data.size, 0);
  assert.ok(t.logs.some(l => l.includes('댓글 처리 실패')));
});

// ── 띠 버튼 → 띠 글 → 마지막 글 ──
test('띠 버튼 → 그 띠 글 → 마지막 글(SNS_SITE_LINK=on 이면 링크 버튼)', async () => {
  const t = setup({ env: { SNS_SITE_LINK: 'on' } });
  await t.post(tap('V01_DRAGON'));
  assert.equal(t.calls.send.length, 2);
  assert.equal(t.calls.send[0].id, 'u1');
  assert.match(t.calls.send[0].m.text, /^🐲 용띠 돈복 리포트/);
  const p = t.calls.send[1].m.attachment.payload;
  assert.equal(p.template_type, 'button');
  assert.equal(p.buttons[0].type, 'web_url');
  assert.equal(p.buttons[0].url, 'https://unmyeong-saju.com/?utm_source=instagram&utm_medium=dm&utm_campaign=village01');
});

test('SNS_SITE_LINK 가 on 이 아니면 마지막 글에 링크가 없고 기록에 남긴다', async () => {
  const t = setup();
  await t.post(tap('V01_OTHER'));
  assert.equal(t.calls.send.length, 2);
  assert.match(t.calls.send[0].m.text, /^🐾 이번엔/);
  const last = t.calls.send[1].m;
  assert.equal(last.attachment, undefined);
  assert.ok(!JSON.stringify(last).includes('unmyeong-saju.com'));
  assert.ok(t.logs.some(l => l.includes('SNS_SITE_LINK')));
});

test('같은 버튼 알림이 두 번 와도 한 번만, 우리가 보낸 글(echo)·모르는 버튼은 무시', async () => {
  const t = setup();
  await t.post(tap('V01_OX', { mid: 'm9' }));
  await t.post(tap('V01_OX', { mid: 'm9' }));
  await t.post(tap('V01_OX', { mid: 'm10', echo: true }));
  await t.post(tap('OTHER_CAMPAIGN', { mid: 'm11' }));
  assert.equal(t.calls.send.length, 2);
});

// ── 문구 파일 ──
test('문구 파일: 띠 버튼마다 글이 있고, 메타 길이 제한 안', () => {
  const qr = cfg.first_dm.quick_replies;
  assert.ok(qr.length >= 1 && qr.length <= 13);
  for (const q of qr) {
    assert.ok([...q.title].length <= 20, q.title);
    assert.ok(cfg.tti[q.payload], `${q.payload} 글 없음`);
  }
  for (const t of [firstDm(cfg).text, ...Object.values(cfg.tti).map(joinLines), joinLines(cfg.final.text_no_link)]) assert.ok(t.length > 0 && t.length <= 1000);
  assert.ok(joinLines(cfg.final.text).length <= 640);               // 버튼 글 제한
  assert.ok([...cfg.final.button_title].length <= 20);
  assert.equal(cfg.public_replies.length, 3);
  for (const r of cfg.public_replies) assert.equal(hasKeyword(r, cfg.keyword), false, '공개 답글에 키워드가 있으면 안 됨');
  assert.equal(finalMessage(cfg, false).text, joinLines(cfg.final.text_no_link));
  const u = new URL(cfg.final.url);
  assert.equal(u.hostname, 'unmyeong-saju.com');
  assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: 'instagram', utm_medium: 'dm', utm_campaign: 'village01' });
});

test('그래프 API: 비공개 답장은 recipient.comment_id, 실패는 오류로', async () => {
  const seen = [];
  const fake = async (url, o) => { seen.push({ url, body: JSON.parse(o.body), auth: o.headers.Authorization }); return new Response('{"message_id":"x"}'); };
  const g = graphClient({ IG_DM_TOKEN: 'tok' }, fake);
  await g.privateReply('c1', { text: 'hi' });
  await g.publicReply('c1', 'yo');
  assert.deepEqual(seen[0], { url: 'https://graph.facebook.com/v23.0/me/messages', body: { recipient: { comment_id: 'c1' }, message: { text: 'hi' } }, auth: 'Bearer tok' });
  assert.deepEqual(seen[1].url, 'https://graph.facebook.com/v23.0/c1/replies');
  const bad = graphClient({ IG_DM_TOKEN: 'tok' }, async () => new Response('{"error":{"message":"no"}}', { status: 400 }));
  await assert.rejects(bad.send('u1', { text: 'x' }), /400/);
});

// ── 팔로우 확인 (마을릴스 #4) ──
const LINK4 = 'https://unmyeong-saju.com/p/wealth/?utm_source=instagram&utm_medium=dm&utm_campaign=village04';

test('#4 댓글 → 첫 디엠은 [팔로우 확인] 버튼 하나', async () => {
  const t = setup({ config: cfg4 });
  await t.post(comment('c1', '사주요'));
  const m = t.calls.privateReply[0].m;
  assert.match(m.text, /팔로우 확인해 주세요/);
  assert.deepEqual(m.quick_replies, [{ content_type: 'text', title: '팔로우 확인 🙌🏻', payload: 'FOLLOW_CHECK' }]);
});

test('#4 팔로워면 본 글 → 마지막 글(재물사주 링크 버튼)', async () => {
  const t = setup({ config: cfg4, env: { SNS_SITE_LINK: 'on' } });
  await t.post(tap('FOLLOW_CHECK'));
  assert.equal(t.calls.send.length, 2);
  assert.match(t.calls.send[0].m.text, /^와줘서 고마워요/);
  assert.match(t.calls.send[0].m.text, /차곡차곡형/);
  const p = t.calls.send[1].m.attachment.payload;
  assert.equal(p.buttons[0].url, LINK4);
  assert.equal(p.buttons[0].title, '🔮 내 재물사주 보기');
});

test('#4 팔로우 안 했으면 다시 안내 + 같은 버튼, 팔로우하고 누르면 본 글', async () => {
  let f = false;
  const t = setup({ config: cfg4, env: { SNS_SITE_LINK: 'on' }, follows: () => f });
  await t.post(tap('FOLLOW_CHECK', { mid: 'a1' }));
  assert.equal(t.calls.send.length, 1);
  assert.match(t.calls.send[0].m.text, /아직 팔로우가 안 보여요/);
  assert.equal(t.calls.send[0].m.quick_replies[0].payload, 'FOLLOW_CHECK');
  assert.ok(!JSON.stringify(t.calls.send).includes('unmyeong-saju.com'));
  f = true;
  await t.post(tap('FOLLOW_CHECK', { mid: 'a2' }));
  assert.equal(t.calls.send.length, 3);
  assert.equal(t.calls.send[2].m.attachment.payload.buttons[0].url, LINK4);
});

test('#4 팔로우 확인이 실패하면(권한 문제) 막지 않고 보내고 기록에 남긴다', async () => {
  const t = setup({ config: cfg4, env: { SNS_SITE_LINK: 'on' }, follows: Error('graph 403') });
  await t.post(tap('FOLLOW_CHECK'));
  assert.equal(t.calls.send.length, 2);
  assert.ok(t.logs.some(l => l.includes('팔로우 확인 실패')));
});

test('#4 문구 파일: 메타 길이 제한 안, 링크는 재물사주', () => {
  for (const q of [...cfg4.first_dm.quick_replies, ...cfg4.follow_gate.not_following.quick_replies]) {
    assert.ok([...q.title].length <= 20, q.title);
    assert.equal(q.payload, cfg4.follow_gate.payload);
  }
  for (const t of [joinLines(cfg4.first_dm.text), joinLines(cfg4.follow_gate.not_following.text), ...cfg4.follow_gate.content.map(joinLines), joinLines(cfg4.final.text_no_link)]) assert.ok(t.length > 0 && t.length <= 1000);
  assert.ok(joinLines(cfg4.final.text).length <= 640);
  assert.ok([...cfg4.final.button_title].length <= 20);
  assert.equal(cfg4.keyword, '*');
  assert.equal(cfg4.final.url, LINK4);
  const all = JSON.stringify(cfg4);
  for (const w of ['할머니', '오행', '일간']) assert.ok(!all.includes(w), `손님 글에 '${w}'`);
});

test('그래프 API: 팔로우 확인은 is_user_follow_business 를 읽는다', async () => {
  const seen = [];
  const g = graphClient({ IG_DM_TOKEN: 'tok' }, async (url, o) => { seen.push({ url, method: o.method }); return new Response('{"is_user_follow_business":false,"id":"u1"}'); });
  assert.equal(await g.follows('u1'), false);
  assert.equal(seen[0].url, 'https://graph.facebook.com/v23.0/u1?fields=is_user_follow_business');
  assert.equal(seen[0].method, undefined);
  const odd = graphClient({ IG_DM_TOKEN: 'tok' }, async () => new Response('{"id":"u1"}'));
  await assert.rejects(odd.follows('u1'), /is_user_follow_business/);
});

// ── 릴스마다 다른 문구 (사장님 2026-12-18) ──
const other = {
  ...cfg4, campaign: 'love05', caption_tag: '#이마을05', media_ids: [],
  first_dm: { ...cfg4.first_dm, text: ['연애 버튼 눌러주세요'], quick_replies: [{ title: '팔로우 확인', payload: 'FOLLOW_CHECK_love05' }] },
  follow_gate: { ...cfg4.follow_gate, payload: 'FOLLOW_CHECK_love05', content: [['연애 본 글']] },
};
const both = [cfg4, other];
const captions = { reelA: '할머니편 #이마을04', reelB: '단아선녀편 #이마을05', old: '예전 릴스' };

test('릴스마다: 캡션 태그에 맞는 문구가 나가고, 맞는 게 없는 게시물엔 안 보낸다', async () => {
  const t = setup({ config: both, captions });
  await t.post(comment('c1', '사주', { media: 'reelA' }));
  await t.post(comment('c2', '사주', { media: 'reelB' }));
  await t.post(comment('c3', '사주', { media: 'old' }));
  assert.deepEqual(t.calls.privateReply.map(c => c.id), ['c1', 'c2']);
  assert.equal(t.calls.privateReply[0].m.quick_replies[0].payload, 'FOLLOW_CHECK');
  assert.equal(t.calls.privateReply[1].m.text, '연애 버튼 눌러주세요');
  assert.ok(t.logs.some(l => l.includes('맞는 문구가 없어 안 보냄')));
  assert.equal(t.store.data.has('comment/c3'), false);   // 나중에 태그를 붙이면 다시 될 수 있게 표시하지 않는다
});

test('릴스마다: media_ids 에 적힌 게시물은 캡션을 읽지 않고 그 문구', async () => {
  const t = setup({ config: [{ ...cfg4, media_ids: ['reelX'] }], captions: {} });
  await t.post(comment('c1', '사주', { media: 'reelX' }));
  assert.equal(t.calls.privateReply.length, 1);
  assert.equal(t.calls.caption, undefined);
});

test('릴스마다: 버튼은 누른 버튼의 캠페인 글로 답한다', async () => {
  const t = setup({ config: both, captions, env: { SNS_SITE_LINK: 'on' } });
  await t.post(tap('FOLLOW_CHECK_love05', { mid: 'm1' }));
  assert.equal(t.calls.send[0].m.text, '연애 본 글');
  await t.post(tap('FOLLOW_CHECK', { mid: 'm2' }));
  assert.ok(t.calls.send[2].m.text.includes('금월선녀'));
});

test('캡션 태그는 띄어쓰기·대소문자 무시, 없으면 아님', () => {
  assert.equal(captionHas('어쩌구 #이마을04', '#이마을04'), true);
  assert.equal(captionHas('어쩌구 # 이마을04', '#이마을04'), true);
  assert.equal(captionHas('어쩌구 #이마을05', '#이마을04'), false);
  assert.equal(captionHas(undefined, '#이마을04'), false);
});

test('실제 쓰는 캠페인 목록: 모든 게시물(*) 캠페인 없음, 태그·버튼 값 겹침 없음, 마지막 글 간격 0.5초', async () => {
  const { CAMPAIGNS } = await import('../netlify/functions/ig-dm.mjs');
  assert.ok(CAMPAIGNS.length >= 1);
  for (const c of CAMPAIGNS) {
    assert.ok(!(c.media_ids || []).includes('*'), c.campaign);
    assert.ok(c.caption_tag || (c.media_ids || []).length, c.campaign);
    assert.equal(c.final_delay_ms, 500, c.campaign);
  }
  const tags = CAMPAIGNS.map(c => c.caption_tag).filter(Boolean);
  assert.equal(new Set(tags).size, tags.length);
  const payloads = CAMPAIGNS.map(c => c.follow_gate?.payload).filter(Boolean);
  assert.equal(new Set(payloads).size, payloads.length);
});

test('#4 어떤 댓글이든 디엠: 이모지·글자 없는 댓글도, 같은 사람 같은 게시물은 한 번, 우리 계정 댓글은 무시', async () => {
  const t = setup({ config: [cfg4] });
  await t.post(comment('c1', '🔥'));
  await t.post(comment('c2', '대박'));
  await t.post(comment('c3', '🔥', { from: 'u2' }));
  await t.post(comment('c4', undefined, { from: 'u3' }));
  await t.post(comment('c5', '디엠 확인해주셈 💌', { from: OWNER }));
  assert.deepEqual(t.calls.privateReply.map(c => c.id), ['c1', 'c3', 'c4']);
  assert.equal(hasKeyword('아무 말', '*'), true);
  assert.equal(hasKeyword('아무 말', '사주'), false);
});
