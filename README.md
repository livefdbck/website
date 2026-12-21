# JSUK HAN 한재석 작업 아카이브

사이트 주소: https://livefdbck.github.io/website/

첫 화면은 포트폴리오 문서처럼 위에서 아래로 이어지는 한 장이에요. 순서는 `content/pages/home.md` 의 `flow:` 목록에서 바꿉니다 (작품 추가 후 첫 화면에 보이게 하려면 여기에 `- work: 폴더이름` 한 줄을 넣으세요). 그래프 단어를 눌렀을 때 내려갈 곳은 같은 파일의 `graph:` 에서 정해요.

영어 페이지가 기본 주소이고, 한국어 페이지는 주소 뒤에 `/ko/` 가 붙어요 (오른쪽 위 EN / KO). 글의 `text.en` 은 영어 페이지에, `text.ko` 는 한국어 페이지에 나와요. 한쪽 언어만 있으면 두 페이지 모두 그 글을 보여 줘요.

`main` 브랜치에 변경이 올라가면 몇 분 뒤 사이트에 자동으로 반영됩니다.

## 관리자 화면 (글·사진 수정, 작품 추가)

주소: https://livefdbck.github.io/website/admin/

- 작품, 시리즈 설명글, 작업 설명글, 약력, 첫 화면 순서, 이름·링크를 고칠 수 있어요. 사진은 끌어다 놓으면 올라가고, 자동으로 줄여서 WebP로 저장돼요.
- 저장하면 GitHub에 바로 반영되고 1~2분 뒤 사이트가 바뀌어요.
- **사이트에서 바로 고치기 (편집 모드):** 사이트 주소 끝에 `?edit` 를 붙여 열면 로그인 상자가 나와요 (예: https://livefdbck.github.io/website/?edit). 로그인하면 아래쪽에 막대가 생기고, **편집 모드**를 켜면 글자를 눌러 바로 고칠 수 있어요. 사진 아래 **사진 바꾸기**, 작품 끝의 **＋ 사진 추가**로 사진도 바꿔요. 다 고치면 **저장**. 영어 페이지에서 고치면 영어 글이, KO 페이지에서 고치면 한글 글이 바뀌어요. 연도·발표 이력 같은 나머지 항목은 각 부분의 **자세히** 버튼으로 관리자 화면에서 고쳐요. 방문자에게는 아무것도 보이지 않아요.
- 작품의 **숨기기**를 켜면 사이트에서 빠져요 (파일은 남아 있음).

### 처음 한 번: 로그인 열쇠(토큰) 만들기

관리자 화면은 GitHub 계정으로 지켜져요. 비밀번호 대신 이 저장소만 고칠 수 있는 열쇠(토큰)를 한 번 만들어 넣습니다.

1. GitHub에 로그인 → 오른쪽 위 프로필 → **Settings** → 왼쪽 맨 아래 **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**
2. Token name: `website admin`, Expiration: 원하는 기간 (예: 1년)
3. Repository access: **Only select repositories** → `livefdbck/website`
4. Permissions → Repository permissions → **Contents: Read and write**
5. **Generate token** 을 누르고 나온 글자(`github_pat_…`)를 복사
6. 관리자 화면에서 **Sign In Using Access Token** 을 누르고 붙여 넣기

토큰은 그 브라우저에만 저장돼요. 다른 컴퓨터에서는 같은 토큰을 다시 넣거나 새로 만들면 돼요. 토큰은 비밀번호처럼 남에게 보여 주지 마세요. 잃어버리면 GitHub에서 지우고 새로 만들면 됩니다.

## 폴더 구조

```
content/                  ← 내용은 모두 여기 (글, 사진)
  pages/
    home.md               ← 첫 화면: 피드백 소개 글, 세 주제어(균형·변형·영원)
    about.md              ← 소개: 작업 설명글, 링크
  series/                 ← 시리즈·묶음 설명글 (여러 작품을 묶는 글)
    true-balancer.md
    feedback-systems.md   ← 상위 묶음
    audio-feedback.md     ← parent: feedback-systems (하위 묶음)
    ...
  works/                  ← 작품 하나 = 폴더 하나
    2022-the-true-balancer/
      index.md            ← 작품 정보
      install-01.jpg      ← 웹용 사진
src/                      ← 디자인과 화면 구성 (내용과 분리)
  styles/global.css       ← 색, 글꼴, 간격
```

## 작품 추가하는 법

1. `content/works/` 안에 새 폴더를 만듭니다. 이름은 `연도-영문-제목` (예: `2022-howling-hive`). 이 이름이 주소가 됩니다: `.../works/2022-howling-hive/`
2. 기존 작품 폴더의 `index.md`를 복사해 새 폴더에 넣고 내용을 고칩니다.
3. 사진은 같은 폴더에 넣고, `index.md`에서 `./파일이름.jpg`로 적습니다.
   - 사진은 긴 변 1600~2000px, 1MB 이하로 줄여서 넣어 주세요. 원본은 구글 드라이브에 보관합니다. (사이트가 알아서 더 작은 크기로 다시 만들어 줘요.)
4. 영상은 유튜브에 올리고 주소만 적습니다.
5. 저장(커밋)하면 몇 분 뒤 사이트에 나옵니다.

GitHub 웹사이트에서 바로 할 수도 있어요: 저장소 → `content/works` → **Add file → Upload files** 로 사진을 올리고, **Add file → Create new file** 에서 `새폴더이름/index.md` 라고 적으면 폴더가 함께 만들어집니다.

### 작품 파일 예시

```yaml
---
title:
  ko: 하울링 하이브
  en: Howling Hive
year: 2022
series: audio-feedback          # content/series/ 안의 파일 이름 (없으면 지우기)
theme: balance                  # 주된 주제어 하나: balance / transformation / eternity (없으면 지우기)
related_themes: [eternity]      # 함께 얽힌 주제어 (여러 개 가능)
forms: [installation, sound]    # sound, sculpture, installation, performance, video
materials:
  ko: 6개의 스피커, 일렉트릭 기타, 컴퓨터, 나무 프레임 등
  en: 6 loudspeakers, electric guitar, computer, wooden frames, etc.
dimensions: { ko: 가변크기, en: dimensions variable }
presentations:                  # 발표 이력 (설치, 퍼포먼스 따로)
  - id: r5                      # 아래 사진·영상과 잇는 짧은 이름
    year: 2022
    kind: installation          # installation / performance
    title: { ko: 전시명, en: Exhibition title }   # 선택
    venue: { ko: 화성 ICT 생활문화센터 R5, en: Hwaseong ICT Culture Center R5 }
    city: { ko: 화성, en: Hwaseong }
    performers:                 # 퍼포먼스일 때만
      - name: { ko: 한재석, en: JSUK HAN }
        role: { ko: 사운드, en: sound }
images:
  - file: ./install-01.jpg
    presentation: r5
    credit: 사진가 이름          # 선택
videos:
  - youtube: https://youtu.be/영상주소
    presentation: r5
cover: ./install-01.jpg         # 목록에 보일 대표 사진
order: 1                        # 연작 안 순서 (선택)
recent: true                    # 첫 화면 '최근 프로젝트'에 보이기 (선택)
text:                           # 작품 설명 (선택, 마크다운)
  ko: |
    작품에만 해당하는 설명
  en: |
    English description
---
```

사진 캡션(〈제목〉, 재료, 크기, 연도 (설치 전경: 장소, 도시))은 위 정보로 자동으로 만들어집니다. 다르게 쓰고 싶은 사진만 `caption: { ko: ..., en: ... }`을 붙이세요.

## 시리즈·묶음 추가하는 법

`content/series/` 에 `영문-이름.md` 파일을 만듭니다.

```yaml
---
title: { ko: "트루발란서", en: "The True Balancer" }
theme: balance            # 주제어 아래에 보이게 하려면 (선택)
parent: feedback-systems  # 다른 묶음의 하위 묶음이면 (선택)
order: 10                 # 첫 화면에서의 순서 (작을수록 위)
text:
  ko: |
    국문 설명글
  en: |
    English description
---
```

- `theme`도 `parent`도 없는 묶음은 첫 화면에서 피드백 시스템처럼 독립된 칸으로 나옵니다.
- 작품 파일의 `series:`에 이 파일 이름(확장자 빼고)을 적으면 작품이 이 묶음에 들어갑니다.

## 실수했을 때

필수 항목(`title`, `year`, `materials`)이 빠졌거나 형식이 틀리면 사이트가 새로 만들어지지 않고, 이전 상태 그대로 남아 있습니다. 저장소의 **Actions** 탭에서 빨간 X가 보이면 오류 내용을 확인하세요.

## 도메인을 산 뒤에

1. `astro.config.mjs`에서 `site`를 새 주소로, `base`를 `'/'`로 바꿉니다.
2. 저장소 **Settings → Pages → Custom domain**에 도메인을 적습니다.
3. 도메인 회사 설정에서 GitHub Pages를 가리키게 합니다 (GitHub 안내 문서: "Managing a custom domain for your GitHub Pages site").

## 내 컴퓨터에서 미리 보기 (선택)

Node.js 22 이상을 설치한 뒤:

```
npm install
npm run dev
```

브라우저에서 http://localhost:4321/website/ 를 엽니다.
