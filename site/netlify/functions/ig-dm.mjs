// 인스타 댓글 → 디엠 자동 응답 웹훅 (메타가 댓글·디엠 알림을 여기로 보낸다). 설정 방법: docs/ig-comment-dm.md
// 환경 변수(넷리파이): META_APP_SECRET, IG_VERIFY_TOKEN, IG_DM_TOKEN, SNS_SITE_LINK (+ 고를 수 있는 것 IG_DM_GRAPH, IG_DM_SENDER, IG_DM_PUBLIC_REPLY=off)
// 말랑사주(@malang.saju)와 운명서재(@unmyeong_saju.kr)는 ig-dm-poll.mjs 가 직접 읽어서 답한다. 여기로 온 알림은 운명서재 버튼에 바로 답하고, 한 번 읽으라고 깨우는 데 쓴다.
import { makeIgDmAccounts } from './lib/igdm.mjs';
import { answerTaps, pollAccounts } from './lib/igdm-poll.mjs';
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

export const CAMPAIGNS = [village04];
export const POLLED = [malang01, geumwol01, geumwol02, geumwol03, geumwol04, geumwol05, village04];

// true 로 바꾸면 댓글 읽기를 잠깐 멈춘다(읽는 방식을 바꿀 때). 버튼 답하기(answerTaps)는 계속한다. 멈춘 사이 댓글은 다시 켜면 읽어서 답한다.
export const PAUSED = false;

export default async req => {
  const env = process.env, store = blobStore('unmyeong-igdm');
  const wake = Object.fromEntries(POLLED.map(({ ig_user_id: id }) => [id, async taps => {
    const configs = POLLED.filter(c => c.ig_user_id === id);
    await answerTaps({ env, store, configs, taps });                                // 누른 버튼은 바로
    if (!PAUSED) await pollAccounts({ env, store, configs });
  }]));
  return makeIgDmAccounts({ env, store, configs: CAMPAIGNS, wake })(req);
};

export const config = { path: '/hooks/instagram' };
