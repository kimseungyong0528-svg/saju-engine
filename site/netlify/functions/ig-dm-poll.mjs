// 말랑사주(@unmyeong.saju.kr)·운명서재(@unmyeong_saju.kr) 댓글·디엠을 2분마다 직접 읽어서 답한다(메타 댓글 알림은 앱 심사가 있어야 와서). 설정 방법: docs/ig-comment-dm.md
// 환경 변수(넷리파이): IG_DM_TOKEN_MALANG(말랑사주), IG_DM_TOKEN(운명서재). 없는 계정은 아무것도 하지 않는다.
import { pollAccounts } from './lib/igdm-poll.mjs';
import { blobStore } from './lib/blobs.mjs';
import { PAUSED, POLLED, readDirect } from './ig-dm.mjs';

export default async () => {
  const env = process.env, store = blobStore('unmyeong-igdm');
  await Promise.all([PAUSED ? console.log('igdm 읽기 멈춤') : pollAccounts({ env, store, configs: POLLED }), readDirect({ env, store })]);
};

export const config = { schedule: '*/2 * * * *' };
