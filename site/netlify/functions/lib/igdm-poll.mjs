// 메타 알림(웹훅) 없이, 우리 계정의 댓글과 디엠을 직접 읽어서 답한다. 댓글 알림은 앱 심사·사업자 인증이 있어야 오기 때문이다.
// 처리(키워드·겹침 막기·팔로우 확인·문구)는 igdm.mjs 의 것을 그대로 쓴다. 한 번 부르면 한 바퀴 돈다.
import { accountEnv, captionHas, graphClient, hasKeyword, makeIgDm, tapKey } from './igdm.mjs';

const DAY = 86400e3;
// 알림에 바로 답하는 문구(hold: false)의 버튼은 answerTaps 한 곳에서만 답한다. 읽기는 이만큼 지나도록 답이 없는 버튼(알림이 안 온 것)만 맡는다.
const TAP_WAIT = 60e3;
// 읽은 디엠에는 버튼 값이 없고 글자만 있다. 버튼 글자로 값을 찾는다. 다른 글(손님이 쓴 말)은 건드리지 않는다.
export function payloadForTitle(configs, text) {
  const t = String(text || '').trim();
  for (const c of configs) for (const q of [...(c.first_dm?.quick_replies || []), ...(c.follow_gate?.not_following?.quick_replies || [])]) if (q.title === t) return q.payload;
  return null;
}

export function reader(env, fetchImpl = fetch) {
  const host = (env.IG_DM_GRAPH || 'https://graph.facebook.com/v23.0').replace(/\/$/, ''), me = env.IG_USER_ID;
  const get = async path => {
    const r = await fetchImpl(`${host}/${path}`, { headers: { Authorization: `Bearer ${env.IG_DM_TOKEN}` } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(`graph ${path.split('?')[0]} ${r.status} ${JSON.stringify(j.error || j).slice(0, 300)}`);
    return j.data || [];
  };
  return {
    media: () => get(`${me}/media?fields=id,caption&limit=100`),                       // 최근 게시물 100개까지 (사장님 2026-12-28, 전에는 25개)
    comments: id => get(`${id}/comments?fields=id,text,username,timestamp,from&limit=50`),
    name: async () => { const r = await fetchImpl(`${host}/${me}?fields=username`, { headers: { Authorization: `Bearer ${env.IG_DM_TOKEN}` } }); return r.ok ? (await r.json()).username : null; },
    chats: () => get(`${me}/conversations?platform=instagram&fields=updated_time,messages.limit(5){id,created_time,from,message}&limit=25`),
  };
}

export function makePoller({ env, store, configs, graph = graphClient({ ...env, IG_DM_SENDER: env.IG_DM_SENDER || env.IG_USER_ID }), read = reader(env), now = Date.now, only = () => true, since = 0, hold = false, trial = 2, maxTry = 5, log = console.log, ...rest }) {
  let sent = 0;
  const counted = { ...graph, send: async (...a) => { const r = await graph.send(...a); sent++; return r; } };
  // hold: 버튼 뒤 디엠이 실제로 한 번 가기 전에는 첫 디엠을 trial 통까지만 보낸다(버튼을 눌러도 답이 없는 디엠이 퍼지지 않게). 한 번 가면 저절로 모두에게 열린다.
  const openKey = `open/${configs[0]?.campaign}`, trialKey = `trial/${configs[0]?.campaign}`;
  const h = makeIgDm({ ...rest, env, store, graph: counted, config: configs, log });
  const me = String(env.IG_USER_ID);
  const failed = async (key, e, what) => {
    const n = ((await store.get(`fail/${key}`))?.n || 0) + 1;
    await store.set(`fail/${key}`, { n, error: String(e.message || e) });
    log(`igdm ${what} 실패 (${n}번째)`, String(e.message || e));
  };
  const spent = async key => ((await store.get(`fail/${key}`))?.n || 0) >= maxTry;
  return async () => {
    const open = !hold || !!(await store.get(openKey));
    let left = open ? Infinity : trial - ((await store.get(trialKey))?.n || 0);
    for (const m of left > 0 ? await read.media() : []) {
      const mine = configs.filter(c => (c.media_ids || []).includes(String(m.id)) || captionHas(m.caption, c.caption_tag));
      if (!mine.length) continue;
      const list = (await read.comments(m.id)).reverse();                      // 오래된 댓글부터
      const us = await Promise.resolve(read.name?.()).catch(() => null);                 // 지금 우리 아이디: 아이디를 바꿔도 우리 고정 댓글에 답하지 않는다
      const mark = mine[0].comment_key || 'comment'; const jobs = [];   // at_once: 밀린 댓글에 한꺼번에 답한다. 하나씩 하면 서버 제한 30초에 끊긴다 (사장님 2026-12-29 "다 보내 지금 한꺼번에")
      const seen = new Set((await Promise.all(list.map(async c => (await store.get(`${mark}/${c.id}`)) && c.id))).filter(Boolean));   // 이미 답한 댓글은 한꺼번에 확인(하나씩 보면 댓글이 늘수록 느려진다)
      for (const c of list) {
        const username = c.username || c.from?.username, at = Date.parse(c.timestamp), key = `${mark}/${c.id}`;
        if (configs.some(x => x.username === username) || (us && us === username) || !only(username) || at < since || now() - at > 7 * DAY) continue;
        if (!mine.some(x => hasKeyword(c.text, x.keyword)) || left <= 0 || seen.has(c.id) || await spent(key)) continue;
        const answer = async () => { try {
          await h.onComment({ id: c.id, text: c.text, from: { id: c.from?.id || (username && `@${username}`), username }, media: { id: m.id } }, me);
          if (!open) { left--; await store.set(trialKey, { n: trial - left }); }
        }
        catch (e) { await failed(key, e, '첫 디엠'); } };
        if (open && mine[0].at_once) jobs.push(answer()); else await answer();
      }
      await Promise.all(jobs);
    }
    for (const chat of await read.chats()) {
      const last = (chat.messages?.data || [])[0];                             // 가장 새 글이 손님의 버튼일 때만 답한다
      if (!last || !last.from?.id || String(last.from.id) === me || configs.some(x => x.username === last.from.username)) continue;
      const payload = payloadForTitle(configs, last.message), key = last.id && tapKey(last.id), direct = configs.some(c => c.hold === false && c.follow_gate?.payload === payload && (!c.tap_only || c.tap_only.includes(last.from.username)));
      if (!payload || !only(last.from.username) || now() - Date.parse(last.created_time) > DAY || (direct && now() - Date.parse(last.created_time) < TAP_WAIT) || await store.get(key) || await store.get(`tap/${last.id}`) || await spent(key)) continue;
      sent = 0;
      try { await h.onMessaging({ sender: { id: last.from.id }, message: { mid: last.id, quick_reply: { payload } } }, me); if (hold && !open && sent) { await store.set(openKey, { at: new Date(now()).toISOString() }); log('igdm 버튼 뒤 디엠 성공, 이제 모든 댓글에 답함'); } }
      catch (e) {
        await failed(key, e, '버튼 답');
        if (!sent) await store.delete(key);                                    // 하나도 못 보냈을 때만 다시 해 본다 (같은 글을 두 번 보내지 않게)
      }
    }
  };
}

// 버튼을 누른 알림에 바로 답한다. 알림이 온 순간에는 디엠함을 읽어도 방금 누른 버튼이 없거나 다른 쪽이 읽는 중일 때가 있어서,
// 읽기만 하면 다음 2분 차례까지 답이 밀렸다(2026-12-28, 2분 3초). 답하는 곳은 여기 하나이고 읽기는 TAP_WAIT 뒤에만 나선다. 한 통도 못 보냈으면 표시를 지워 그때 읽기가 다시 해 본다.
// 시험 단계(hold)인 문구는 전처럼 읽어서만 답한다.
export async function answerTaps({ env, store, configs, taps, graphFor = graphClient, log = console.log, ...rest }) {
  for (const ev of taps || []) {
    const payload = ev.message?.quick_reply?.payload || ev.postback?.payload, mid = ev.message?.mid || ev.postback?.mid;
    const cfg = configs.find(c => c.poll && c.hold === false && c.follow_gate?.payload === payload);
    if (!cfg || !mid) continue;
    const own = { ...accountEnv(env, cfg.account), IG_USER_ID: cfg.ig_user_id };
    if (cfg.sender && !own.IG_DM_SENDER) own.IG_DM_SENDER = cfg.sender;
    if (!own.IG_DM_TOKEN) continue;
    const graph = graphFor(own), key = tapKey(mid);
    if (cfg.tap_only) {                                                           // 시험: 적힌 계정만 바로 답하고, 나머지 손님은 전처럼 읽어서 답한다
      let name; try { name = await graph.username(ev.sender?.id); } catch (e) { log('igdm 이름 확인 실패, 읽어서 답한다', String(e.message || e)); }
      if (!cfg.tap_only.includes(name)) continue;
    }
    let sent = 0, mine = false;
    const counted = { ...graph, send: async (...a) => { const r = await graph.send(...a); sent++; return r; }, follows: (...a) => { mine = true; return graph.follows(...a); } };
    try { await makeIgDm({ ...rest, env: own, store, graph: counted, config: [cfg], log }).onMessaging(ev, cfg.ig_user_id); }
    catch (e) {
      log('igdm 버튼 바로 답 실패, 읽어서 다시 해 본다', String(e.message || e));
      if (mine && !sent) await store.delete(key);
    }
  }
}

// 서버에서 한 바퀴: poll 이 켜진 문구 파일만. 토큰이 없으면 조용히 지나간다. 예약 실행과 알림이 겹쳐도 한 번에 하나만 돈다.
// 계정끼리는 동시에, 한 계정의 문구끼리는 5개씩 같이 돈다. 같은 계정의 게시물 목록·디엠함은 한 바퀴에 한 번만 읽는다.
export async function pollAccounts({ configs, now = Date.now, log = console.log, ...opt }) {
  const start = now(), on = configs.filter(c => c.poll && c.ig_user_id);
  await Promise.all([...new Set(on.map(c => c.ig_user_id))].map(id => pollAccount({ ...opt, configs: on.filter(c => c.ig_user_id === id), now, log })));
  if (now() - start > 15e3) log('igdm 읽기 한 바퀴가 오래 걸림', `${now() - start}ms`);
}

async function pollAccount({ env, store, configs, now, log, read, ...rest }) {
  let media, chats, name;
  const one = async cfg => {
    const own = { ...accountEnv(env, cfg.account), IG_USER_ID: cfg.ig_user_id };
    if (cfg.sender && !own.IG_DM_SENDER) own.IG_DM_SENDER = cfg.sender;            // 운명서재는 전부터 'me' 로 보내서 됐다
    if (!own.IG_DM_TOKEN) { log(`igdm ${cfg.account || cfg.campaign}: 토큰이 아직 없음`); return; }
    const lock = `lock/${cfg.campaign}`, mine = { at: now() };
    if (!(await store.setNew(lock, mine))) {
      const held = await store.get(lock);
      if (held && now() - held.at < 120e3) return;                         // 다른 쪽이 돌고 있음
      await store.delete(lock);                                                // 중간에 멈춘 자물쇠
      if (!(await store.setNew(lock, mine))) return;
    }
    const base = read || reader(own);
    const shared = { ...base, media: () => (media ||= base.media()), chats: () => (chats ||= base.chats()), name: () => (name ||= base.name?.()) };
    try { await makePoller({ hold: cfg.hold !== false, ...rest, read: shared, env: own, store, configs: [cfg], now, log })(); }
    catch (e) { log(`igdm ${cfg.account || cfg.campaign} 읽기 실패`, String(e.message || e)); }
    finally { await store.delete(lock); }
  };
  const line = [...configs];                                                     // 문구가 100개여도 서버 제한 30초 안에 끝나게 5개씩 같이 돈다
  await Promise.all(Array.from({ length: 5 }, async () => { while (line.length) await one(line.shift()); }));
}
