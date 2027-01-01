// 4시간마다(한국 시각 0·4·8·12·16·20시) 일별 단계 숫자를 집계해 스튜디오에 보여 준다.
import { blobStore } from './lib/blobs.mjs';
import { runFunnel } from './lib/funnel.mjs';

export default async () => {
  const t = await runFunnel(blobStore('unmyeong-studio'), blobStore());
  console.log('funnel', t.at, Object.keys(t.days).length);
};

export const config = { schedule: '0 3,7,11,15,19,23 * * *' };
