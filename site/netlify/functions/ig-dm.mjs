// 인스타 댓글 → 디엠 자동 응답 웹훅 (메타가 댓글·디엠 알림을 여기로 보낸다). 설정 방법: docs/ig-comment-dm.md
// 환경 변수(넷리파이): META_APP_SECRET, IG_VERIFY_TOKEN, IG_DM_TOKEN, SNS_SITE_LINK (+ 고를 수 있는 것 IG_DM_GRAPH, IG_DM_SENDER, IG_DM_PUBLIC_REPLY=off)
import { makeIgDm, graphClient } from './lib/igdm.mjs';
import { blobStore } from './lib/blobs.mjs';
import texts from './lib/igdm-village01.json' with { type: 'json' };

export default async req => {
  const env = process.env;
  return makeIgDm({ env, store: blobStore('unmyeong-igdm'), graph: graphClient(env), config: texts })(req);
};

export const config = { path: '/hooks/instagram' };
