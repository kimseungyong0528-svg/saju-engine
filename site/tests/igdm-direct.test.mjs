// 손님이 먼저 보낸 디엠(사장님 2026-12-30): 띠·오타를 알아듣고, 띠마다 다른 글 한 통, 문의·대화 중인 손님에겐 끼어들지 않는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import crypto from 'node:crypto';
import { answerDirect, findTti, isInquiry, pollDirect } from '../netlify/functions/lib/igdm-direct.mjs';
import { answerTaps } from '../netlify/functions/lib/igdm-poll.mjs';
import { joinLines, makeIgDmAccounts } from '../netlify/functions/lib/igdm.mjs';

process.env.IG_DM_TOKEN ||= '';
const { POLLED, DIRECT } = await import('../netlify/functions/ig-dm.mjs');
const by = n => POLLED.find(c => c.campaign === n), snake = by('geumwol06-snake'), pig = by('geumwol06-pig');
const T = Date.parse(DIRECT.since) + 3600e3;

function live({ follows = true, talked = false, fail = 0, direct = DIRECT } = {}) {
  const data = new Map(), s = { out: [], follows, talked, fail, chats: [], data };
  const store = { get: async k => data.get(k) ?? null, set: async (k, v) => { data.set(k, v); }, delete: async k => { data.delete(k); }, setNew: async (k, v) => (data.has(k) ? false : (data.set(k, v), true)) };
  const graph = { follows: async () => s.follows, username: async () => 'a', send: async (id, m) => { if (s.fail-- > 0) throw Error('boom'); s.out.push(m); } };
  const opt = { env: { IG_DM_TOKEN: 'main' }, store, direct, configs: POLLED, graphFor: () => graph, history: async () => s.talked, sleep: async () => {}, now: () => T, log: () => {} };
  let n = 0;
  s.ev = (text, mid = `m${++n}`, who = 'u1') => ({ sender: { id: who }, message: { mid, text } });
  s.say = (text, mid, who) => answerDirect({ ...opt, texts: [s.ev(text, mid, who)] });
  s.answer = ev => answerDirect({ ...opt, texts: [ev] });
  s.tap = (payload, mid = `t${++n}`) => answerTaps({ env: opt.env, store, configs: POLLED, graphFor: () => graph, sleep: async () => {}, log: () => {}, taps: [{ sender: { id: 'u1' }, message: { mid, quick_reply: { payload } } }] });
  s.poll = () => pollDirect({ ...opt, read: { chats: async () => s.chats } });
  s.body = i => s.out[i].text || s.out[i].attachment.payload.text;
  return s;
}

test('띠 알아듣기: 오타·이모지·인사말이 섞여도 맞는 띠', () => {
  const ok = {
    뱀: ['뱀', '뱀띠', '뱀띠요', '뱀 띠', '뱀띠입니다!!', '배띠', '뱜띠', '벰띠', '뱀뛰', '뱀티', '뱀디요', '밤띠', '뱁띠', '🐍', '안녕하세요 저는 뱀띠예요', '영상 보고 왔어요 뱀띠입니다 방법 알려주세요', '뱀띠'.normalize('NFD'), 'qoaEl', '89년생 뱀띠'],
    돼지: ['돼지', '돼지띠', '돼지띠요~', '되지띠', '대지띠', '돼띠', '되지', '돼지뛰', '돼지티', '데지띠', '돠지띠', '돼쥐띠', '되쥐띠', '됴지띠', '뒈지띠', '돼찌띠', '🐷', '🐖 띠', '선녀님 돼지띠에요', 'ehowlEl'],
    쥐: ['쥐', '쥐띠', '지띠', '저는 지띠요', '🐭'], 소: ['소', '소띠', '소띠요', '🐮'], 호랑이: ['호랑이', '호랑이띠', '범띠', '호랭이띠', '🐯'], 토끼: ['토끼', '토끼띠', '토기띠', '도끼띠', '🐰'],
    용: ['용', '용띠', '용띠용', '🐲'], 말: ['말', '말띠', '말띠에요', '🐴'], 양: ['양', '양띠', '🐑'], 원숭이: ['원숭이', '원숭이띠', '윈숭이띠', '잔나비띠', '🐵'], 닭: ['닭', '닭띠', '닥띠', '달띠', '🐔'], 개: ['개', '개띠', '게띠', '강아지띠', '🐶'],
  };
  for (const [tti, list] of Object.entries(ok)) for (const s of list) assert.deepEqual(findTti(s), [tti], s);
  for (const s of ['풀린다', '안녕하세요', '감사합니다', '무슨 띠예요?', '제 띠요', '정말 고마워요', '이거 어떻게 해요', '말씀 잘 들었어요', '용기 얻고 가요', '어쩌지 때문에', '개인적으로 궁금해요', '소름 돋았어요', '머리띠', '양말 추천', '팔로우했어요', '네', '안 되지요', '', null]) assert.deepEqual(findTti(s), [], String(s));
  assert.deepEqual(new Set(findTti('저는 뱀띠고 남편은 돼지띠요')), new Set(['뱀', '돼지']));
  assert.deepEqual(new Set(findTti('쥐띠 돼지띠')), new Set(['쥐', '돼지']));
  for (const s of ['주문 문의드려요', '환불해 주세요', '뱀띠인데 결제가 안 돼요', '문의']) assert.equal(isInquiry(s), true, s);
  for (const s of ['뱀띠', '풀린다', '돼지띠요']) assert.equal(isInquiry(s), false, s);
});

test('뱀띠·돼지띠: 띠마다 자기 글 딱 한 통, 겁살·망신살이 섞이지 않는다', async () => {
  for (const [word, mine, own, not] of [['배띠요', snake, '겁살', /망신살|돼지띠/], ['되지띠', pig, '망신살', /겁살|뱀띠/]]) {
    const s = live(); await s.say(word);
    assert.equal(s.out.length, 1); const p = s.out[0].attachment.payload;
    assert.equal(p.text, joinLines(mine.final.text)); assert.ok(p.text.includes(own)); assert.doesNotMatch(p.text, not);
    assert.ok(p.text.length >= 450 && p.text.length <= 640, String(p.text.length));
  for (const c of [snake, pig]) { assert.match(joinLines(c.final.text), /이걸 몰라서 놓치면/); assert.doesNotMatch(joinLines(c.final.text), /한 달만/); }
    assert.equal(p.buttons[0].url, 'https://unmyeong-saju.com/p/newyear/?from=geumwol-06');
    assert.doesNotMatch(p.text, /했다면|조심할 날/);
    await s.say(word); await s.say(`${word} 띠`); assert.equal(s.out.length, 1);                   // 연달아 보내도 하루 한 번
  }
});

test('먼저 DM 을 보내면 팔로우를 안 했어도 똑같이 답한다. 팔로우 말도, 고맙다는 말도 안 붙는다', async () => {
  for (const [word, mine] of [['돼지띠', pig], ['뱀띠', snake], ['베띠', snake], ['뱸띠요', snake]]) {
    const s = live({ follows: false }); await s.say(word); assert.equal(s.out.length, 1); assert.equal(s.body(0), joinLines(mine.final.text));
  }
  const k = live({ follows: false }); await k.say('쥐띠'); assert.ok(k.out.length >= 1); for (const m of k.out) assert.doesNotMatch(JSON.stringify(m), /팔로우/);
  const c = live({ follows: false }); await c.tap('GEUMWOL04_OPEN'); assert.match(c.body(0), /아직 팔로우가 안 보여요/);   // 댓글로 온 손님은 전과 같다
});

test('호랑이띠·토끼띠 오타: 많이 틀려도 알아듣고, 비슷한 다른 말은 건드리지 않는다', () => {
  const ok = { 호랑이: '호랑이 호랑이띠 호랑이띠요 호랑이 호랑이띄 호랑이뛰 호랑이티 호랑이디 호랑이때 호랑이따 호랑이띠여 호랑띠 호랑이 호랑 호랑이요 호랭이 호랭이띠 호렁이띠 호링이띠 호란이띠 호라이띠 호량이띠 호롱이띠 호랑아띠 호랑미띠 호랑잉띠 호낭이띠 호앙이띠 후랑이띠 허랑이띠 호랗이띠 홀앙이띠 홀랑이띠 호땅이띠 호당이띠 호항이띠 효랑이띠 호랑ㅇ띠 호랑ㅣ띠 ㅎ랑이띠 호이띠 호랑이ㄸ 호랑이ㄸㅣ 범띠 범띠요 범티 범 범이띠 범디 🐯 🐅 ghfkddl ghfkddlEl qjaEl 저는호랑이띠에요 86년생호랑이띠 86호랑이 타이거띠 호랑이입니다 호랭이요 흐랑이띠 호렝이띠 호랑이띠에용 호랑이띠임다 오랑이띠 호라잉띠 랑이띠 호랑이띠랍니다', 토끼: '토끼 토끼띠 토끼띠요 토끼 토끼띄 토끼뛰 토끼티 토끼디 토끼때 토끼따 토끼여 토끼요 토기 토기띠 토까띠 토끼끼 토깨띠 토깽이띠 토깽이 토껴띠 토키띠 토키 토꺼띠 토께띠 토꾸띠 토띠 톡끼띠 톳끼띠 톡기띠 돋끼띠 도끼띠 도기띠 도끼 또끼띠 또기띠 투끼띠 터끼띠 토ㄲㅣ띠 토끼ㄸ 토끼ㄸㅣ 토키티 토끼미 토끼이띠 토끼기 톤끼띠 통끼띠 토끠띠 토끄띠 토개띠 토게띠 토끼띠랍니다 토낑띠 퇴끼띠 퇴끼 퉤끼띠 포끼띠 🐰 🐇 xhRl xhRlEl xhRldy 저토끼띠요 87년생토끼띠 87토끼 토끼입니다 토끼띠임다 묘띠 토끼띠에용 토꺄띠 토끼삐' };
  for (const [tti, list] of Object.entries(ok)) for (const s of list.split(' ')) assert.deepEqual(findTti(s), [tti], s);
  for (const s of ['깨띠', '개띠', '게띠']) assert.deepEqual(findTti(s), ['개'], s);
  for (const s of '노랑이 사랑이 신랑이 자랑이에요 토요일 토마토 도깨비 도착했어요 범인 호감 호박 후기 후라이 허리띠 오늘 포기했어요 톡주세요 터키여행 통기타 퇴근 재회 묘해요 도끼로 또기다려요 노란띠 태권도띠'.split(' ')) assert.deepEqual(findTti(s), [], s);
});

test('호랑이띠·토끼띠: 묻지 않고 바로 재물복 글 한 통. 팔로우 없이', async () => {
  for (const [word, camp, own, not] of [['호랑이띠', 'geumwol07-tiger', /입춘대길/, /토끼|복조리/], ['토끼띠', 'geumwol07-rabbit', /복조리/, /호랑이|입춘대길/]]) {
    const cfg = by(camp), text = joinLines(cfg.final.text);
    const s = live({ follows: false }); await s.say(word);
    assert.equal(s.out.length, 1); assert.equal(s.body(0), text); assert.equal(s.out[0].quick_replies, undefined);
    assert.match(text, own); assert.doesNotMatch(text, not); assert.doesNotMatch(text, /했다면|조심할 날/);
    assert.ok(text.length >= 500 && text.length <= 640, String(text.length)); assert.equal(cfg.final.url, 'https://unmyeong-saju.com/p/wealth/?from=geumwol-07'); assert.match(text, /금월선녀의 재물사주/); assert.doesNotMatch(text, /신년운세|돈 기운/);
  }
});

test('한 띠에 릴스를 둘 적어 두면: 어떤 영상인지 묻고, 고른 글 한 통. 알림을 놓쳐 글자로 읽혀도', async () => {
  const direct = { ...DIRECT, reels: { ...DIRECT.reels, 호랑이: [{ campaign: 'geumwol07-tiger', label: '🐯 2027 재물복' }, { campaign: 'geumwol04', label: '나쁜 운 신호 3가지' }] } }, text = joinLines(by('geumwol07-tiger').final.text);
  const s = live({ follows: false, direct }); await s.say('호랑이띠');
  assert.equal(s.out.length, 1); const q = s.out[0].quick_replies; assert.equal(q.length, 2);
  await s.tap(q[0].payload); assert.equal(s.out.length, 2); assert.equal(s.body(1), text);
  const p = live({ follows: false, talked: true, direct }); await p.say('호랑이띠'); await p.say(q[0].title); assert.equal(p.out.length, 2); assert.equal(p.body(1), text);
  const o = live({ follows: false, direct }); await o.say('호랑이띠'); await o.tap(q[1].payload); assert.ok(o.out.length >= 2); for (const m of o.out) assert.doesNotMatch(JSON.stringify(m), /팔로우/);
});

test('띠가 없으면 열두 띠 버튼 한 번, 고르면 그 띠 글. 두 띠면 고르게 한다', async () => {
  const s = live(); await s.say('안녕하세요'); await s.say('저기요');
  assert.equal(s.out.length, 1); assert.equal(s.out[0].quick_replies.length, 12); for (const q of s.out[0].quick_replies) assert.ok([...q.title].length <= 20);
  await s.say('🐍 뱀띠'); assert.equal(s.body(1), joinLines(snake.final.text));
  for (const [t, title] of Object.entries(DIRECT.titles)) assert.deepEqual(findTti(title), [t]);
  const b = live(); await b.say('뱀띠랑 돼지띠요'); assert.deepEqual(b.out[0].quick_replies.map(q => q.title).sort(), ['🐍 뱀띠', '🐷 돼지띠'].sort());
});

test('끼어들지 않기: 문의, 우리와 대화하던 손님의 다른 말, 우리가 보낸 글, 긴 사연', async () => {
  const s = live({ talked: true });
  for (const x of ['주문 문의요', '뱀띠인데 환불돼요?', '감사합니다', '네 알겠어요', '뱀띠 '.repeat(40)]) await s.say(x);
  await answerDirect({ env: { IG_DM_TOKEN: 'x' }, store: {}, direct: DIRECT, configs: POLLED, graphFor: () => assert.fail, texts: [{ sender: { id: DIRECT.ig_user_id }, message: { mid: 'a', text: '뱀띠' } }, { sender: { id: 'u' }, message: { mid: 'b', text: '뱀띠', is_echo: true } }] });
  assert.equal(s.out.length, 0);
  await s.say('돼지띠'); assert.equal(s.out.length, 1);                                            // 대화하던 손님이라도 띠를 보내면 답한다
});

test('다른 띠는 그 띠 릴스 글, 양띠는 곧 올린다는 말', async () => {
  for (const [t, reels] of Object.entries(DIRECT.reels)) {
    for (const r of reels) { const c = by(r.campaign); assert.ok(c?.follow_gate, r.campaign); assert.ok([...r.label].length <= 20); }
    const s = live(); await s.say(DIRECT.titles[t]); assert.ok(s.out.length >= 1, t);
    if (reels[1]) assert.deepEqual(s.out[0].quick_replies.map(q => q.title), reels.map(r => r.label)); else if (reels[0]) assert.equal(s.out.at(-1).attachment.payload.text, joinLines(by(reels[0].campaign).final.text)); else assert.match(s.body(0), /양띠 이야기는 곧/);
  }
});

test('알림이 두 번 와도, 읽기와 겹쳐도 한 통. 못 보냈으면 읽기가 다시. 켜기 전·방금 온 글은 읽기가 안 건드린다', async () => {
  const chat = (id, text, ago) => ({ messages: { data: [{ id, message: text, created_time: new Date(T - ago).toISOString(), from: { id: 'u1', username: 'a' } }] } });
  const s = live(); await Promise.all([s.say('뱀띠', 'x1'), s.say('뱀띠', 'x1')]); s.chats = [chat('x1', '뱀띠', 90e3)]; await s.poll(); assert.equal(s.out.length, 1);
  const f = live({ fail: 1 }); await f.say('뱀띠', 'y1'); assert.equal(f.out.length, 0); f.chats = [chat('y1', '뱀띠', 90e3)]; await f.poll(); await f.poll(); assert.equal(f.out.length, 1);
  const o = live(); o.chats = [chat('z1', '뱀띠', 2 * 3600e3), chat('z2', '뱀띠', 10e3)]; await o.poll(); assert.equal(o.out.length, 0);
});

test('뱀띠·돼지띠, 재물운 릴스 댓글: 디엠 없이 답글만, 다섯 개 모두 DM 으로 띠를 보내라는 말', () => {
  for (const c of [by('geumwol06'), by('geumwol07')]) { assert.equal(c.reply_only, true); assert.equal(c.public_replies.length, 5); assert.ok(!c.first_dm);
  for (const r of c.public_replies) { assert.match(r, /메시지/); assert.match(r, /띠/); assert.doesNotMatch(r, /보냈다|갔다|스팸/); }
  }
});

test('재물운 프로필 링크 편(운명서재): 디엠 없이 답글만, 다섯 개 모두 프로필 링크로 오라는 말. 태그가 새 계정 편과 안 섞인다', () => {
  const c = by('geumwol08'), old = by('geumwol07'); assert.equal(c.ig_user_id, DIRECT.ig_user_id); assert.equal(c.username, 'unmyeong_saju.kr'); assert.equal(c.reply_only, true); assert.ok(!c.first_dm && !c.account);
  assert.equal(c.public_replies.length, 5); for (const r of c.public_replies) { assert.match(r, /링크/); assert.match(r, /프로필/); assert.doesNotMatch(r, /DM|디엠|메시지/); }
  assert.ok(!c.caption_tag.includes(old.caption_tag) && !old.caption_tag.includes(c.caption_tag));
});

test('돈복 용띠·개띠 편(운명서재): 디엠 없이 프로필 링크 답글만. 태그가 옛 용띠·개띠 편을 비롯해 어느 릴스와도 안 섞인다', () => {
  const c = by('geumwol09'), o = by('geumwol08'); for (const k of ['ig_user_id', 'username', 'reply_only', 'keyword', 'poll', 'site_link', 'sender']) assert.equal(c[k], o[k], k); assert.ok(!c.first_dm && !c.account);
  assert.equal(new Set(c.public_replies).size, 5); for (const r of c.public_replies) { assert.match(r, /링크/); assert.match(r, /프로필/); assert.doesNotMatch(r, /DM|디엠|메시지/); }
  for (const x of POLLED) if (x !== c && x.caption_tag) assert.ok(!c.caption_tag.includes(x.caption_tag) && !x.caption_tag.includes(c.caption_tag), x.campaign);
});

test('3일 날짜 편(운명서재): 띠가 바뀌어도 태그 하나로 답글만. 글에 띠 이름이 없고 다른 릴스와 안 섞인다', () => {
  const c = by('geumwol10'), o = by('geumwol09'); for (const k of ['ig_user_id', 'username', 'reply_only', 'keyword', 'poll', 'site_link', 'sender']) assert.equal(c[k], o[k], k); assert.ok(!c.first_dm && !c.account);
  assert.equal(new Set(c.public_replies).size, 5); for (const r of c.public_replies) { assert.match(r, /링크/); assert.match(r, /프로필/); assert.doesNotMatch(r, /DM|디엠|메시지|띠/); assert.ok(!o.public_replies.includes(r)); }
  for (const x of POLLED) if (x !== c && x.caption_tag) assert.ok(!c.caption_tag.includes(x.caption_tag) && !x.caption_tag.includes(c.caption_tag), x.campaign);
});

test('한 통 안의 방법이 다른 릴스와 안 겹친다', () => {
  const dir = new URL('../netlify/functions/lib/', import.meta.url);
  const rest = readdirSync(dir).filter(f => /^igdm-geumwol0[1-5]/.test(f)).map(f => readFileSync(new URL(f, dir), 'utf8')).join('');
  for (const w of ['이름표', '떡이나 빵', '노란 끈', '사탕', '단추', '양말']) assert.ok(!rest.includes(w), w);
  const rest6 = rest + readdirSync(dir).filter(f => /^igdm-geumwol06/.test(f)).map(f => readFileSync(new URL(f, dir), 'utf8')).join('');
  for (const w of ['입춘대길', '값 매기기', '돈벌이', '복조리', '세 사람', '몫부터']) assert.ok(!rest6.includes(w), w);
});

test('실제 알림 모양: 손님 글은 바로 넘어오고, 되물은 띠 버튼도 바로 답한다. 우리 글은 안 넘어온다', async () => {
  const s = live(), got = [], id = DIRECT.ig_user_id;
  const h = makeIgDmAccounts({ env: { META_APP_SECRET: 'x' }, store: {}, configs: [], wake: { [id]: async (taps, texts) => { got.push(texts); for (const t of texts) await s.answer(t); } }, log: () => {} });
  const post = message => { const raw = JSON.stringify({ object: 'instagram', entry: [{ id, messaging: [{ sender: { id: 'u1' }, recipient: { id }, message }] }] }); return h(new Request('https://x.test/h', { method: 'POST', headers: { 'X-Hub-Signature-256': 'sha256=' + crypto.createHmac('sha256', 'x').update(raw).digest('hex') }, body: raw })); };
  await post({ mid: 'a', text: '안녕하세요' }); assert.equal(s.out[0].quick_replies.length, 12);
  await post({ mid: 'b', text: '🐷 돼지띠', quick_reply: { payload: s.out[0].quick_replies[11].payload } }); assert.equal(s.body(1), joinLines(pig.final.text));
  await post({ mid: 'c', text: '뱀띠', is_echo: true }); await post({ mid: 'd', text: '지금 바로 확인하기 🐵🐔', quick_reply: { payload: 'GEUMWOL05_OPEN' } }); assert.equal(s.out.length, 2);
});

test('새 계정(전 말랑사주): 운명서재와 같은 글, 자기 토큰으로만. 토큰이 없으면 아무것도 안 보낸다', async () => {
  const { DIRECTS, DIRECT_MALANG: m } = await import('../netlify/functions/ig-dm.mjs');
  assert.equal(DIRECTS.length, 2); assert.notEqual(m.ig_user_id, DIRECT.ig_user_id); assert.deepEqual(m.reels, DIRECT.reels);
  const run = async (env, texts) => {
    const data = new Map(), out = [], used = [];
    const store = { get: async k => data.get(k) ?? null, set: async (k, v) => { data.set(k, v); }, delete: async k => { data.delete(k); }, setNew: async (k, v) => (data.has(k) ? false : (data.set(k, v), true)) };
    const graphFor = own => { used.push([own.IG_DM_TOKEN, own.IG_DM_SENDER]); return { follows: async () => false, send: async (id, x) => { out.push(x); } }; };
    await answerDirect({ env, store, direct: m, configs: POLLED, graphFor, history: async () => false, sleep: async () => {}, log: () => {}, texts: texts.map((text, i) => ({ sender: { id: 'c1' }, message: { mid: `q${i}`, text } })) });
    return { out, used };
  };
  for (const [w, c] of [['호랑이띠', 'geumwol07-tiger'], ['토끼띠요', 'geumwol07-rabbit'], ['뱀띠', 'geumwol06-snake']]) {
    const r = await run({ IG_DM_TOKEN: 'main', IG_DM_TOKEN_MALANG: 'mal' }, [w]);
    assert.deepEqual(r.used, [['mal', m.ig_user_id]]); assert.equal(r.out.length, 1); assert.equal(r.out[0].attachment.payload.text, joinLines(by(c).final.text));
  }
  assert.equal((await run({ IG_DM_TOKEN: 'main' }, ['호랑이띠'])).out.length, 0);
  assert.equal(by('geumwol07').ig_user_id, m.ig_user_id); assert.equal(by('geumwol07').account, 'malang');
});

test('아이디를 바꿔도 우리 고정 댓글에는 답글을 달지 않는다', async () => {
  const { makePoller } = await import('../netlify/functions/lib/igdm-poll.mjs');
  const data = new Map(), out = [], c = by('geumwol07'), at = new Date(T - 60e3).toISOString();
  const store = { get: async k => data.get(k) ?? null, set: async (k, v) => { data.set(k, v); }, delete: async k => { data.delete(k); }, setNew: async (k, v) => (data.has(k) ? false : (data.set(k, v), true)) };
  const read = { name: async () => 'new.id', media: async () => [{ id: 'p', caption: c.caption_tag }], chats: async () => [], comments: async () => [{ id: '1', text: '띠를 보내라', username: 'new.id', timestamp: at }, { id: '2', text: '호랑이띠', username: 'guest', timestamp: at }] };
  await makePoller({ env: { IG_DM_TOKEN: 'x', IG_USER_ID: c.ig_user_id }, store, configs: [c], read, now: () => T, log: () => {}, graph: { caption: async () => c.caption_tag, publicReply: async id => { out.push(id); } } })();
  assert.deepEqual(out, ['2']);
});
