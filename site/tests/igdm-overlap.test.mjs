// 릴스끼리 디엠이 섞이지 않게(사장님 2026-12-28 "절대"): 문구 파일(igdm-*.json)끼리 버튼 글자·버튼 표시·캡션 태그·게시물 아이디가 겹치면 배포를 막는다.
// 바로 답하기가 실패하면 다시 읽기(payloadForTitle)가 버튼 글자만 보고 답해서, 글자가 같으면 다른 릴스 내용이 나간다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { captionHas } from '../netlify/functions/lib/igdm.mjs';

const dir = new URL('../netlify/functions/lib/', import.meta.url);
const files = readdirSync(dir).filter(f => /^igdm-.+\.json$/.test(f)).map(f => ({ f, c: JSON.parse(readFileSync(new URL(f, dir), 'utf8')) }));
const buttons = c => [...(c.first_dm?.quick_replies || []), ...(c.follow_gate?.not_following?.quick_replies || [])];
const same = s => String(s).normalize('NFC').replace(/\s+/g, '');

export function overlaps(list) {
  const bad = [];
  list.forEach((a, i) => list.slice(i + 1).forEach(b => {
    const hit = (what, x, y) => { for (const v of new Set(x)) if (y.includes(v)) bad.push(`${a.f} ↔ ${b.f}: ${what} "${v}" 가 같음`); };
    hit('버튼 글자', buttons(a.c).map(q => same(q.title)), buttons(b.c).map(q => same(q.title)));
    hit('버튼 표시', buttons(a.c).map(q => q.payload), buttons(b.c).map(q => q.payload));
    hit('게시물 아이디', (a.c.media_ids || []).map(String), (b.c.media_ids || []).map(String));
    hit('캠페인 이름', [a.c.campaign], [b.c.campaign]);
    if (captionHas(a.c.caption_tag, b.c.caption_tag) || captionHas(b.c.caption_tag, a.c.caption_tag)) bad.push(`${a.f} ↔ ${b.f}: 캡션 태그가 겹침 (${a.c.caption_tag}, ${b.c.caption_tag})`);
  }));
  return bad;
}

test('릴스 문구 파일끼리 버튼 글자·표시·태그가 겹치지 않는다', () => {
  assert.ok(files.length >= 4);
  assert.deepEqual(overlaps(files), []);
});

test('겹친 문구 파일은 잡아낸다', () => {
  const one = files.find(x => x.c.campaign === 'geumwol01'), copy = change => { const c = structuredClone(one.c); Object.assign(c, { campaign: 'new', caption_tag: '#새릴스' }); buttons(c).forEach((q, i) => { q.title = `새 버튼 ${i}`; q.payload = 'NEW'; }); change(c); return overlaps([one, { f: 'new', c }]).length; };
  assert.equal(copy(() => {}), 0);
  assert.equal(copy(c => { buttons(c)[0].title = buttons(one.c)[0].title; }), 1);
  assert.equal(copy(c => { buttons(c)[1].title = buttons(one.c)[1].title; }), 1);
  assert.equal(copy(c => { c.caption_tag = one.c.caption_tag + '2'; }), 1);
  assert.ok(copy(c => { buttons(c)[0].payload = buttons(one.c)[0].payload; }) >= 1);
});
