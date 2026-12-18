// 인스타 댓글 → 디엠 자동 응답 웹훅 (메타가 댓글·디엠 알림을 여기로 보낸다). 설정 방법: docs/ig-comment-dm.md
// 환경 변수(넷리파이): META_APP_SECRET, IG_VERIFY_TOKEN, IG_DM_TOKEN, SNS_SITE_LINK (+ 고를 수 있는 것 IG_DM_GRAPH, IG_DM_SENDER, IG_DM_PUBLIC_REPLY=off)
import { makeIgDm, graphClient } from './lib/igdm.mjs';
import { blobStore } from './lib/blobs.mjs';
// 릴스마다 문구 파일 하나. 새 릴스는 파일을 만들고 (caption_tag 를 정하고) 아래 목록에 더한다.
// 댓글이 달린 게시물에 맞는 파일만 쓰고, 맞는 게 없으면 디엠을 보내지 않는다(lib/igdm.mjs 의 캠페인 고르기).
import village04 from './lib/igdm-village04.json' with { type: 'json' };

export const CAMPAIGNS = [village04];

export default async req => {
  const env = process.env;
  return makeIgDm({ env, store: blobStore('unmyeong-igdm'), graph: graphClient(env), config: CAMPAIGNS })(req);
};

export const config = { path: '/hooks/instagram' };
