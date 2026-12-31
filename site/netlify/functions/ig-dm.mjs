// 인스타 댓글 → 디엠 자동 응답 웹훅 (메타가 댓글·디엠 알림을 여기로 보낸다). 설정 방법: docs/ig-comment-dm.md
// 환경 변수(넷리파이): META_APP_SECRET, IG_VERIFY_TOKEN, IG_DM_TOKEN, SNS_SITE_LINK (+ 고를 수 있는 것 IG_DM_GRAPH, IG_DM_SENDER, IG_DM_PUBLIC_REPLY=off)
// 말랑사주(@unmyeong.saju.kr)와 운명서재(@unmyeong_saju.kr)는 ig-dm-poll.mjs 가 직접 읽어서 답한다. 여기로 온 알림은 운명서재 버튼에 바로 답하고, 한 번 읽으라고 깨우는 데 쓴다.
import { accountEnv, makeIgDmAccounts } from './lib/igdm.mjs';
import { answerTaps, pollAccounts, reader } from './lib/igdm-poll.mjs';
import { answerDirect, historyReader, pollDirect } from './lib/igdm-direct.mjs';
import { blobStore } from './lib/blobs.mjs';
// 릴스마다 문구 파일 하나. 새 릴스는 파일을 만들고 (caption_tag 를 정하고) 아래 목록에 더한다.
// 댓글이 달린 게시물에 맞는 파일만 쓰고, 맞는 게 없으면 디엠을 보내지 않는다(lib/igdm.mjs 의 캠페인 고르기).
import village04 from './lib/igdm-village04.json' with { type: 'json' };
import malang01 from './lib/igdm-malang01.json' with { type: 'json' };   // 말랑사주 계정
import geumwol01 from './lib/igdm-geumwol01.json' with { type: 'json' }; // 금월선녀 릴스(운명서재 계정)
import geumwol02 from './lib/igdm-geumwol02.json' with { type: 'json' }; // 금월선녀 쥐띠·소띠 릴스(운명서재 계정)
import geumwol03 from './lib/igdm-geumwol03.json' with { type: 'json' }; // 금월선녀 용띠·개띠 릴스: 버튼 뒤 딱 한 통. 전에 답글만 받은 댓글에도 디엠을 보낸다(comment_key)
import geumwol04 from './lib/igdm-geumwol04.json' with { type: 'json' }; // 금월선녀 호랑이띠·말띠 릴스: 버튼 뒤 딱 한 통(막는 방법+사이트 버튼)
import geumwol05 from './lib/igdm-geumwol05.json' with { type: 'json' }; // 금월선녀 원숭이띠·닭띠 릴스: 버튼 뒤 딱 한 통(막는 방법+사이트 버튼)
import geumwol06 from './lib/igdm-geumwol06.json' with { type: 'json' }; // 금월선녀 뱀띠·돼지띠 릴스: 댓글엔 답글만("DM으로 네 띠를 보내라"), 디엠은 손님이 먼저
import geumwol06snake from './lib/igdm-geumwol06-snake.json' with { type: 'json' };   // 손님이 '뱀띠'를 보냈을 때
import geumwol06pig from './lib/igdm-geumwol06-pig.json' with { type: 'json' };       // 손님이 '돼지띠'를 보냈을 때
import geumwol07 from './lib/igdm-geumwol07.json' with { type: 'json' }; // 금월선녀 2027 재물운(호랑이띠·토끼띠) 릴스(새 계정, 전 말랑사주): 댓글엔 답글만, 디엠은 손님이 먼저
import geumwol07tiger from './lib/igdm-geumwol07-tiger.json' with { type: 'json' };   // 손님이 '호랑이띠'를 보냈을 때
import geumwol07rabbit from './lib/igdm-geumwol07-rabbit.json' with { type: 'json' }; // 손님이 '토끼띠'를 보냈을 때
import geumwol08 from './lib/igdm-geumwol08.json' with { type: 'json' }; // 금월선녀 2027 재물운 프로필 링크 편(운명서재 계정): 댓글엔 "프로필 링크로 와라" 답글만
import geumwol09 from './lib/igdm-geumwol09.json' with { type: 'json' }; // 금월선녀 2027 돈복 용띠·개띠 편(운명서재 계정): 댓글엔 "프로필 링크로 와라" 답글만
import geumwol10 from './lib/igdm-geumwol10.json' with { type: 'json' }; // 금월선녀 3일 날짜 편 전체(운명서재 계정, 띠가 바뀌어도 같은 태그): 댓글엔 "프로필 링크로 와라" 답글만
import direct01 from './lib/igdm-direct.json' with { type: 'json' };     // 손님이 먼저 보낸 디엠: 띠별 릴스 목록·되묻는 말

export const CAMPAIGNS = [village04];
export const POLLED = [malang01, geumwol01, geumwol02, geumwol03, geumwol04, geumwol05, geumwol06, geumwol06snake, geumwol06pig, geumwol07, geumwol07tiger, geumwol07rabbit, geumwol08, geumwol09, geumwol10, village04];
export const DIRECT = direct01;
// 금월선녀 새 계정(전 말랑사주, 사장님 2026-12-30): 운명서재와 같은 글로 답한다. 토큰은 IG_DM_TOKEN_MALANG.
export const DIRECT_MALANG = { ...direct01, campaign: 'direct02', account: 'malang', username: malang01.username, ig_user_id: malang01.ig_user_id, sender: malang01.ig_user_id, since: '2026-12-30T07:50:22Z' };
export const DIRECTS = [DIRECT, DIRECT_MALANG];

// true 로 바꾸면 댓글 읽기를 잠깐 멈춘다(읽는 방식을 바꿀 때). 버튼 답하기(answerTaps)는 계속한다. 멈춘 사이 댓글은 다시 켜면 읽어서 답한다.
export const PAUSED = false;

// 알림을 놓친, 손님이 먼저 보낸 디엠(2분마다)
export async function readDirect({ env, store }) {
  await Promise.all(DIRECTS.map(async direct => {
    const own = { ...accountEnv(env, direct.account), IG_USER_ID: direct.ig_user_id };
    if (!own.IG_DM_TOKEN) return;
    try { await pollDirect({ env, store, direct, configs: POLLED, history: historyReader(own, direct.ig_user_id), read: reader(own) }); }
    catch (e) { console.log(`igdm 먼저 온 디엠 읽기 실패 (${direct.username})`, String(e.message || e)); }
  }));
}

export default async req => {
  const env = process.env, store = blobStore('unmyeong-igdm');
  const wake = Object.fromEntries(POLLED.map(({ ig_user_id: id }) => [id, async (taps, texts) => {
    const configs = POLLED.filter(c => c.ig_user_id === id);
    await answerTaps({ env, store, configs, taps });                                // 누른 버튼은 바로
    const direct = DIRECTS.find(d => d.ig_user_id === id);
    if (direct) await answerDirect({ env, store, direct, configs: POLLED, history: historyReader(accountEnv(env, direct.account), id), texts });               // 손님이 띠를 보냈으면 바로
    if (!PAUSED) await pollAccounts({ env, store, configs });
  }]));
  return makeIgDmAccounts({ env, store, configs: CAMPAIGNS, wake })(req);
};

export const config = { path: '/hooks/instagram' };
