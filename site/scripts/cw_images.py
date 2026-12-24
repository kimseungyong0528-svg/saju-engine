"""결과 화면·첫 화면 그림을 빨리 뜨게 만드는 그림 묶음 만들기 (사장님 2026-12-24).

하는 일
- public/assets/cw/res/*.webp (원본, 사장님이 보낸 그림) 와 첫 화면 그림(<상품>-cover-bg/-title.webp)을 읽어
  public/cwv/ 에 사이트가 실제로 쓰는 그림을 만든다.
- 07·08처럼 여러 칸이 한 장으로 붙은 긴 그림은 빈 줄(가장 단조로운 줄)에서 칸별로 나눈다.
  나눈 조각은 아래로 OV 줄씩 겹쳐서 화면에 이음줄이 보이지 않는다.
- 조각 하나는 120KB 이하, 첫 화면 바탕은 200KB 이하를 목표로 화질을 낮춰 가며 맞춘다.
  단, 화질을 MIN_Q 아래로는 내리지 않는다(얼굴·글씨가 먼저). 못 맞춘 그림은 끝에 적는다.
- 그림마다 내용으로 만든 버전(?v=)을 붙인다. 바뀐 그림만 주소가 바뀌어 다시 받는다.
  그래서 cwv/ 폴더는 1년 저장(netlify.toml)이 안전하다.
- 아주 작은 흐린 그림(lqip)을 상품별 json 으로 만든다. 그림이 오기 전에 깔린다.
- index.html 의 /*CW_MF*/ … /*CW_MF_END*/ 사이에 목록을 써 넣는다.

그림을 바꾸면(res/ 에 덮어쓰면) 반드시 다시 돌린다:  python3 site/scripts/cw_images.py
(tests/cw-images.test.mjs 가 원본과 목록이 맞는지 보고, 틀리면 npm test 가 멈춘다.)
"""
import base64
import hashlib
import io
import json
import os
import re
import sys

from PIL import Image
import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public')
SRC = os.path.join(ROOT, 'assets', 'cw', 'res')
CW = os.path.join(ROOT, 'assets', 'cw')
OUT = os.path.join(ROOT, 'cwv')
OV = 4                 # 조각끼리 겹치는 줄 수(원본 px)
PIECE_KB = 120
COVER_KB = 200
MIN_Q = 72
TALL = 1.9             # 높이/폭이 이보다 크면 나눈다
TARGET_H = 1.15        # 조각 하나의 목표 높이(폭의 배수)
PRODUCTS = {'w': 'wealth', 'r': 'romance', 'rn': 'reunion', 'im': 'intimate', 'ny': 'newyear', 'lt': 'lifetime'}
COVERS = ['wealth', 'romance', 'reunion', 'intimate', 'newyear', 'lifetime']


def sha(b):
    return hashlib.sha1(b).hexdigest()[:8]


def product_of(name):
    m = re.match(r'^(rn|im|ny|lt|r|w)(\d|-sd|-)', name)
    if m:
        return PRODUCTS[m.group(1)]
    if re.match(r'^sd\d$', name) or name == 'rep-cover-wealth':
        return 'wealth'
    return None


def cuts_for(img):
    """긴 그림을 나눌 줄(원본 px). 칸 사이 빈 줄 근처에서 가장 단조로운 줄을 고른다."""
    w, h = img.size
    if h / w <= TALL:
        return []
    g = np.asarray(img.convert('L'), dtype=np.int16)
    sd = g.std(1)
    flat = sd + np.abs(np.diff(g.mean(1), prepend=g[0].mean()))
    n = max(2, round(h / (w * TARGET_H)))
    cuts = []
    # 첫 칸은 맨 위 칸만 따로: 첫 빈 띠를 찾는다(07·08 첫 칸)
    first = None
    run = 0
    for y in range(int(w * 0.6), int(h * 0.6)):
        run = run + 1 if sd[y] < 3 else 0
        if run >= 12:
            first = y - 6
            break
    if first:
        cuts.append(first)
    start = cuts[-1] if cuts else 0
    rest = h - start
    k = max(1, round(rest / (w * TARGET_H)))
    for i in range(1, k):
        ideal = start + rest * i // k
        lo, hi = max(start + 200, ideal - 260), min(h - 200, ideal + 260)
        y = lo + int(np.argmin(flat[lo:hi]))
        cuts.append(y)
    return sorted(set(cuts))


def encode(img, limit_kb, q0=84, lossless_alpha=False):
    q = q0
    while True:
        b = io.BytesIO()
        img.save(b, 'WEBP', quality=q, method=6)
        data = b.getvalue()
        if len(data) <= limit_kb * 1024 or q <= MIN_Q:
            return data, q
        q -= 3


def lqip(img):
    w, h = img.size
    t = img.convert('RGB').resize((16, max(1, round(16 * h / w))), Image.BILINEAR)
    b = io.BytesIO()
    t.save(b, 'WEBP', quality=30, method=6)
    return 'data:image/webp;base64,' + base64.b64encode(b.getvalue()).decode()


def avg(img):
    a = np.asarray(img.convert('RGB').resize((8, 8)), dtype=np.float32).reshape(-1, 3).mean(0)
    return '#%02x%02x%02x' % tuple(int(x) for x in a)


def main():
    os.makedirs(OUT, exist_ok=True)
    old = {}
    mf_path = os.path.join(OUT, 'manifest.json')
    if os.path.exists(mf_path):
        old = json.load(open(mf_path))
    mf = {}
    lq = {}
    over = []
    keep = set(['manifest.json'])
    names = sorted(f[:-5] for f in os.listdir(SRC) if f.endswith('.webp'))
    jobs = [(n, os.path.join(SRC, n + '.webp'), 'res') for n in names]
    for p in COVERS:
        for part in ('cover-bg', 'cover-title'):
            jobs.append((f'{p}-{part}', os.path.join(CW, f'{p}-{part}.webp'), 'cover'))
    for name, path, kind in jobs:
        raw = open(path, 'rb').read()
        s = sha(raw)
        prev = old.get(name)
        if prev and prev.get('s') == s and all(os.path.exists(os.path.join(OUT, f)) for f in prev['f']):
            mf[name] = prev
            keep.update(prev['f'])
            if prev.get('lq'):
                lq.setdefault(prev.get('pid') or 'cover', {})[name] = prev.pop('lq') if False else prev['lq']
            continue
        img = Image.open(path)
        alpha = img.mode in ('RGBA', 'LA') or 'transparency' in img.info
        img = img.convert('RGBA' if alpha else 'RGB')
        w, h = img.size
        ilju = name.startswith('ilju-')
        cuts = [] if (kind == 'cover' or ilju) else cuts_for(img)
        bounds = [0] + cuts + [h]
        files, vers, lqs = [], [], []
        for i in range(len(bounds) - 1):
            y0, y1 = bounds[i], bounds[i + 1]
            y1o = min(h, y1 + OV) if i < len(bounds) - 2 else y1
            piece = img.crop((0, y0, w, y1o))
            if ilju:
                data, q = raw, None          # 작은 일주 카드는 그대로
            else:
                limit = COVER_KB if name.endswith('cover-bg') else PIECE_KB
                data, q = encode(piece, limit, q0=88 if alpha else 84)
                if len(data) > limit * 1024:
                    over.append((name + (f'-{i+1}' if len(bounds) > 2 else ''), len(data) // 1024, q))
            fn = name + (f'-{i+1}' if len(bounds) > 2 else '') + '.webp'
            open(os.path.join(OUT, fn), 'wb').write(data)
            files.append(fn)
            vers.append(sha(data))
            if not alpha and not ilju:
                lqs.append(lqip(piece))
        pid = product_of(name) if kind == 'res' else 'cover'
        ent = {'s': s, 'W': w, 'H': h, 'p': bounds, 'f': files, 'v': vers, 'c': avg(img), 'pid': pid}
        if lqs:
            ent['lq'] = lqs
            lq.setdefault(pid, {})[name] = lqs
        mf[name] = ent
        keep.update(files)
        print(name, 'pieces', len(files), [os.path.getsize(os.path.join(OUT, f)) // 1024 for f in files], 'KB')
    for f in os.listdir(OUT):
        if f not in keep and not f.startswith('lqip-'):
            os.remove(os.path.join(OUT, f))
    json.dump(mf, open(mf_path, 'w'), ensure_ascii=False, separators=(',', ':'))
    # 상품별 흐린 그림 묶음
    for pid, d in lq.items():
        if pid in (None, 'cover'):
            continue
        open(os.path.join(OUT, f'lqip-{pid}.json'), 'w').write(json.dumps(d, separators=(',', ':')))
    # index.html 에 목록 써 넣기: {이름:[폭,높이,색,[자른 줄...],[버전...]]} + 첫 화면 흐린 그림
    small = {n: [e['W'], e['H'], e['c'], e['p'][1:-1], e['v']] for n, e in mf.items()}
    cover_lq = {n[:-9]: e['lq'][0] for n, e in mf.items() if n.endswith('-cover-bg') and e.get('lq')}
    lqv = {pid: sha(open(os.path.join(OUT, f'lqip-{pid}.json'), 'rb').read()) for pid in lq if pid not in (None, 'cover')}
    js = ('var CW_MF=' + json.dumps(small, ensure_ascii=False, separators=(',', ':')) +
          ';var CW_LQV=' + json.dumps(lqv, separators=(',', ':')) +
          ';var CW_COVER_LQ=' + json.dumps(cover_lq, separators=(',', ':')) + ';')
    ip = os.path.join(ROOT, 'index.html')
    html = open(ip, encoding='utf-8').read()
    new = re.sub(r'/\*CW_MF\*/.*?/\*CW_MF_END\*/', lambda m: '/*CW_MF*/' + js + '/*CW_MF_END*/', html, count=1, flags=re.S)
    head = {p: ['cwv/' + mf[f'{p}-{k}']['f'][0] + '?v=' + mf[f'{p}-{k}']['v'][0] for k in ('cover-bg', 'cover-title')] for p in COVERS}
    new = re.sub(r'/\*CW_HEAD\*/.*?/\*CW_HEAD_END\*/', lambda m: '/*CW_HEAD*/' + json.dumps(head, separators=(',', ':')) + '/*CW_HEAD_END*/', new, count=1, flags=re.S)
    if new == html and '/*CW_MF*/' not in html:
        sys.exit('index.html 에 /*CW_MF*/ 표시가 없어요')
    open(ip, 'w', encoding='utf-8').write(new)
    if over:
        print('\n용량 목표를 못 맞춘 그림(화질을 더 내리지 않음):')
        for n, kb, q in over:
            print(f'  {n}: {kb}KB (화질 {q})')


if __name__ == '__main__':
    main()
