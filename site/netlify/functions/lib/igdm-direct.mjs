// 손님이 먼저 보낸 디엠에 답한다 (사장님 2026-12-30: 우리가 먼저 보내는 디엠이 스팸으로 빠져서, 손님이 DM 으로 자기 띠를 보내게).
// "뱀띠"·"배띠요"·🐍 처럼 띠를 알아들으면 → 팔로우를 묻지 않고(사장님 2026-12-30) 그 띠 릴스의 글. 띠가 없으면 열두 띠 버튼을 한 번만.
// 주문·환불 같은 문의와 이미 대화하던 손님의 다른 말에는 답하지 않는다(사장님이 직접). 문구와 띠별 릴스 목록은 igdm-direct.json.
import { accountEnv, claim, graphClient, joinLines, makeIgDm, tapKey, withButtons } from './igdm.mjs';
import { payloadForTitle } from './igdm-poll.mjs';

const DAY = 86400e3, WAIT = 60e3, LONG = 60;
// 손님이 직접 쓴 글, 또는 우리가 띠를 되물은 버튼(TTI_…)
export const isTyped = ev => !!ev.message?.text && !ev.message.is_echo && (!ev.message.quick_reply || String(ev.message.quick_reply.payload).startsWith('TTI_'));
// strong: 글 어디에 있어도 그 띠. weak: 뒤에 '띠'가 붙어야 그 띠(오타 포함). alone: 그 말만 보냈을 때도 그 띠.
const WORDS = {
  돼지: { strong: '돼지|돠지|뙈지|돼쥐|퇘지|🐷|🐖|🐽|🐗|ehowlel', weak: '되지|대지|데지|됴지|뒈지|둬지|도지|돼찌|되찌|돼디|돼|되|돼자|되쥐|대쥐', alone: '되지|대지|데지' },   // '쥐·지띠'보다 먼저 본다
  개: { strong: '강아지|멍멍|🐶|🐕|🐩', weak: '(?<![토톡])(?:개|게|걔|깨)', alone: '개' },   // '강아지띠'의 '지띠'가 쥐로 읽히지 않게 쥐보다 먼저
  뱀: { strong: '뱀|뱜|벰|🐍|qoael', weak: '배|베|뱸|밤|뱁|뱅|백|범뱀|비암', alone: '뱁|비암' },
  쥐: { strong: '쥐|(?<![가-힣])지띠|🐭|🐀|🐁|🐹', weak: '쥬|줘|취', alone: '지띠' },
  소: { strong: '🐮|🐂|🐄|🐃|황소', weak: '소|쇼', alone: '소' },
  호랑이: { strong: '호랑|호랭|호량|호렁|호렝|🐯|🐅|ghfkd|qjael', weak: '호|범|호이|범이|타이거|(?<![가-힣])랑이|[호후허흐효홀오](?:랑|랭|렝|량|렁|링|란|라|롱|낭|앙|랗|땅|당|항)(?:이|잉|아|미)', alone: '범' },
  토끼: { strong: '토끼|토깽|토키|토까|🐰|🐇|xhrl', weak: '토|묘|[토톡톳돋톤](?:끼|기|키|꺼|껴|께|깨|개|게|꾸|끄|끠|낑|꺄|꼐|ㄲㅣ)|[도또]기|[도또투터통퇴퉤포]끼', alone: '토기|도끼|토깨|토께|토꺼|토껴|톡끼|퇴끼|또끼' },
  용: { strong: '🐲|🐉', weak: '용|룡|욘|융', alone: '용|룡' },
  말: { strong: '🐴|🐎|🏇', weak: '말|맑', alone: '말' },
  양: { strong: '🐑|🐏|🐐|염소', weak: '양|얌|냥', alone: '양' },
  원숭이: { strong: '원숭|윈숭|원승이|원슝|웡숭|잔나비|🐵|🐒|🙈|🙉|🙊', weak: '원', alone: '' },
  닭: { strong: '닭|닮띠|🐔|🐓|🐥|🐤|🐣', weak: '닥|달|닦|탁|탉', alone: '닥|탉' },
};
const TTI = '(?:띠|띄|뛰|띡|뗘|ㄸㅣ|ㄸ)', LOOSE = '(?:띠|띄|뛰|띡|뗘|ㄸㅣ|ㄸ|티|디|때|떼|뜨|찌|씨|끼)';
const HEAD = '(?:안녕하세요|안녕|저는|저도|전|저|나는|나도|난|나|제가|내가|선녀님)*', TAIL = '(?:입니다|입니당|이에요|에요|예요|이예요|이여요|이요|이여|이용|이다|인데요|인데|임|요|용|여|욤|염|유|다|야|이야)?';
const RULES = Object.entries(WORDS).map(([tti, w]) => ({ tti, anywhere: new RegExp(`${w.strong}|(?:${w.weak})${TTI}`, 'gu'), whole: new RegExp(`^${HEAD}(?:(?:${w.weak})${LOOSE}${w.alone ? `|(?:${w.alone})` : ''})${TAIL}$`, 'u') }));
const clean = s => String(s || '').normalize('NFC').toLowerCase().replace(/[\s.,!?~^·…'"“”‘’()[\]{}\-_/\\:;+*♡♥️❤💕💛🙏ㅋㅎㅠㅜ]/gu, '');

// 글에서 띠 찾기: 여러 띠가 있으면 여러 개.
export function findTti(text) {
  let t = clean(text);
  if (!t || t.length > LONG) return [];
  const found = [];
  for (const r of RULES) if (r.whole.test(t)) return [r.tti];
  for (const r of RULES) { const rest = t.replace(r.anywhere, ' '); if (rest !== t) { found.push(r.tti); t = rest; } }
  return found;
}

// 사장님이 직접 답할 말
export const isInquiry = text => /문의|주문|환불|결제|입금|계좌|구매|구입|취소|오류|에러|고객센터|상담|리포트|얼마|가격|비용|메일|신고|광고|협찬|제휴|협업/.test(clean(text));

const quick = (text, list) => withButtons({ text, quick_replies: list });

export async function answerDirect({ env, store, direct, configs, texts, graphFor = graphClient, now = Date.now, log = console.log, history, ...rest }) {
  const own = { ...accountEnv(env, direct.account), IG_USER_ID: direct.ig_user_id };
  if (direct.sender && !own.IG_DM_SENDER) own.IG_DM_SENDER = direct.sender;
  if (!own.IG_DM_TOKEN) return;
  const base = graphFor(own);
  // 하루에 한 번만: 없거나 하루가 지났으면 적고 true.
  const once = async key => {
    if (await claim(store, key)) return true;
    const old = await store.get(key);
    if (old && now() - Date.parse(old.at) < DAY) return false;
    await store.set(key, { at: new Date(now()).toISOString() }); return true;
  };
  for (const ev of texts || []) {
    const who = ev.sender?.id, text = ev.message?.text, mid = ev.message?.mid;
    if (!who || !mid || !text || ev.message.is_echo || String(who) === direct.ig_user_id || !isTyped(ev)) continue;
    if (clean(text).length > LONG) continue;                                      // 긴 사연은 사장님이 읽는다
    if (payloadForTitle(configs, text) || isInquiry(text)) continue;             // 버튼 글자는 버튼 답하기가 맡는다
    const key = tapKey(mid);
    if (!(await claim(store, key))) continue;                                    // 알림과 읽기가 겹쳐도 한쪽만
    const marks = []; let sent = 0;
    const graph = { ...base, send: async (...a) => { const r = await base.send(...a); sent++; return r; } };
    const mark = async k => { const ok = await once(k); if (ok) marks.push(k); return ok; };
    try {
      const open = async campaign => {                                             // 이 릴스의 글을 바로 보낸다
        const cfg = configs.find(c => c.campaign === campaign);
        await makeIgDm({ ...rest, env: own, store, graph, config: [cfg], log }).onMessaging({ sender: { id: who }, message: { quick_reply: { payload: cfg.follow_gate.payload } } }, direct.ig_user_id);
      };
      const chosen = Object.values(direct.reels).flat().find(r => r.label === text.trim());   // "어떤 영상" 버튼 알림을 놓쳐서 글자로 읽힌 것
      const tti = chosen ? [] : findTti(text);
      const button = t => ({ title: direct.titles[t], payload: `TTI_${Object.keys(direct.titles).indexOf(t)}` });
      if (chosen || tti.length) await store.set(`direct/free/${who}`, { at: new Date(now()).toISOString() });
      if (chosen) await open(chosen.campaign);
      else if (tti.length > 1) {
        if (await mark(`direct/pick/${who}`)) await graph.send(who, quick(direct.pick, tti.map(button)));
      } else if (!tti.length) {
        if (!/풀린다/.test(clean(text)) && await history(who, graph)) continue;    // 이미 우리와 대화하던 손님의 다른 말
        if (await mark(`direct/ask/${who}`)) await graph.send(who, quick(direct.ask, Object.keys(direct.titles).map(button)));
      } else {
        const reels = direct.reels[tti[0]] || [];
        if (!(await mark(`direct/got/${who}/${tti[0]}`))) continue;                // 같은 띠를 연달아 보내도 하루 한 번
        if (!reels.length) {
          const n = direct.no_reel;
          await graph.send(who, { attachment: { type: 'template', payload: { template_type: 'button', text: joinLines(n.text).replace('{띠}', direct.titles[tti[0]]), buttons: [{ type: 'web_url', url: n.url, title: n.button_title }] } } });
        } else if (reels.length > 1) {
          await graph.send(who, quick(direct.which, reels.slice(0, 3).map(r => ({ title: r.label, payload: configs.find(c => c.campaign === r.campaign).follow_gate.payload }))));
        } else {
          await open(reels[0].campaign);
        }
      }
      log('igdm 먼저 온 디엠에 답함', { tti: tti.join(',') || '없음', sent });
    } catch (e) {
      log('igdm 먼저 온 디엠 답 실패', String(e.message || e));
      if (!sent) { for (const k of marks) await store.delete(k); await store.delete(key); await store.set(`fail/${key}`, { n: ((await store.get(`fail/${key}`))?.n || 0) + 1, error: String(e.message || e) }); }
    }
  }
}

// 이 손님에게 우리가 보낸 글이 이미 있는지. 확인이 안 되면 있다고 보고 조용히 둔다.
export function historyReader(env, id, fetchImpl = fetch) {
  const host = (env.IG_DM_GRAPH || 'https://graph.facebook.com/v23.0').replace(/\/$/, '');
  return async who => {
    try {
      const r = await fetchImpl(`${host}/${id}/conversations?platform=instagram&user_id=${who}&fields=messages.limit(10){from}`, { headers: { Authorization: `Bearer ${env.IG_DM_TOKEN}` } });
      const j = await r.json(); if (!r.ok) return true;
      return (j.data || []).some(c => (c.messages?.data || []).some(m => String(m.from?.id) === id));
    } catch { return true; }
  };
}

// 알림을 놓친 글만 2분마다 읽어서 답한다: 가장 새 글이 손님 것이고 1분이 지났고, 이 기능을 켠 뒤(since)에 온 것.
export async function pollDirect({ env, store, direct, configs, read, now = Date.now, ...rest }) {
  const texts = [];
  for (const chat of await read.chats()) {
    const m = (chat.messages?.data || [])[0], at = Date.parse(m?.created_time);
    if (!m?.id || !m.message || !m.from?.id || String(m.from.id) === direct.ig_user_id || m.from.username === direct.username) continue;
    if (now() - at > DAY || now() - at < WAIT || at < Date.parse(direct.since)) continue;
    if (((await store.get(`fail/${tapKey(m.id)}`))?.n || 0) >= 5 || await store.get(tapKey(m.id))) continue;
    texts.push({ sender: { id: m.from.id }, message: { mid: m.id, text: m.message } });
  }
  if (texts.length) await answerDirect({ ...rest, env, store, direct, configs, texts, now });
}
