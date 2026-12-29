// 인스타 댓글 → 디엠 자동 응답 (사장님 2026-12-17: ManyChat 대신 메타 공식 API 로 무료).
// 댓글에 '사주' → 비공개 답장 1개(띠 버튼 4개) + 공개 답글 1개(3개 중 아무거나)
// → 손님이 띠 버튼을 누르면 그 띠 글 → 잠깐 뒤 마지막 글(SNS_SITE_LINK=on 일 때만 사이트 링크 버튼).
// 메타 규칙: 댓글 하나에 비공개 답장은 한 번, 댓글 단 지 7일 안. 다음 글은 손님이 버튼을 누르거나 답장한 뒤 24시간 안에만.
// 팔로우 확인(follow_gate, 사장님 2026-12-18 마을릴스 #4): 첫 디엠 버튼 [팔로우 확인] → 메타 프로필 API 의 is_user_follow_business 로
// 우리 계정 팔로워인지 보고, 맞으면 본 글 → 마지막 글(링크), 아니면 '아직 안 보여요' + 같은 버튼을 다시 보낸다.
// 문구는 igdm-<캠페인>.json 에 있고, 쓰는 파일 목록은 ig-dm.mjs 에 있다.
// 릴스마다 다른 문구 (사장님 2026-12-18): 댓글이 달린 게시물에 맞는 캠페인 하나만 고른다.
//   1) media_ids 에 그 게시물 아이디가 있는 캠페인 → 2) 게시물 설명(캡션)에 caption_tag 가 들어 있는 캠페인 → 3) media_ids 가 '*' 인 캠페인.
//   어디에도 안 맞으면 디엠을 보내지 않는다(엉뚱한 게시물에 엉뚱한 디엠 금지).
import crypto from 'node:crypto';

// 문구 파일은 한 줄씩 배열로 적는다. 배열이면 줄바꿈으로 잇는다.
export const joinLines = t => (Array.isArray(t) ? t.join('\n') : String(t ?? ''));

// 메타가 보낸 것인지 확인: X-Hub-Signature-256 = 'sha256=' + 앱 시크릿으로 만든 본문 HMAC-SHA256.
export function verifySignature(raw, header, secret) {
  if (!secret || typeof header !== 'string' || !header.startsWith('sha256=')) return false;
  const hex = header.slice(7);
  if (!/^[0-9a-f]{64}$/i.test(hex)) return false;
  const want = crypto.createHmac('sha256', secret).update(raw).digest();
  return crypto.timingSafeEqual(Buffer.from(hex, 'hex'), want);
}

// 댓글에 키워드가 있는지: 띄어 쓴 '사 주'·아이폰식 한글 조합(NFD)도 같은 글자로 본다.
// keyword 가 '*' 이면 어떤 댓글이든(이모지·GIF 포함) 맞음 (사장님 2026-12-18: "그 어떤 댓글이 달려도 디엠 발송").
export function hasKeyword(comment, keyword = '사주') {
  if (keyword === '*') return true;
  if (typeof comment !== 'string' || !keyword) return false;
  const norm = s => s.normalize('NFC').replace(/\s+/g, '');
  return norm(comment).includes(norm(keyword));
}

// 설정한 게시물인지: media_ids 에 '*' 가 있으면 모든 게시물.
export function mediaAllowed(cfg, mediaId) {
  const ids = cfg.media_ids || [];
  return ids.includes('*') || (!!mediaId && ids.includes(String(mediaId)));
}

// 같은 일을 두 번 하지 않기: 처음 보는 열쇠면 적어 두고 true, 이미 있으면 false.
// (메타는 응답이 늦으면 같은 알림을 최대 36시간 다시 보낸다.)
// 같은 버튼도 알림에는 new_ig_dm_item:…, 디엠함에는 ig_dm_item:… 으로 번호 앞부분이 다르게 온다(2026-12-28, 같은 디엠이 두 번 갔다).
// 맨 뒤 글 번호는 같으니 그것으로 표시한다. 풀 수 없는 번호는 그대로 쓴다.
export function tapKey(mid) {
  const raw = Buffer.from(String(mid).replace(/Z([ABCD])/g, (_, c) => ({ A: 'Z', B: '+', C: '/', D: '=' })[c]), 'base64').toString('latin1');
  return `tap/${raw.match(/ig_dm_item:.*:(\d{20,})$/)?.[1] || mid}`;
}

export async function claim(store, key) {
  if (await store.get(key)) return false;
  if (store.setNew) return store.setNew(key, { at: new Date().toISOString() });   // 알림과 2분 읽기가 겹쳐도 한쪽만 보낸다
  await store.set(key, { at: new Date().toISOString() });
  return true;
}

// 글 + 빠른 답장 버튼(첫 디엠, '팔로우가 안 보여요' 글).
export function withButtons(m) {
  return {
    text: joinLines(m.text),
    quick_replies: m.quick_replies.map(q => ({ content_type: 'text', title: q.title, payload: q.payload })),
  };
}

export const firstDm = cfg => withButtons(cfg.first_dm);

// 마지막 글: 사이트 링크는 SNS_SITE_LINK=on(토스 정식 결제)일 때만 (CLAUDE.md SNS 게시 규칙, meta.with_link 와 같은 조건).
export function finalMessage(cfg, linkOn) {
  const f = cfg.final;
  if (!linkOn) return { text: joinLines(f.text_no_link) };
  return {
    attachment: {
      type: 'template',
      payload: { template_type: 'button', text: joinLines(f.text), buttons: [{ type: 'web_url', url: f.url, title: f.button_title }] },
    },
  };
}

// 메타 그래프 API. 기본은 페이스북 로그인 방식(meta.py 와 같은 graph.facebook.com v23.0, 페이지 토큰)이고,
// 인스타 로그인 방식 토큰이면 IG_DM_GRAPH=https://graph.instagram.com/v23.0 으로 바꾼다. 'me' 는 토큰 주인(페이지/인스타 계정).
export function graphClient(env, fetchImpl = fetch) {
  const host = (env.IG_DM_GRAPH || 'https://graph.facebook.com/v23.0').replace(/\/$/, '');
  const sender = env.IG_DM_SENDER || 'me';
  const get = async path => {
    const r = await fetchImpl(`${host}/${path}`, { headers: { Authorization: `Bearer ${env.IG_DM_TOKEN}` } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(`graph ${path.split('?')[0]} ${r.status} ${JSON.stringify(j.error || j).slice(0, 300)}`);
    return j;
  };
  const post = async (path, body) => {
    const r = await fetchImpl(`${host}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.IG_DM_TOKEN}` },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(`graph ${path} ${r.status} ${JSON.stringify(j.error || j).slice(0, 300)}`);
    return j;
  };
  return {
    // 게시물 설명(캡션). 캠페인 고르기에 쓴다.
    caption: async mediaId => (await get(`${mediaId}?fields=caption`)).caption || '',
    privateReply: (commentId, message) => post(`${sender}/messages`, { recipient: { comment_id: commentId }, message }),
    send: (igsid, message) => post(`${sender}/messages`, { recipient: { id: igsid }, message }),
    publicReply: (commentId, message) => post(`${commentId}/replies`, { message }),
    username: async igsid => (await get(`${igsid}?fields=username`)).username,
    // 손님이 우리 계정을 팔로우하는지 (인스타 사용자 프로필 API, 손님이 먼저 디엠·버튼을 누른 뒤에만 볼 수 있다).
    follows: async igsid => {
      const j = await get(`${igsid}?fields=is_user_follow_business`);
      if (typeof j.is_user_follow_business !== 'boolean') throw Error('graph profile: is_user_follow_business 없음');
      return j.is_user_follow_business;
    },
  };
}

// 캡션에 태그가 있는지: 대소문자·띄어쓰기 무시.
export function captionHas(caption, tag) {
  if (typeof caption !== 'string' || !tag) return false;
  const norm = s => s.normalize('NFC').toLowerCase().replace(/\s+/g, '');
  return norm(caption).includes(norm(tag));
}

// 계정이 여러 개일 때: 문구 파일의 account(예: 'malang')마다 환경 변수를 IG_DM_TOKEN_MALANG 처럼 따로 읽는다.
// account 가 없는 문구 파일은 지금까지처럼 이름표 없는 변수(운명서재)를 쓴다. 토큰은 계정끼리 섞이지 않는다.
export function accountEnv(env, account) {
  if (!account) return env;
  const tag = `_${account.toUpperCase()}`;
  const own = { ...env };
  for (const k of ['IG_USER_ID', 'IG_DM_TOKEN', 'IG_DM_GRAPH', 'IG_DM_SENDER', 'IG_DM_PUBLIC_REPLY', 'META_APP_SECRET']) {
    if (env[k + tag]) own[k] = env[k + tag];
    else if (k !== 'META_APP_SECRET') delete own[k];                      // 앱 시크릿만 같은 앱이면 같이 쓴다
  }
  return own;
}

// 알림 묶음(entry)마다 받은 계정을 보고 그 계정의 문구·토큰으로만 답한다.
// wake: { 계정 번호: 함수(누른 버튼들) }. 직접 읽는 계정(igdm-poll.mjs)의 알림이 오면 누른 버튼을 넘겨주고 바로 한 번 읽어 보라고 깨운다.
export function makeIgDmAccounts({ env, store, configs, graphFor = graphClient, wake = {}, ...rest }) {
  const log = rest.log || console.log;
  const names = [...new Set(configs.map(c => c.account || ''))];
  const accounts = names.map(name => {
    const own = accountEnv(env, name);
    const ready = !name || (!!own.IG_USER_ID && !!own.IG_DM_TOKEN);
    return { name, own, ready, handler: makeIgDm({ ...rest, env: own, store, graph: graphFor(own), config: configs.filter(c => (c.account || '') === name) }) };
  });
  const main = accounts.find(a => !a.name) || { own: env, handler: makeIgDm({ ...rest, env, store, graph: graphFor(env), config: [] }) };
  return async req => {
    if (req.method !== 'POST') return main.handler(req);
    const raw = Buffer.from(await req.arrayBuffer());
    const sig = req.headers.get('x-hub-signature-256');
    const pass = (a, body) => {
      const text = JSON.stringify(body);
      const again = 'sha256=' + crypto.createHmac('sha256', a.own.META_APP_SECRET).update(text).digest('hex');
      return a.handler(new Request(req.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': again }, body: text }));
    };
    let body = null;
    try { body = JSON.parse(raw.toString('utf8')); } catch { /* 아래에서 원래 처리로 넘긴다 */ }
    const same = () => main.handler(new Request(req.url, { method: 'POST', headers: req.headers, body: raw }));
    if (!body || body.object !== 'instagram' || !Array.isArray(body.entry)) return same();
    const woken = body.entry.filter(e => Object.hasOwn(wake, String(e?.id)));
    if (woken.length) {
      if (!verifySignature(raw, sig, env.META_APP_SECRET)) { log('igdm 서명이 맞지 않아 버림', '깨우기'); return new Response('bad signature', { status: 401 }); }
      const real = woken.filter(e => (e.changes || []).some(c => c.field === 'comments') || (e.messaging || []).some(m => (m.message && !m.message.is_echo) || m.postback));
      for (const id of new Set(real.map(e => String(e.id)))) {
        const taps = real.filter(e => String(e.id) === id).flatMap(e => e.messaging || []).filter(m => !m.message?.is_echo && (m.message?.quick_reply?.payload || m.postback?.payload));
        const texts = real.filter(e => String(e.id) === id).flatMap(e => e.messaging || []).filter(m => m.message?.text && !m.message.is_echo);   // 손님이 쓴 글(igdm-direct.mjs 가 고른다)
        try { await wake[id](taps, texts); } catch (e) { log('igdm 깨우기 실패', String(e.message || e)); }
      }
      body.entry = body.entry.filter(e => !woken.includes(e));
      if (!body.entry.length) return new Response('ok');
    }
    const groups = new Map();
    for (const e of body.entry) {
      const a = accounts.find(x => x.name && x.ready && String(x.own.IG_USER_ID) === String(e?.id)) || main;
      groups.set(a, [...(groups.get(a) || []), e]);
    }
    if (!woken.length && groups.size === 1 && groups.has(main)) return same();
    for (const a of groups.keys()) {
      if (!verifySignature(raw, sig, a.own.META_APP_SECRET)) {           // 어느 계정이든 서명이 틀리면 통째로 버린다
        log('igdm 서명이 맞지 않아 버림', a.name || '기본');
        return new Response('bad signature', { status: 401 });
      }
    }
    for (const [a, entry] of groups) await pass(a, { ...body, entry });
    return new Response('ok');
  };
}

export function makeIgDm({ env, store, graph, config, sleep = ms => new Promise(r => setTimeout(r, ms)), random = Math.random, log = console.log }) {
  const self = new Set([env.IG_USER_ID || '17841476113870391']);
  const configs = Array.isArray(config) ? config : [config];

  // 댓글이 달린 게시물에 맞는 캠페인 (위 1~3 순서). 캡션은 필요할 때만 한 번 읽는다.
  async function pickCampaign(media) {
    const byId = configs.find(c => media && (c.media_ids || []).includes(String(media)));
    if (byId) return byId;
    const tagged = configs.filter(c => c.caption_tag);
    if (media && tagged.length && graph.caption) {
      let cap = '';
      try { cap = await graph.caption(media); }
      catch (e) { log('igdm 캡션 읽기 실패', String(e.message || e)); }
      const byTag = tagged.find(c => captionHas(cap, c.caption_tag));
      if (byTag) return byTag;
    }
    return configs.find(c => (c.media_ids || []).includes('*')) || null;
  }

  // 버튼 값으로 캠페인 찾기: 버튼 값은 캠페인마다 다르게 적는다(테스트가 확인).
  const campaignForPayload = p => configs.find(c => c.follow_gate?.payload === p || c.open?.payload === p || c.tti?.[p]) || null;

  async function onComment(v, ownerId) {
    const id = v.id || v.comment_id;
    const from = v.from?.id;
    if (!id) return;
    if (from && (self.has(from) || from === ownerId)) return;            // 우리 공개 답글이 다시 알림으로 오는 것
    if (!configs.some(c => hasKeyword(v.text, c.keyword))) return;
    const media = v.media?.id;
    const cfg = await pickCampaign(media);
    if (!cfg || !hasKeyword(v.text, cfg.keyword)) return log('igdm 이 게시물에 맞는 문구가 없어 안 보냄', { comment: id, media });
    // 우리 공개 답글·고정 댓글에 키워드가 들어 있어도 답글이 답글을 부르지 않게, 계정 이름으로 한 번 더 거른다.
    if (cfg.username && v.from?.username === cfg.username) return;
    const mark = `${cfg.comment_key || 'comment'}/${id}`;                 // comment_key: 답글만 달던 릴스를 디엠으로 바꿀 때, 전에 답글만 받은 댓글도 새 표시로 한 번 더 본다
    if (!(await claim(store, mark))) return log('igdm 이미 답한 댓글', id);
    // reply_only: 디엠은 보내지 않고 공개 답글만 단다 (사장님 2026-12-28: 프로필 링크로 보내는 릴스). 못 달았으면 표시를 지워 다음에 다시 단다.
    if (cfg.reply_only) {
      try { await publicReply(cfg, id, true); }
      catch (e) { await store.delete(mark); throw e; }
      return;
    }
    // 같은 사람은 게시물마다 한 번 (사장님 2026-12-18): 같은 게시물에 여러 번 달아도 한 번, 다른 게시물에 달면 또 보낸다.
    const userKey = from ? `user/${cfg.campaign}/${media || 'no-media'}/${from}` : null;
    if (userKey && !(await claim(store, userKey))) {
      // 디엠은 한 번만, 공개 답글은 댓글마다 (사장님 2026-12-18: "답글도 자동으로 달게 해")
      log('igdm 이미 디엠 받은 사람: 답글만 단다', { comment: id, media });
      return publicReply(cfg, id);
    }
    try {
      await graph.privateReply(id, firstDm(cfg));
      log('igdm 첫 디엠 보냄', { comment: id, media, campaign: cfg.campaign });
    } catch (e) {
      // 못 보냈으면 표시를 지워서, 같은 알림이 다시 오거나 같은 사람이 다시 댓글을 달면 한 번 더 해 본다.
      await store.delete(mark);
      if (userKey) await store.delete(userKey);
      throw e;
    }
    await publicReply(cfg, id);
  }

  // 댓글에 공개 답글: 문구 파일 public_replies 중 하나를 돌아가며. 실패해도 디엠 흐름은 그대로.
  async function publicReply(cfg, id, must = false) {
    const replies = cfg.public_replies || [];
    if (!replies.length || env.IG_DM_PUBLIC_REPLY === 'off') return;
    try {
      await graph.publicReply(id, replies[Math.floor(random() * replies.length)]);
      log('igdm 공개 답글 담', { comment: id, campaign: cfg.campaign });
    } catch (e) { log('igdm 공개 답글 실패', String(e.message || e)); if (must) throw e; }
  }

  async function onMessaging(ev, ownerId) {
    if (ev.message?.is_echo) return;                                      // 우리가 보낸 글이 되돌아온 것
    const who = ev.sender?.id;
    const payload = ev.message?.quick_reply?.payload || ev.postback?.payload;
    const cfg = payload ? campaignForPayload(payload) : null;
    if (!cfg) return;
    const gate = cfg.follow_gate;
    const isGate = !!gate && payload === gate.payload;
    const isOpen = !!cfg.open && payload === cfg.open.payload;           // 팔로우 확인 없이 바로 여는 버튼
    if (!who || self.has(who) || who === ownerId || !payload || !(isGate || isOpen || cfg.tti?.[payload])) return;
    const mid = ev.message?.mid || ev.postback?.mid;
    if (mid && !(await claim(store, tapKey(mid)))) return log('igdm 이미 답한 버튼', mid);
    if (isGate) {
      let ok, sure = true;
      if (await store.get(`direct/free/${who}`)) { ok = true; sure = false; }     // 먼저 DM 을 보낸 손님은 팔로우를 묻지 않는다(사장님 2026-12-30)
      else try { ok = await graph.follows(who); }
      catch (e) {
        // 확인이 안 되면(권한·토큰 문제) 손님을 막지 않고 보낸다. 기록을 보고 고친다.
        log('igdm 팔로우 확인 실패, 확인 없이 보냄', String(e.message || e));
        ok = true; sure = false;
      }
      if (!ok) {
        await graph.send(who, withButtons(gate.not_following));
        return log('igdm 팔로우 안 함, 다시 안내');
      }
      if (sure && gate.thanks) await graph.send(who, { text: joinLines(gate.thanks) });   // 팔로우가 확인된 사람에게만 고맙다고 한다
      for (const m of gate.content) await graph.send(who, { text: joinLines(m) });
    } else if (isOpen) {
      for (const m of cfg.open.content) await graph.send(who, { text: joinLines(m) });
    } else {
      await graph.send(who, { text: joinLines(cfg.tti[payload]) });
    }
    await sleep(cfg.final_delay_ms ?? 500);
    const linkOn = cfg.site_link === true || env.SNS_SITE_LINK === 'on';     // site_link: 이 문구에는 링크를 넣기로 따로 정한 것
    if (!linkOn) log('igdm SNS_SITE_LINK 가 on 이 아니라 마지막 글을 사이트 링크 없이 보냄');
    await graph.send(who, finalMessage(cfg, linkOn));
    log('igdm 본 글·마지막 글 보냄', { payload, campaign: cfg.campaign, link: linkOn });
  }

  const handle = async req => {
    if (req.method === 'GET') {
      // 메타 웹훅 등록 확인: 대시보드에 적은 확인 토큰이 맞으면 challenge 를 그대로 돌려준다.
      const q = new URL(req.url).searchParams;
      if (q.get('hub.mode') === 'subscribe' && env.IG_VERIFY_TOKEN && q.get('hub.verify_token') === env.IG_VERIFY_TOKEN) {
        return new Response(q.get('hub.challenge') || '', { status: 200 });
      }
      return new Response('forbidden', { status: 403 });
    }
    if (req.method !== 'POST') return new Response('method', { status: 405 });
    const raw = Buffer.from(await req.arrayBuffer());
    if (!verifySignature(raw, req.headers.get('x-hub-signature-256'), env.META_APP_SECRET)) {
      log('igdm 서명이 맞지 않아 버림');
      return new Response('bad signature', { status: 401 });
    }
    let body;
    try { body = JSON.parse(raw.toString('utf8')); } catch { return new Response('bad json', { status: 400 }); }
    if (body.object !== 'instagram') return new Response('ok');
    for (const entry of body.entry || []) {
      for (const ch of entry.changes || []) {
        if (ch.field !== 'comments') continue;
        try { await onComment(ch.value || {}, entry.id); } catch (e) { log('igdm 댓글 처리 실패', String(e.message || e)); }
      }
      for (const ev of entry.messaging || []) {
        try { await onMessaging(ev, entry.id); } catch (e) { log('igdm 디엠 처리 실패', String(e.message || e)); }
      }
    }
    // 실패해도 200: 메타가 같은 알림을 계속 다시 보내다 웹훅을 끄는 일을 막는다(실패는 함수 기록에 남는다).
    return new Response('ok');
  };
  return Object.assign(handle, { onComment, onMessaging });                  // 직접 읽기(igdm-poll.mjs)도 같은 처리를 쓴다
}
