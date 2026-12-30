// 인스타 댓글 → 디엠 자동 응답 시험: 실제 메타 없이 가짜 그래프 API 로 서명 확인·키워드·겹침 막기·띠 버튼 흐름을 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { answerTaps, makePoller, payloadForTitle, pollAccounts } from '../netlify/functions/lib/igdm-poll.mjs';
import { verifySignature, hasKeyword, mediaAllowed, captionHas, makeIgDm, firstDm, finalMessage, joinLines, graphClient, makeIgDmAccounts, accountEnv, tapKey } from '../netlify/functions/lib/igdm.mjs';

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
  const payloads = CAMPAIGNS.flatMap(c => [c.follow_gate?.payload, c.open?.payload]).filter(Boolean);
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

// ── 말랑사주(@unmyeong.saju.kr) 계정: 계정마다 토큰·문구를 따로 쓴다 ──
const mal = JSON.parse(readFileSync(new URL('../netlify/functions/lib/igdm-malang01.json', import.meta.url), 'utf8'));
const MAL = '17840000000000099';
function setup2({ env = {}, secret = SECRET, follows = true } = {}) {
  const seen = [], logs = [], store = memStore();
  const full = { META_APP_SECRET: SECRET, IG_VERIFY_TOKEN: 'verify-me', IG_USER_ID: OWNER, IG_DM_TOKEN: 'tok-main', IG_USER_ID_MALANG: MAL, IG_DM_TOKEN_MALANG: 'tok-malang', IG_DM_GRAPH_MALANG: 'https://graph.instagram.com/v23.0', SNS_SITE_LINK: 'on', ...env };
  const graphFor = own => graphClient(own, async (url, o = {}) => {
    seen.push({ url, auth: o.headers.Authorization, body: o.body ? JSON.parse(o.body) : null });
    if (url.includes('is_user_follow_business')) return follows === null ? new Response('{}', { status: 400 }) : new Response(JSON.stringify({ is_user_follow_business: follows }));
    return new Response(JSON.stringify(url.includes('?fields=caption') ? { caption: url.includes('/mreel') ? '어쩌구 #인생바뀜27' : '어쩌구 #이마을04' } : { id: 'x' }));
  });
  const handler = makeIgDmAccounts({ env: full, store, configs: [cfg4, mal], graphFor, sleep: async () => {}, random: () => 0, log: (...a) => logs.push(a.join(' ')) });
  const post = body => { const raw = JSON.stringify(body); return handler(new Request('https://x.test/hooks/instagram', { method: 'POST', headers: { 'X-Hub-Signature-256': 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex') }, body: raw })); };
  return { seen, logs, store, handler, post, dms: () => seen.filter(s => s.url.endsWith('/messages')) };
}
const mEntry = b => { b.entry[0].id = MAL; return b; };

test("말랑: 댓글 '2027' → 말랑 토큰으로 첫 디엠(버튼 하나) + 공개 답글, 아직 팔로우 고맙다고 하지 않는다", async () => {
  const t = setup2();
  assert.equal((await t.post(mEntry(comment('c1', '2027', { media: 'mreel' })))).status, 200);
  assert.equal(t.dms().length, 1);
  const d = t.dms()[0];
  assert.equal(d.url, 'https://graph.instagram.com/v23.0/me/messages');
  assert.equal(d.body.recipient.comment_id, 'c1');
  assert.match(d.body.message.text, /그게 바로 너일 수도 있잖아\?!/);
  assert.doesNotMatch(d.body.message.text, /팔로우 고마워/);
  assert.deepEqual(d.body.message.quick_replies, [{ content_type: 'text', title: '지금 바로 확인하기', payload: 'MALANG01_OPEN' }]);
  assert.ok(t.seen.every(s => s.auth === 'Bearer tok-malang'));
  assert.equal(t.seen.filter(s => s.url.endsWith('/replies')).length, 1);
});

test('말랑: 버튼 → 팔로우했으면 고맙다는 말과 세 통(쥐~뱀, 말~돼지, 링크) 순서대로, 한 번만', async () => {
  const t = setup2();
  await t.post(mEntry(tap('MALANG01_OPEN')));
  await t.post(mEntry(tap('MALANG01_OPEN')));                       // 같은 알림이 두 번 와도
  const d = t.dms();
  assert.equal(d.length, 4);
  assert.match(d[0].body.message.text, /팔로우 고마워/);
  assert.match(d[1].body.message.text, /🐭 쥐:[\s\S]*🐍 뱀:/);
  assert.match(d[2].body.message.text, /🐴 말:[\s\S]*🐷 돼지:/);
  assert.equal(d[3].body.message.attachment.payload.buttons[0].url, 'https://unmyeong-saju.com/p/newyear/?from=malang-01');
});

test('말랑: 팔로우 안 했으면 팔로우 안내만, 확인이 안 되면 고맙다는 말 없이 운세만', async () => {
  const no = setup2({ follows: false });
  await no.post(mEntry(tap('MALANG01_OPEN')));
  assert.equal(no.dms().length, 1);
  assert.match(no.dms()[0].body.message.text, /@unmyeong\.saju\.kr 팔로우하고/);
  assert.equal(no.dms()[0].body.message.quick_replies[0].title, '팔로우했어 🐑');
  const err = setup2({ follows: null });
  await err.post(mEntry(tap('MALANG01_OPEN')));
  assert.equal(err.dms().length, 3);
  assert.doesNotMatch(JSON.stringify(err.dms()), /팔로우 고마워/);
});

test('말랑: 우리 답글·고정 댓글에 2027 이 있어도 답하지 않는다(끝없는 답글 막기)', async () => {
  const t = setup2();
  const b = mEntry(comment('c9', mal.public_replies[1], { from: 'scoped-id', media: 'mreel' }));
  b.entry[0].changes[0].value.from.username = 'unmyeong.saju.kr';
  await t.post(b);
  assert.equal(t.dms().length, 0);
  assert.equal(t.seen.filter(s => s.url.endsWith('/replies')).length, 0);
});

test('운명서재는 그대로: 자기 토큰으로 자기 문구만, 서로 섞이지 않는다', async () => {
  const t = setup2();
  await t.post(comment('c1', '사주', { media: 'vreel' }));
  assert.match(t.dms()[0].body.message.text, /팔로우 확인해 주세요/);
  assert.ok(t.seen.every(s => s.auth === 'Bearer tok-main' && s.url.startsWith('https://graph.facebook.com/')));
  const n = t.seen.length, both = comment('c2', '사주', { from: 'u7', media: 'vreel' });
  both.entry.push(mEntry(comment('c3', '2027', { from: 'u8', media: 'mreel' })).entry[0]);  // 두 계정 알림이 한 번에
  await t.post(both);
  assert.deepEqual(t.seen.slice(n).filter(s => s.url.endsWith('/messages')).map(s => [s.body.recipient.comment_id, s.auth]), [['c2', 'Bearer tok-main'], ['c3', 'Bearer tok-malang']]);
});

test('말랑: 토큰을 아직 안 넣었으면 아무것도 보내지 않는다, 서명이 틀리면 401', async () => {
  const t = setup2({ env: { IG_DM_TOKEN_MALANG: '' } });
  assert.equal((await t.post(mEntry(comment('c1', '2027', { media: 'mreel' })))).status, 200);
  assert.equal(t.dms().length, 0);
  const bad = setup2({ secret: 'wrong' });
  assert.equal((await bad.post(mEntry(comment('c1', '2027', { media: 'mreel' })))).status, 401);
  assert.equal(bad.seen.length, 0);
  assert.equal(accountEnv({ IG_DM_TOKEN: 'main' }, 'malang').IG_DM_TOKEN, undefined);
});

test('말랑: 앱이 달라 시크릿이 따로여도 된다, 웹훅 등록 확인도 그대로', async () => {
  const t = setup2({ env: { META_APP_SECRET_MALANG: 'second' }, secret: 'second' });
  await t.post(mEntry(comment('c1', '2027', { media: 'mreel' })));
  assert.equal(t.dms().length, 1);
  assert.equal((await t.post(comment('c2', '사주', { media: 'vreel' }))).status, 401);   // 다른 앱 시크릿으로 운명서재 알림은 안 됨
  const g = await t.handler(new Request('https://x.test/hooks/instagram?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=77'));
  assert.equal(await g.text(), '77');
});

test('말랑 문구: 메타 제한(1,000바이트·버튼 글 640자·버튼 이름 20자), 12띠 모두', () => {
  for (const x of [mal.first_dm.text, mal.follow_gate.not_following.text, mal.follow_gate.thanks, ...mal.follow_gate.content, mal.final.text_no_link]) assert.ok(Buffer.byteLength(joinLines(x)) <= 1000);
  assert.ok(joinLines(mal.final.text).length <= 640);
  for (const b of [mal.first_dm.quick_replies[0].title, mal.final.button_title]) assert.ok([...b].length <= 20);
  assert.equal(mal.first_dm.quick_replies[0].payload, mal.follow_gate.payload);
  const all = mal.follow_gate.content.map(joinLines).join('\n');
  for (const z of ['쥐', '소', '호랑이', '토끼', '용', '뱀', '말', '양', '원숭이', '닭', '개', '돼지']) assert.ok(all.includes(` ${z}: `), z);
});

// ── 직접 읽기(웹훅 없이) ──
function poll({ comments = [], chats = [], follows = true, sendFail = 0, only } = {}) {
  const calls = [], store = memStore(), T = Date.parse('2026-12-26T12:00:00Z');
  const state = { comments, chats, follows, sendFail };
  const graph = {
    caption: async () => 'x #인생바뀜27', follows: async () => state.follows,
    privateReply: async (id, m) => { calls.push(['first', id, m]); }, publicReply: async id => { calls.push(['reply', id]); },
    send: async (id, m) => { if (state.sendFail > 0) { state.sendFail--; throw Error('2534022'); } calls.push(['send', id, m]); },
  };
  const read = { media: async () => [{ id: 'mreel', caption: 'x #인생바뀜27' }, { id: 'other', caption: '다른 글' }], comments: async id => (id === 'mreel' ? state.comments : assert.fail('다른 글은 읽지 않는다')), chats: async () => state.chats };
  const run = makePoller({ env: { IG_USER_ID: MAL, SNS_SITE_LINK: 'on' }, store, configs: [mal], graph, read, only, now: () => T, sleep: async () => {}, random: () => 0, log: () => {} });
  return { run, calls, state };
}
const pc = (id, text, username = 'guest', timestamp = '2026-12-26T11:59:00+0000') => ({ id, text, username, timestamp, from: { id: `id-${username}`, username } });
const chat = (id, message, from = 'guest', created_time = '2026-12-26T11:59:00+0000') => ({ messages: { data: [{ id, message, created_time, from: { id: from === 'unmyeong.saju.kr' ? MAL : `id-${from}`, username: from } }] } });

test('직접 읽기: 어떤 댓글이든 첫 디엠 한 번, 여러 번 돌아도 한 번. 우리 댓글·7일 지난 댓글은 넘어간다', async () => {
  assert.equal(mal.keyword, '*');                                                  // 사장님 2026-12-26: 아무 댓글이나
  const t = poll({ comments: [pc('c5', ''), pc('c4', '2027', 'old', '2026-12-10T00:00:00+0000'), pc('c3', "댓글에 '2027' 남겨줘!", 'unmyeong.saju.kr'), pc('c2', '예쁘다', 'b'), pc('c1', '2027')] });
  await t.run(); await t.run();
  // 같은 사람(guest)이 또 달면 디엠은 한 번, 공개 답글만 더
  assert.deepEqual(t.calls.map(c => c.slice(0, 2)), [['first', 'c1'], ['reply', 'c1'], ['first', 'c2'], ['reply', 'c2'], ['reply', 'c5']]);
});

test('직접 읽기: 메타가 계정 번호를 안 줘도 같은 사람에게 디엠은 한 번', async () => {
  const t = poll({ comments: [pc('c2', '또 왔어'), pc('c1', '와')].map(({ from, ...c }) => c) });
  await t.run();
  assert.equal(t.calls.filter(c => c[0] === 'first').length, 1);
});

test('직접 읽기: 버튼 누른 디엠만 답한다. 팔로우 안 했으면 안내, 팔로우하고 다시 누르면 네 통', async () => {
  const t = poll({ chats: [chat('m1', '지금 바로 확인하기'), chat('m2', '안녕하세요 문의요', 'b'), chat('m3', '지금 바로 확인하기', 'unmyeong.saju.kr'), chat('m4', '지금 바로 확인하기', 'old', '2026-12-25T00:00:00+0000')], follows: false });
  await t.run(); await t.run();
  assert.equal(t.calls.length, 1);
  assert.match(t.calls[0][2].text, /팔로우가 안 보여/);
  t.state.follows = true; t.state.chats = [chat('m5', '팔로우했어 🐑')];
  await t.run(); await t.run();
  assert.equal(t.calls.length, 5);
  assert.equal(payloadForTitle([mal], '아무 말'), null);
});

test('직접 읽기: 막히면 다시 해 보고 다섯 번이면 그만, 시험 상대를 정하면 그 사람만', async () => {
  const t = poll({ chats: [chat('m1', '지금 바로 확인하기')], sendFail: 2 });
  await t.run(); await t.run(); assert.equal(t.calls.length, 0);
  await t.run(); assert.equal(t.calls.length, 4);
  const never = poll({ chats: [chat('m1', '지금 바로 확인하기')], sendFail: 99 });
  for (let i = 0; i < 9; i++) await never.run();
  assert.equal(never.state.sendFail, 94);
  const one = poll({ comments: [pc('c1', '2027'), pc('c2', '2027', 'ying')], only: u => u === 'ying' });
  await one.run();
  assert.deepEqual(one.calls.filter(c => c[0] === 'first').map(c => c[1]), ['c2']);
});

test('서버: 버튼 뒤 디엠이 한 번 성공하기 전에는 첫 디엠을 두 통까지만 보내고, 성공하면 저절로 모두에게 연다', async () => {
  const T = Date.parse('2026-12-26T12:00:00Z'), sent = [], logs = [], store = memStore(); let block = true, reads = 0, chats = [];
  store.setNew = async (k, v) => (store.data.has(k) ? false : (store.data.set(k, v), true));
  const graph = { caption: async () => 'x #인생바뀜27', follows: async () => true, privateReply: async id => { sent.push(id); }, publicReply: async () => {}, send: async () => { if (block) throw Error('2534022'); sent.push('s'); } };
  const read = { media: async () => { reads++; return [{ id: 'mreel', caption: '#인생바뀜27' }]; }, comments: async () => ['d', 'c', 'b', 'a'].map(u => pc(`c-${u}`, '2027', u)), chats: async () => chats };
  const go = (env = { IG_DM_TOKEN_MALANG: 'tok' }) => pollAccounts({ env, store, configs: [mal], graph, read, now: () => T, sleep: async () => {}, random: () => 0, log: (...a) => logs.push(a.join(' ')) });
  await go({ IG_DM_TOKEN: 'main' }); assert.match(logs[0], /토큰이 아직 없음/);           // 운명서재 토큰을 대신 쓰지 않는다
  assert.equal(reads, 0);
  await go(); assert.deepEqual(sent, ['c-a', 'c-b']);                                    // 오래된 댓글부터 두 통
  await go(); assert.equal(sent.length, 2);
  chats = [chat('m1', '지금 바로 확인하기')]; await go(); assert.equal(sent.length, 2);
  block = false; await go(); assert.equal(sent.length, 6);
  await go(); assert.deepEqual(sent.slice(6), ['c-c', 'c-d']);
  store.data.set('lock/malang01', { at: T - 1000 }); reads = 0; await go(); assert.equal(reads, 0);   // 다른 쪽이 도는 중
  store.data.set('lock/malang01', { at: T - 300e3 }); await go(); assert.equal(reads, 1);            // 멈춘 자물쇠는 푼다
  assert.equal(store.data.has('lock/malang01'), false);
});

test('서버: 말랑 알림은 깨우기만 하고, 우리가 보낸 글·틀린 서명에는 깨우지 않는다. 운명서재 알림은 그대로', async () => {
  let n = 0; const sent = [], store = memStore();
  const graph = { caption: async () => '#이마을04', privateReply: async id => { sent.push(id); }, publicReply: async () => {}, send: async () => {}, follows: async () => true };
  const h = makeIgDmAccounts({ env: { META_APP_SECRET: SECRET, IG_USER_ID: OWNER }, store, configs: [cfg4], graphFor: () => graph, wake: { [MAL]: async () => { n++; } }, sleep: async () => {}, log: () => {} });
  const post = (b, sig) => { const raw = JSON.stringify(b); return h(new Request('https://x.test/hooks/instagram', { method: 'POST', headers: { 'X-Hub-Signature-256': sig ?? sign(raw) }, body: raw })); };
  assert.equal((await post(mEntry(tap('MALANG01_OPEN')))).status, 200); assert.equal(n, 1);
  await post(mEntry(tap('MALANG01_OPEN', { echo: true }))); assert.equal(n, 1);
  assert.equal((await post(mEntry(tap('MALANG01_OPEN')), 'sha256=00')).status, 401); assert.equal(n, 1);
  const both = comment('c2', '사주'); both.entry.push(mEntry(comment('c3', '2027')).entry[0]);
  await post(both); assert.equal(n, 2); assert.deepEqual(sent, ['c2']);
});

// ── 금월선녀 릴스(운명서재 계정) ──
const geum = JSON.parse(readFileSync(new URL('../netlify/functions/lib/igdm-geumwol01.json', import.meta.url), 'utf8'));
test('금월선녀 문구: 메타 제한, 버튼·태그가 다른 문구와 안 겹침, 토끼띠 이야기만', () => {
  for (const x of [geum.first_dm.text, geum.follow_gate.not_following.text, geum.follow_gate.thanks, ...geum.follow_gate.content, geum.final.text_no_link]) assert.ok(Buffer.byteLength(joinLines(x)) <= 1000);
  assert.ok(joinLines(geum.final.text).length <= 640);
  assert.equal(geum.first_dm.quick_replies[0].payload, geum.follow_gate.payload);
  const titles = [geum, cfg4].flatMap(c => [c.first_dm.quick_replies[0].title, c.follow_gate.not_following.quick_replies[0].title]);
  for (const t of titles) assert.ok([...t].length <= 20);
  assert.equal(new Set(titles).size, 4);                                               // 같은 계정이라 버튼 글자로 문구를 가른다
  assert.equal(new Set([geum, cfg4, mal].map(c => c.caption_tag)).size, 3);
  const all = geum.follow_gate.content.map(joinLines).join('\n');
  assert.equal(geum.follow_gate.content.length, 2); assert.doesNotMatch(all, /다른 띠|쥐띠|소띠|용띠/);   // 읽을 게 많으면 링크까지 안 온다
});

test('운명서재 직접 읽기: 자기 토큰으로 릴스마다 자기 문구, 우리 고정 댓글은 넘기고, 팔로우 안내 → 네 통', async () => {
  const T = Date.parse('2026-12-27T12:00:00Z'), at = '2026-12-27T11:59:00+0000', out = [], store = memStore(); let follows = false, chats = [];
  store.setNew = async (k, v) => (store.data.has(k) ? false : (store.data.set(k, v), true));
  const caps = { g: `토끼띠 ${geum.caption_tag}`, [cfg4.media_ids[0]]: '태그 없음', etc: '다른 글' };
  const graph = { caption: async id => caps[id], follows: async () => follows, privateReply: async (id, m) => { out.push([id, m]); }, publicReply: async () => {}, send: async (id, m) => { out.push([id, m]); } };
  const read = { media: async () => Object.entries(caps).map(([id, caption]) => ({ id, caption })), chats: async () => chats,
    comments: async id => (id === 'etc' ? assert.fail('다른 글은 읽지 않는다') : id === 'g' ? [{ id: 'pin', text: '"풀린다" 적어라!', username: 'unmyeong_saju.kr', timestamp: at }, { id: 'c1', text: '풀린다', username: 'a', timestamp: at }] : [{ id: 'c2', text: '사주', username: 'b', timestamp: at }]) };
  const go = env => pollAccounts({ env, store, configs: [geum, cfg4], graph, read, now: () => T, sleep: async () => {}, random: () => 0, log: () => {} });
  await go({ IG_DM_TOKEN_MALANG: 'tok' }); assert.equal(out.length, 0);                 // 말랑사주 토큰을 대신 쓰지 않는다
  await go({ IG_DM_TOKEN: 'main' }); await go({ IG_DM_TOKEN: 'main' });
  out.sort((x, y) => x[0].localeCompare(y[0]));                                        // 릴스끼리 같이 돌아서 다른 손님끼리의 순서는 정해져 있지 않다
  assert.deepEqual(out.map(o => o[0]), ['c1', 'c2']);
  assert.match(out[0][1].text, /금월선녀예요/); assert.match(out[1][1].text, /팔로우 확인해 주세요/);
  const say = (id, message) => [{ messages: { data: [{ id, message, created_time: at, from: { id: 'ga', username: 'a' } }] } }];
  chats = say('m1', geum.first_dm.quick_replies[0].title); await go({ IG_DM_TOKEN: 'main' });
  assert.equal(out.length, 3); assert.match(out[2][1].text, /@unmyeong_saju\.kr 팔로우하고/);
  follows = true; chats = say('m2', geum.follow_gate.not_following.quick_replies[0].title); await go({ IG_DM_TOKEN: 'main' });
  assert.equal(out.length, 7); assert.match(out[4][1].text, /설 전에 조심할 날/);
  assert.equal(out[6][1].attachment.payload.buttons[0].url, 'https://unmyeong-saju.com/p/newyear/?from=geumwol-01');
});

test('운명서재 직접 읽기: 전부터 되던 대로 me 로 보내고, 두 통 제한이 없다', async () => {
  const at = '2026-12-27T11:59:00+0000', urls = [], store = memStore();
  store.setNew = async (k, v) => (store.data.has(k) ? false : (store.data.set(k, v), true));
  const read = { media: async () => [{ id: cfg4.media_ids[0], caption: '' }], chats: async () => [], comments: async () => ['a', 'b', 'c', 'd'].map(u => ({ id: `c-${u}`, text: '🔥', username: u, timestamp: at })) };
  const real = globalThis.fetch;
  globalThis.fetch = async (u, o) => { urls.push(String(u)); return new Response('{}'); };
  try { await pollAccounts({ env: { IG_DM_TOKEN: 'main' }, store, configs: [cfg4], read, now: () => Date.parse('2026-12-27T12:00:00Z'), sleep: async () => {}, log: () => {} }); }
  finally { globalThis.fetch = real; }
  assert.equal(urls.filter(u => u.endsWith('/v23.0/me/messages')).length, 4);
  for (const c of [cfg4, geum]) assert.deepEqual([c.sender, c.hold], ['me', false]);
});

// 2026-12-28 에 같은 디엠을 두 번 보낸 실제 버튼 번호: 앞이 디엠함, 뒤가 알림
const INBOX = 'aWdfZAG1faXRlbToxOklHTWVzc2FnZAUlEOjE3ODQxNDc2MTEzODcwMzkxOjM0MDI4MjM2Njg0MTcxMDMwMTI0NDI1OTMyMjc1NDA5NTQwNDUxMDozMzE3NDM4Nzk1Njc0ODg4OTAzNjA4OTI2OTE4OTM0NTI4MAZDZD';
const HOOK = 'bmV3X2lnX2RtX2l0ZAW06MTpJR01lc3NhZA2VJRDoxNzg0MTQ3NjExMzg3MDM5MTozNDAyODIzNjY4NDE3MTAzMDEyNDQyNTkzMjI3NTQwOTU0MDQ1MTA6MzMxNzQzODc5NTY3NDg4ODkwMzYwODkyNjkxODkzNDUyODAZD';
test('버튼 번호: 알림과 디엠함의 번호가 달라도 같은 버튼이면 같은 표시, 다른 버튼이면 다른 표시', () => {
  assert.notEqual(INBOX, HOOK);
  assert.equal(tapKey(INBOX), 'tap/33174387956748889036089269189345280'); assert.equal(tapKey(HOOK), tapKey(INBOX));
  assert.equal(tapKey('m1'), 'tap/m1'); assert.notEqual(tapKey('m1'), tapKey('m2'));
});

const geumAll = geum, cfg4All = cfg4;
function live({ follows = true, only } = {}) {
  const [geum, cfg4] = [geumAll, cfg4All].map(c => ({ ...c, tap_only: only }));
  const store = memStore(), s = { t: Date.parse('2026-12-27T12:00:00Z'), out: [], follows, chats: [], fail: 0, gate: null };
  store.setNew = async (k, v) => (store.data.has(k) ? false : (store.data.set(k, v), true));
  const graph = { caption: async () => '', follows: async () => s.follows, username: async () => { if (s.name instanceof Error) throw s.name; return s.name; }, privateReply: async () => {}, publicReply: async () => {},
    send: async (id, m) => { await new Promise(r => setTimeout(r, 1)); if (s.fail > 0) { s.fail--; throw Error('boom'); } s.out.push(m); } };
  const read = { media: async () => [], comments: async () => [], chats: async () => { const c = s.chats; await s.gate; return c; } };
  const opt = { env: { META_APP_SECRET: SECRET, IG_DM_TOKEN: 'main', IG_DM_TOKEN_MALANG: 'tok' }, store, sleep: async () => {}, log: () => {} };
  const run = () => pollAccounts({ ...opt, configs: [geum, cfg4], graph, read, now: () => s.t, random: () => 0 });
  const direct = taps => answerTaps({ ...opt, configs: [mal, geum, cfg4], taps, graphFor: () => graph });
  const h = makeIgDmAccounts({ ...opt, configs: [cfg4], graphFor: () => graph, wake: { [OWNER]: async taps => { await direct(taps); await run(); } } });
  const post = b => { const raw = JSON.stringify(b); return h(new Request('https://x.test/hooks/instagram', { method: 'POST', headers: { 'X-Hub-Signature-256': sign(raw) }, body: raw })); };
  const inbox = (id, ago, title = geum.first_dm.quick_replies[0].title, username = 'guest') => { s.chats = [{ messages: { data: [{ id, message: title, created_time: new Date(s.t - ago).toISOString(), from: { id: 'u1', username } }] } }]; };
  return { s, store, run, direct, post, inbox };
}
const G = geum.follow_gate.payload;

test('운명서재 버튼 시험: 적힌 계정만 바로 답하고, 손님은 전처럼 읽어서 한 번만 답한다', async () => {
  const x = live({ only: ['ying_nabi'] });
  x.s.name = 'guest'; await x.direct(tap(G, { mid: HOOK }).entry[0].messaging); assert.equal(x.s.out.length, 0);
  x.inbox(INBOX, 2e3); await Promise.all([x.post(tap(G, { mid: HOOK })), x.run()]); await x.run(); assert.equal(x.s.out.length, 4);
  const y = live({ only: ['ying_nabi'] }); y.s.name = 'ying_nabi'; y.inbox(INBOX, 2e3, undefined, 'ying_nabi');
  await y.run(); assert.equal(y.s.out.length, 0); await y.post(tap(G, { mid: HOOK })); await y.run(); assert.equal(y.s.out.length, 4);
  const z = live({ only: ['ying_nabi'] }); z.s.name = Error('x'); await z.direct(tap(G, { mid: HOOK }).entry[0].messaging); assert.equal(z.s.out.length, 0);
});

test('운명서재 버튼: 디엠함에 안 보여도, 읽기가 도는 중이어도 알림을 받자마자 답한다', async () => {
  const x = live({ follows: false }); x.store.data.set('lock/geumwol01', { at: x.s.t });
  await x.post(tap(G, { mid: 'a1' })); assert.equal(x.s.out.length, 1); assert.match(x.s.out[0].text, /팔로우하고/);
  x.s.follows = true; await x.post(tap(G, { mid: 'a2' })); assert.equal(x.s.out.length, 5);
  await x.post(tap(G, { mid: 'a3', echo: true })); assert.equal(x.s.out.length, 5);
  await x.direct(tap('MALANG01_OPEN', { mid: 'a4' }).entry[0].messaging); assert.equal(x.s.out.length, 5);   // 말랑은 전처럼 읽어서만
});

test('운명서재 버튼: 읽기는 방금 누른 버튼에 답하지 않는다. 알림이 안 와서 1분이 지난 것만 답한다', async () => {
  const x = live(); x.inbox(INBOX, 5e3); await x.run(); assert.equal(x.s.out.length, 0);
  x.inbox(INBOX, 61e3); await x.run(); await x.run(); assert.equal(x.s.out.length, 4);
  await x.post(tap(G, { mid: HOOK })); assert.equal(x.s.out.length, 4);                 // 늦게 온 알림에도 다시 보내지 않는다
});

test('운명서재 버튼: 읽기 두 개와 알림 두 번이 한꺼번에 겹쳐도 네 통 한 번만 (12-28 겹친 상황)', async () => {
  for (const ago of [2e3, 90e3]) {                                                        // 방금 누른 것도, 1분 넘은 것도
    const x = live(); x.inbox(INBOX, ago);
    await Promise.all([x.run(), x.post(tap(G, { mid: HOOK })), x.run(), x.post(tap(G, { mid: HOOK }))]);
    await x.run(); assert.equal(x.s.out.length, 4, String(ago));
  }
  const y = live(); let open; y.s.gate = new Promise(r => { open = r; }); y.inbox(INBOX, 90e3);   // 읽기가 답하기 전 디엠함을 들고 있는 사이 알림이 답함
  const slow = y.run(); await y.direct(tap(G, { mid: HOOK }).entry[0].messaging); assert.equal(y.s.out.length, 4);
  open(); await slow; assert.equal(y.s.out.length, 4);
});

test('운명서재 버튼: 한 통도 못 보냈으면 1분 뒤 읽기가 다시, 중간에 끊겼으면 다시 보내지 않는다', async () => {
  const x = live(); x.inbox(INBOX, 2e3); x.s.fail = 1; await x.post(tap(G, { mid: HOOK })); assert.equal(x.s.out.length, 0);
  x.inbox(INBOX, 70e3); await x.run(); assert.equal(x.s.out.length, 4);
});

test('읽기 속도: 댓글이 50개여도 한꺼번에 확인하고, 같은 계정은 게시물·디엠함을 한 번만 읽는다. 새 댓글에만 한 번씩', async () => {
  const T = Date.parse('2026-12-27T12:00:00Z'), at = '2026-12-27T11:59:00+0000', store = memStore(), out = [], n = { media: 0, chats: 0 }; let live = 0, most = 0;
  store.setNew = async (k, v) => (store.data.has(k) ? false : (store.data.set(k, v), true));
  const get = store.get; store.get = async k => { live++; most = Math.max(most, live); await new Promise(r => setTimeout(r, 5)); live--; return get(k); };
  for (let i = 3; i < 50; i++) store.data.set(`comment/c${i}`, { at });
  const read = { media: async () => { n.media++; return [{ id: 'g', caption: geum.caption_tag }]; }, chats: async () => { n.chats++; return []; }, comments: async () => Array.from({ length: 50 }, (_, i) => ({ id: `c${i}`, text: '풀린다', username: `u${i}`, timestamp: at })) };
  const graph = { caption: async () => geum.caption_tag, follows: async () => true, privateReply: async id => { out.push(id); }, publicReply: async () => {}, send: async () => {} };
  const go = () => pollAccounts({ env: { IG_DM_TOKEN: 'main' }, store, configs: [geum, cfg4], graph, read, now: () => T, sleep: async () => {}, random: () => 0, log: () => {} });
  await go(); assert.deepEqual(out, ['c2', 'c1', 'c0']); assert.deepEqual(n, { media: 1, chats: 1 }); assert.ok(most >= 50);
  await Promise.all([go(), go()]); assert.equal(out.length, 3);                          // 두 바퀴가 겹쳐도 다시 보내지 않는다
  await Promise.all(['c0', 'c1', 'c2'].map(k => store.delete(`comment/${k}`))); await go(); assert.equal(out.length, 3);   // 댓글 표시가 없어도 같은 사람에게 디엠은 한 번
});

// ── 답글만 다는 릴스(reply_only) ──
const geum3 = JSON.parse(readFileSync(new URL('../netlify/functions/lib/igdm-geumwol03.json', import.meta.url), 'utf8'));
test('답글만 다는 릴스: 답글 하나만 달고 디엠은 한 통도 안 보낸다. 다른 릴스는 그대로, 실패하면 다시 단다', async () => {
  const only = { campaign: 'only', username: geum3.username, ig_user_id: geum3.ig_user_id, poll: true, hold: false, reply_only: true, keyword: '*', caption_tag: '#답글만', public_replies: ['들어와라!'] };
  const T = Date.parse('2026-12-28T12:00:00Z'), at = '2026-12-28T11:59:00+0000', out = [], store = memStore(); let fail = 1;
  store.setNew = async (k, v) => (store.data.has(k) ? false : (store.data.set(k, v), true));
  const caps = { r1: `토끼 ${geum.caption_tag}`, r3: `용띠 ${only.caption_tag}`, etc: '다른 글' }, c = (id, username, text = '풀린다') => ({ id, text, username, timestamp: at });
  const graph = { caption: async id => caps[id], follows: async () => assert.fail('팔로우를 볼 일이 없다'), privateReply: async id => { out.push(['dm', id]); }, send: async id => { out.push(['send', id]); },
    publicReply: async (id, m) => { if (id === 'd2' && fail-- > 0) throw Error('일시 오류'); out.push(['reply', id, m]); } };
  const read = { media: async () => Object.entries(caps).map(([id, caption]) => ({ id, caption })), chats: async () => [{ messages: { data: [{ id: 'm1', message: '안녕하세요', created_time: at, from: { id: 'ga', username: 'a' } }] } }],
    comments: async id => (id === 'r3' ? [c('pin', 'unmyeong_saju.kr'), c('d3', 'a', '또 왔다'), c('d2', 'b', '🐶'), c('d1', 'a')] : id === 'r1' ? [c('t1', 'z')] : assert.fail('다른 글은 읽지 않는다')) };
  const go = () => pollAccounts({ env: { IG_DM_TOKEN: 'main' }, store, configs: [geum, only, cfg4], graph, read, now: () => T, sleep: async () => {}, random: () => 0.99, log: () => {} });
  await go(); await go(); await go();
  assert.deepEqual(out.filter(o => o[0] === 'dm').map(o => o[1]), ['t1']); assert.equal(out.filter(o => o[0] === 'send').length, 0);
  assert.deepEqual(out.filter(o => o[0] === 'reply' && o[1][0] === 'd').map(o => o[1]).sort(), ['d1', 'd2', 'd3']);
  for (const o of out.filter(o => o[0] === 'reply' && o[1][0] === 'd')) assert.equal(o[2], only.public_replies[0]);
});

// ── 용띠·개띠 릴스: 버튼 뒤에는 딱 한 통 (사장님 2026-12-29 "DM 가게 해야지": 답글만 달던 것을 디엠으로) ──
test('용띠·개띠 릴스: 첫 디엠 → (팔로우 안내) → 막는 방법과 사이트 버튼이 붙은 한 통. 다른 릴스 버튼과 안 섞인다', async () => {
  const { POLLED } = await import('../netlify/functions/ig-dm.mjs'); assert.ok(POLLED.some(c => c.campaign === 'geumwol03'));
  const one = joinLines(geum3.final.text);
  assert.ok(one.length >= 500 && one.length <= 640, `한 통 글자 수 ${one.length}`);           // 메타 버튼 글 제한 640자
  for (const w of ['쌀 한 줌', '귤껍질', '새 건전지', '흙의 띠', '생년월일만 넣어도']) assert.ok(one.includes(w), w);
  assert.deepEqual(geum3.follow_gate.content, []); assert.ok(!geum3.follow_gate.thanks);
  assert.doesNotMatch(JSON.stringify(geum3), /조심할 날|소의 날|호랑이|말띠|토끼|쥐띠|소띠|원숭이|닭띠/);
  for (const x of [geum3.first_dm.text, geum3.follow_gate.not_following.text, geum3.final.text_no_link]) assert.ok(Buffer.byteLength(joinLines(x)) <= 1000);
  for (const t of [geum3.first_dm.quick_replies[0].title, geum3.follow_gate.not_following.quick_replies[0].title, geum3.final.button_title]) assert.ok([...t].length <= 20, t);
  const geum2 = JSON.parse(readFileSync(new URL('../netlify/functions/lib/igdm-geumwol02.json', import.meta.url), 'utf8'));
  const T = Date.parse('2026-12-29T12:00:00Z'), at = '2026-12-29T11:59:00+0000', out = [], store = memStore(); let follows = false, chats = [];
  store.setNew = async (k, v) => (store.data.has(k) ? false : (store.data.set(k, v), true));
  const caps = { r3: `용띠 개띠 ${geum3.caption_tag}`, r2: `쥐띠 ${geum2.caption_tag}` };
  const graph = { caption: async id => caps[id], follows: async () => follows, privateReply: async (id, m) => { out.push([id, m]); }, publicReply: async () => {}, send: async (id, m) => { out.push([id, m]); } };
  const read = { media: async () => Object.entries(caps).map(([id, caption]) => ({ id, caption })), chats: async () => chats, comments: async id => (id === 'r3' ? [{ id: 'c1', text: '풀린다', username: 'a', timestamp: at }] : []) };
  const go = () => pollAccounts({ env: { IG_DM_TOKEN: 'main' }, store, configs: [geum2, geum3, cfg4], graph, read, now: () => T, sleep: async () => {}, random: () => 0, log: () => {} });
  const say = (id, message) => [{ messages: { data: [{ id, message, created_time: at, from: { id: 'ga', username: 'a' } }] } }];
  await go(); await go(); assert.equal(out.length, 1); assert.match(out[0][1].text, /나쁜 운 막는 방법/);
  chats = say('m1', geum3.first_dm.quick_replies[0].title); await go(); assert.equal(out.length, 2); assert.match(out[1][1].text, /팔로우하고/);
  follows = true; chats = say('m2', geum3.follow_gate.not_following.quick_replies[0].title); await go(); await go();
  assert.equal(out.length, 3);                                                                // 고맙다는 글도 따로 없이 딱 한 통
  assert.equal(out[2][1].attachment.payload.text, one); assert.equal(out[2][1].attachment.payload.buttons[0].url, 'https://unmyeong-saju.com/p/newyear/?from=geumwol-03');
});

test('용띠·개띠 릴스: 전에 답글만 받은 댓글에도 디엠이 한꺼번에 한 번씩, 같은 사람은 한 번, 하나가 실패해도 나머지는 가고 다음에 다시', async () => {
  const T = Date.parse('2026-12-29T12:00:00Z'), at = '2026-12-28T13:00:00+0000', dm = [], store = memStore(); let fail = 1;
  store.setNew = async (k, v) => (store.data.has(k) ? false : (store.data.set(k, v), true));
  const list = Array.from({ length: 8 }, (_, i) => ({ id: `c${i}`, text: '풀린다', username: i === 7 ? 'u0' : `u${i}`, timestamp: at }));
  for (const c of list) store.data.set(`comment/${c.id}`, { at });                              // 전에 답글만 달고 남긴 표시
  const graph = { caption: async () => geum3.caption_tag, follows: async () => true, privateReply: async id => { if (id === 'c4' && fail-- > 0) throw Error('일시 오류'); dm.push(id); }, publicReply: async () => {}, send: async () => {} };
  const read = { media: async () => [{ id: 'r3', caption: geum3.caption_tag }], chats: async () => [], comments: async () => [...list] };
  const go = () => pollAccounts({ env: { IG_DM_TOKEN: 'main' }, store, configs: [geum3], graph, read, now: () => T, sleep: async () => {}, random: () => 0, log: () => {} });
  await go(); assert.equal(dm.length, 6); await go(); assert.equal(dm.length, 7);
  await go(); await go(); await go(); assert.equal(dm.length, 7); assert.equal(new Set(dm).size, 7);
});

// ── 호랑이띠·말띠 릴스: 버튼 뒤에는 딱 한 통 (사장님 2026-12-29 "앞으로 이렇게 하자": 조심할 날 빼고, 막는 방법 + 사이트 버튼을 한 개로, 500~600자) ──
const geum4 = JSON.parse(readFileSync(new URL('../netlify/functions/lib/igdm-geumwol04.json', import.meta.url), 'utf8'));
test('호랑이띠·말띠 릴스: 첫 디엠 → (팔로우 안내) → 막는 방법과 사이트 버튼이 붙은 한 통. 다른 릴스 버튼과 안 섞인다', async () => {
  const { POLLED } = await import('../netlify/functions/ig-dm.mjs'); assert.ok(POLLED.some(c => c.campaign === 'geumwol04'));
  const one = joinLines(geum4.final.text);
  assert.ok(one.length >= 500 && one.length <= 640, `한 통 글자 수 ${one.length}`);           // 메타 버튼 글 제한 640자
  for (const w of ['흰 종이', '팥 일곱 알', '덮을 천', '삼재', '생년월일만 넣어도']) assert.ok(one.includes(w), w);
  assert.deepEqual(geum4.follow_gate.content, []); assert.ok(!geum4.follow_gate.thanks);
  assert.doesNotMatch(JSON.stringify(geum4), /조심할 날|소의 날|토끼|쥐띠|소띠|용띠|개띠/);
  for (const x of [geum4.first_dm.text, geum4.follow_gate.not_following.text, geum4.final.text_no_link]) assert.ok(Buffer.byteLength(joinLines(x)) <= 1000);
  for (const t of [geum4.first_dm.quick_replies[0].title, geum4.follow_gate.not_following.quick_replies[0].title, geum4.final.button_title]) assert.ok([...t].length <= 20, t);
  const geum2 = JSON.parse(readFileSync(new URL('../netlify/functions/lib/igdm-geumwol02.json', import.meta.url), 'utf8'));
  const T = Date.parse('2026-12-29T12:00:00Z'), at = '2026-12-29T11:59:00+0000', out = [], store = memStore(); let follows = false, chats = [];
  store.setNew = async (k, v) => (store.data.has(k) ? false : (store.data.set(k, v), true));
  const caps = { r4: `호랑이띠 말띠 ${geum4.caption_tag}`, r2: `쥐띠 ${geum2.caption_tag}` };
  const graph = { caption: async id => caps[id], follows: async () => follows, privateReply: async (id, m) => { out.push([id, m]); }, publicReply: async () => {}, send: async (id, m) => { out.push([id, m]); } };
  const read = { media: async () => Object.entries(caps).map(([id, caption]) => ({ id, caption })), chats: async () => chats, comments: async id => (id === 'r4' ? [{ id: 'c1', text: '풀린다', username: 'a', timestamp: at }] : []) };
  const go = () => pollAccounts({ env: { IG_DM_TOKEN: 'main' }, store, configs: [geum2, geum4, cfg4], graph, read, now: () => T, sleep: async () => {}, random: () => 0, log: () => {} });
  const say = (id, message) => [{ messages: { data: [{ id, message, created_time: at, from: { id: 'ga', username: 'a' } }] } }];
  await go(); await go(); assert.equal(out.length, 1); assert.match(out[0][1].text, /나쁜 운 막는 방법/);
  chats = say('m1', geum4.first_dm.quick_replies[0].title); await go(); assert.equal(out.length, 2); assert.match(out[1][1].text, /팔로우하고/);
  follows = true; chats = say('m2', geum4.follow_gate.not_following.quick_replies[0].title); await go(); await go();
  assert.equal(out.length, 3);                                                                // 고맙다는 글도 따로 없이 딱 한 통
  assert.equal(out[2][1].attachment.payload.text, one); assert.equal(out[2][1].attachment.payload.buttons[0].url, 'https://unmyeong-saju.com/p/newyear/?from=geumwol-04');
});

// ── 원숭이띠·닭띠 릴스: 버튼 뒤에는 딱 한 통 (사장님 2026-12-29 "앞으로 이렇게 하자": 조심할 날 빼고, 막는 방법 + 사이트 버튼을 한 개로, 500~600자) ──
const geum5 = JSON.parse(readFileSync(new URL('../netlify/functions/lib/igdm-geumwol05.json', import.meta.url), 'utf8'));
test('원숭이띠·닭띠 릴스: 첫 디엠 → (팔로우 안내) → 막는 방법과 사이트 버튼이 붙은 한 통. 다른 릴스 버튼과 안 섞인다', async () => {
  const { POLLED } = await import('../netlify/functions/ig-dm.mjs'); assert.ok(POLLED.some(c => c.campaign === 'geumwol05'));
  const one = joinLines(geum5.final.text);
  assert.ok(one.length >= 500 && one.length <= 640, `한 통 글자 수 ${one.length}`);           // 메타 버튼 글 제한 640자
  for (const w of ['초록 잎', '마른 수건', '동전 하나', '흙이 쇠를', '생년월일만 넣어도']) assert.ok(one.includes(w), w);
  assert.deepEqual(geum5.follow_gate.content, []); assert.ok(!geum5.follow_gate.thanks);
  assert.doesNotMatch(JSON.stringify(geum5), /조심할 날|소의 날|호랑이|말띠|토끼|쥐띠|소띠|용띠|개띠/);
  for (const x of [geum5.first_dm.text, geum5.follow_gate.not_following.text, geum5.final.text_no_link]) assert.ok(Buffer.byteLength(joinLines(x)) <= 1000);
  for (const t of [geum5.first_dm.quick_replies[0].title, geum5.follow_gate.not_following.quick_replies[0].title, geum5.final.button_title]) assert.ok([...t].length <= 20, t);
  const geum2 = JSON.parse(readFileSync(new URL('../netlify/functions/lib/igdm-geumwol02.json', import.meta.url), 'utf8'));
  const T = Date.parse('2026-12-29T12:00:00Z'), at = '2026-12-29T11:59:00+0000', out = [], store = memStore(); let follows = false, chats = [];
  store.setNew = async (k, v) => (store.data.has(k) ? false : (store.data.set(k, v), true));
  const caps = { r5: `원숭이띠 닭띠 ${geum5.caption_tag}`, r2: `쥐띠 ${geum2.caption_tag}` };
  const graph = { caption: async id => caps[id], follows: async () => follows, privateReply: async (id, m) => { out.push([id, m]); }, publicReply: async () => {}, send: async (id, m) => { out.push([id, m]); } };
  const read = { media: async () => Object.entries(caps).map(([id, caption]) => ({ id, caption })), chats: async () => chats, comments: async id => (id === 'r5' ? [{ id: 'c1', text: '풀린다', username: 'a', timestamp: at }] : []) };
  const go = () => pollAccounts({ env: { IG_DM_TOKEN: 'main' }, store, configs: [geum2, geum5, cfg4], graph, read, now: () => T, sleep: async () => {}, random: () => 0, log: () => {} });
  const say = (id, message) => [{ messages: { data: [{ id, message, created_time: at, from: { id: 'ga', username: 'a' } }] } }];
  await go(); await go(); assert.equal(out.length, 1); assert.match(out[0][1].text, /나쁜 운 막는 방법/);
  chats = say('m1', geum5.first_dm.quick_replies[0].title); await go(); assert.equal(out.length, 2); assert.match(out[1][1].text, /팔로우하고/);
  follows = true; chats = say('m2', geum5.follow_gate.not_following.quick_replies[0].title); await go(); await go();
  assert.equal(out.length, 3);                                                                // 고맙다는 글도 따로 없이 딱 한 통
  assert.equal(out[2][1].attachment.payload.text, one); assert.equal(out[2][1].attachment.payload.buttons[0].url, 'https://unmyeong-saju.com/p/newyear/?from=geumwol-05');
});
