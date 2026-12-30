# 인스타 댓글 → 디엠 자동 응답 (ManyChat 없이, 무료)

릴스에 손님이 '사주' 댓글을 달면 메타 공식 API 로 디엠을 보낸다 (사장님 2026-12-17, 마을릴스 #1 돈복띠).

## 어떻게 돌아가나

릴스마다 문구 파일이 따로 있다(지금: 마을릴스 #4 `igdm-village04.json`, 팔로우 확인 → 재물사주). 댓글이 달린 게시물에 맞는 파일 하나만 쓴다: `media_ids` 에 그 게시물 아이디가 있거나, 게시물 캡션에 그 파일의 `caption_tag`(#4 는 `#이마을04`)가 들어 있으면 그 문구. 어디에도 안 맞으면 디엠을 보내지 않는다. 새 릴스는 파일을 만들고 `ig-dm.mjs` 의 `CAMPAIGNS` 목록에 더한다(버튼 값·태그는 파일마다 달라야 한다).

1. 손님이 댓글에 '사주' (띄어 써도, `사주팔자` 처럼 붙어 있어도 됨)
2. 바로 **비공개 답장 1개**: '아래 버튼 눌러서 팔로우 확인해 주세요 🙏 …' + 버튼 [팔로우 확인 🙌🏻]
   - 그 댓글에 **공개 답글 1개**도 단다 (3개 중 아무거나). 끄려면 넷리파이 변수 `IG_DM_PUBLIC_REPLY=off`
3. 손님이 버튼을 누르면 메타 프로필 API(`is_user_follow_business`)로 우리 계정 팔로워인지 본다
   - 팔로워 → 본 글(돈 들어오는 5가지 타입) → 0.5초 뒤 마지막 글
   - 아직 아님 → '앗, 아직 팔로우가 안 보여요 🥲 …' + [팔로우 완료했어요 🙌🏻] (누를 때마다 다시 확인)
   - 확인 자체가 실패하면(토큰·권한 문제) 손님을 막지 않고 보내고, 함수 기록에 `igdm 팔로우 확인 실패` 를 남긴다
4. 마지막 글: `SNS_SITE_LINK=on` (토스 정식 결제)일 때만 **[🔮 내 재물사주 보기]** 링크 버튼
   (`https://unmyeong-saju.com/p/wealth/?utm_source=instagram&utm_medium=dm&utm_campaign=village04`)
   - 아니면 링크 없이 '프로필 링크에서 재물사주로…' 로 끝나고, 함수 기록에 그 사실을 남긴다

(마을릴스 #1 띠 버튼 방식 `igdm-village01.json` 도 그대로 쓸 수 있다: 문구 파일에 `follow_gate` 가 없으면 `tti` 띠 글 흐름.)

메타 규칙: 댓글 하나에 비공개 답장은 **한 번**, 댓글 단 지 **7일 안**. 그다음 글은 손님이 버튼을 누르거나 답장한 뒤 **24시간 안**에만 보낼 수 있다.
그래서 첫 디엠에서 띠 버튼을 누르게 만든다.

같은 댓글 알림이 두 번 와도, 같은 사람이 **같은 게시물에** 댓글을 여러 번 달아도 첫 디엠은 한 번만 간다(다른 게시물에 달면 또 간다) (넷리파이 Blobs `unmyeong-igdm` 에 댓글 번호·인스타 손님 번호·버튼 메시지 번호만 적어 둔다. 댓글 글·이름은 저장하지 않는다).

## 파일

| 파일 | 하는 일 |
|---|---|
| `site/netlify/functions/ig-dm.mjs` | 웹훅 주소 `https://unmyeong-saju.com/hooks/instagram` |
| `site/netlify/functions/lib/igdm.mjs` | 서명 확인·키워드·겹침 막기·디엠 보내기 |
| `site/netlify/functions/lib/igdm-village04.json` | **지금 문구** (사장님 파일 `마을릴스-04-DM문구.md` 그대로, 팔로우 확인) |
| `site/netlify/functions/lib/igdm-village01.json` | 마을릴스 #1 문구 (사장님 파일 `마을릴스-01-DM문구.md` 그대로). 한 줄씩 배열, 빈 줄은 `""` |
| `site/tests/igdm.test.mjs` | 시험 (`cd site && npm test`) |

문구를 고친 뒤에는 `cd site && npm test` 로 버튼 수·글 길이(디엠 1000자, 링크 버튼 글 640자, 버튼 이름 20자)를 확인한다.
릴스를 올릴 때 캡션 끝에 그 문구 파일의 `caption_tag` 를 붙이면 된다. 태그 없이 하려면 `media_ids` 에 릴스 아이디를 적는다(함수 기록에 댓글마다 `media` 아이디가 찍힌다).

## 사장님이 할 일 (클로드는 배포·비밀값·앱 심사를 하지 않음)

### 1. 넷리파이 환경 변수 (Site configuration → Environment variables)

| 이름 | 값 |
|---|---|
| `META_APP_SECRET` | 메타 앱 대시보드 → 앱 설정 → 기본 설정 → **앱 시크릿 코드** |
| `IG_VERIFY_TOKEN` | 아무 긴 글자 (직접 정함, 예: 비밀번호 생성기로 32자). 3번에서 똑같이 넣는다 |
| `IG_DM_TOKEN` | 디엠 보내는 토큰. 페이스북 로그인 방식(지금 `meta.py` 와 같음)이면 **금월선녀 페이지 액세스 토큰**(장기 사용자 토큰으로 `GET /me/accounts` 해서 나온 페이지 토큰은 만료가 없다) |
| `SNS_SITE_LINK` | 이미 쓰는 값 그대로. `on` 일 때만 사이트 링크 버튼이 나간다 |
| (고를 때만) `IG_DM_GRAPH` | 인스타 로그인 방식 토큰을 쓰면 `https://graph.instagram.com/v23.0` (기본은 `https://graph.facebook.com/v23.0`) |
| (고를 때만) `IG_DM_PUBLIC_REPLY` | `off` 면 공개 답글을 달지 않는다 |

변수를 넣은 뒤 넷리파이가 다시 배포해야 함수가 새 값을 읽는다.

### 2. 메타 앱 권한

페이스북 로그인 방식 (지금 쓰는 방식, 토큰 만들 때 아래 권한을 체크):
- `instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages`
- `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata`

인스타 로그인 방식으로 새로 만들 경우:
- `instagram_business_basic`, `instagram_business_manage_comments`, `instagram_business_manage_messages`

### 3. 인스타 앱에서 '메시지 접근 허용' 켜기

@unmyeong_saju.kr 계정으로 인스타 앱 → 설정 및 활동 → **메시지 및 스토리 답장** → **메시지 요청**(또는 '연결된 도구') → **메시지 접근 허용** 켜기.
이게 꺼져 있으면 API 디엠이 막힌다. (앱 버전에 따라 메뉴 이름이 조금 다를 수 있다.)

### 4. 웹훅 등록

1. 메타 앱 대시보드 → **웹훅**(또는 Instagram → API 설정 → 웹훅 구성) → 객체 **Instagram**
2. 콜백 URL: `https://unmyeong-saju.com/hooks/instagram`
3. 확인 토큰: 1번의 `IG_VERIFY_TOKEN` 과 똑같이 → **확인 및 저장** (주소가 살아 있고 토큰이 맞아야 초록불)
4. 필드 구독: **comments**, **messages**, **messaging_postbacks**
5. 계정이 앱을 구독하게 한 번 실행 (토큰은 터미널에만, 어디에도 붙여 넣지 않기):
   - 페이스북 로그인 방식:
     `curl -X POST "https://graph.facebook.com/v23.0/1359319530606113/subscribed_apps?subscribed_fields=messages,messaging_postbacks&access_token=페이지토큰"`
   - 인스타 로그인 방식:
     `curl -X POST "https://graph.instagram.com/v23.0/me/subscribed_apps?subscribed_fields=comments,messages,messaging_postbacks&access_token=인스타토큰"`
   - `{"success":true}` 가 나오면 된다.

### 5. 시험 — 심사 없이 기본 권한(Standard Access) + 라이브 모드로 먼저

메타 문서가 서로 다르게 말한다. 인스타 플랫폼 개요·댓글 관리 문서는 '내가 가진(관리하는) 계정에만 쓰는 앱은 기본 권한(Standard Access)으로 된다'고 하고,
웹훅 설정 문서는 `comments` 필드에 고급 권한(Advanced Access)이 필요하다고 한다. 그래서 심사 전에 먼저 이렇게 해 본다.

1. 앱을 **라이브 모드**로 바꾼다 (앱 대시보드 맨 위 '앱 모드' 스위치. 개인정보처리방침 주소가 필요하면 사이트 주소의 개인정보 페이지를 넣는다). 인스타 웹훅은 라이브 모드에서만 온다.
2. 4번 웹훅에서 **comments**, **messages**(+ messaging_postbacks)가 구독돼 있는지 확인한다.
3. 앱 역할(관리자·개발자·테스터)이 **없는 다른 인스타 계정**으로 릴스에 '사주' 댓글을 단다.
4. 디엠·버튼·마지막 글이 오는지 보고, 넷리파이 → Logs → Functions → `ig-dm` 에서 `igdm` 으로 시작하는 기록을 본다.
   - `igdm 첫 디엠 보냄` → 성공. 심사 없이 이대로 쓴다.
   - 기록이 아예 없음 → 웹훅이 안 온 것 → 6번(심사)으로.
   - `서명이 맞지 않아` → `META_APP_SECRET` 이 다름
   - `graph … 400/403` → 토큰·권한·'메시지 접근 허용'(3번) 문제

### 6. 그래도 웹훅이 안 오면: 앱 심사 (며칠~몇 주)

- `instagram_business_manage_comments`, `instagram_business_manage_messages` (페이스북 로그인 방식이면 `instagram_manage_comments`, `instagram_manage_messages`)의 **고급 액세스(Advanced Access)** 를 **앱 심사(App Review)** 로 신청한다. 화면 녹화로 댓글 → 디엠 흐름을 보여 줘야 한다.
- **비즈니스 인증**(Business Verification)을 요구하면 같이 한다.
- 심사·인증은 보통 며칠, 길면 몇 주 걸린다.

웹훅이 오기 전에 달린 댓글은 나중에도 자동으로 처리되지 않는다. 그러니 5번 시험이 성공한 뒤에 릴스를 올리거나, 그 전 댓글은 직접 답장한다.

## 같이 바꿀 것

CLAUDE.md 영상 규칙: 인스타 밑에 글은 '팔로우'이고 "댓글→디엠 자동 응답이 준비되면 댓글로" 바꾼다. 위 5번 시험(안 되면 6번 심사)으로 앱 역할 없는 계정에도 실제로 디엠이 나가는 것을 확인한 뒤에 바꾼다.

## 말랑사주(@unmyeong.saju.kr): 직접 읽어서 답하기

메타 댓글 알림(웹훅)은 앱 심사와 사업자 인증이 있어야 온다. 말랑사주는 알림을 기다리지 않고 `ig-dm-poll.mjs` 가 2분마다 댓글과 디엠을 직접 읽어서 답한다.

- 넷리파이 변수는 `IG_DM_TOKEN_MALANG` 하나다. 메타 앱 → Instagram API → API setup with Unified login → 2. 액세스 토큰 생성에서 unmyeong.saju.kr 의 토큰(만료 없음)을 만들어 넣고, 다시 배포한다. 없으면 아무것도 보내지 않는다. 운명서재 변수는 바꾸지 않는다.
- 문구 파일 `igdm-malang01.json`: `poll` = 직접 읽기, `ig_user_id` = 계정 번호, `site_link` = 이 디엠에는 사이트 링크를 넣는다(SNS_SITE_LINK 와 따로).
- 순서: 아무 댓글(사장님 2026-12-26, 같은 사람은 게시물마다 디엠 한 번) → 첫 디엠 + 공개 답글 → 버튼 → 팔로우 확인 → (안 했으면) 팔로우 안내 / (했으면) 고맙다는 말, 띠별 운세 두 통, 링크.
- 처음에는 첫 디엠을 두 통까지만 보낸다. 버튼 뒤 디엠이 실제로 한 번 가면 저절로 모든 댓글(7일 안)에 열린다. 버튼을 눌러도 답이 없는 디엠이 나가지 않게 하려는 것이다.
- 버튼 뒤 디엠이 오류 10/2534022(허용되는 창 외부)로 막히면 기록(Netlify → Functions → ig-dm-poll)에 남고 다섯 번까지만 다시 해 본다.
- 앱에서 unmyeong.saju.kr 의 Webhook 구독을 켜 두면, 디엠이 올 때 바로 한 번 읽어 더 빨리 답한다.

## 운명서재(@unmyeong_saju.kr)도 직접 읽기 (2026-12-27)

운명서재 계정도 말랑사주와 같은 방식으로 2분마다 직접 읽어서 답한다. 금월선녀 토끼띠 릴스(`igdm-geumwol01.json`, 태그 `#토끼띠풀린다`)와 마을릴스 #4 가 여기에 든다. 토큰은 `IG_DM_TOKEN` 을 그대로 쓴다. 메타 앱에서 unmyeong_saju.kr 의 Webhook 구독을 켜야 버튼 뒤 디엠이 간다.
