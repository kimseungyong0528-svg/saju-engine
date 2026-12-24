// 결과 화면·첫 화면 그림 묶음(cwv/)이 원본 그림(assets/cw/res, 첫 화면)과 맞는지 본다 (사장님 2026-12-24 "그림이 늦게 떠").
// cwv/ 그림은 1년 저장이라, 원본을 바꾸고 묶음을 다시 만들지 않으면 손님이 옛 그림을 1년 동안 본다.
// 틀리면: python3 site/scripts/cw_images.py 를 돌리고 같이 올린다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const pub = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const sha = b => crypto.createHash('sha1').update(b).digest('hex').slice(0, 8);
const mf = JSON.parse(fs.readFileSync(path.join(pub, 'cwv', 'manifest.json'), 'utf8'));
const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');

test('원본 그림마다 묶음이 있고 원본이 바뀌지 않았다', () => {
  const res = path.join(pub, 'assets', 'cw', 'res');
  const src = fs.readdirSync(res).filter(f => f.endsWith('.webp')).map(f => [f.slice(0, -5), path.join(res, f)]);
  for (const p of ['wealth', 'romance', 'reunion', 'intimate', 'newyear', 'lifetime'])
    for (const k of ['cover-bg', 'cover-title']) src.push([`${p}-${k}`, path.join(pub, 'assets', 'cw', `${p}-${k}.webp`)]);
  for (const [name, f] of src) {
    assert.ok(mf[name], `${name}: 묶음이 없어요 (scripts/cw_images.py 를 돌리세요)`);
    assert.equal(mf[name].s, sha(fs.readFileSync(f)), `${name}: 원본이 바뀌었는데 묶음을 다시 안 만들었어요`);
  }
});

test('묶음 파일과 버전이 맞고, 화면 목록(CW_MF)에 같은 버전이 적혀 있다', () => {
  const m = /var CW_MF=(\{.*?\});var CW_LQV=/.exec(html);
  assert.ok(m, 'index.html 에 CW_MF 가 없어요');
  const inl = JSON.parse(m[1]);
  for (const [name, e] of Object.entries(mf)) {
    e.f.forEach((f, i) => {
      const b = fs.readFileSync(path.join(pub, 'cwv', f));
      assert.equal(sha(b), e.v[i], `${f}: 버전이 내용과 달라요`);
    });
    assert.deepEqual(inl[name][4], e.v, `${name}: 화면 목록 버전이 달라요`);
  }
});
