# 개발·운영 참고

Hamlog의 개발 환경, 편집기 동작, 설정과 배포·백업 절차를 설명합니다.
프로젝트 소개와 간단한 사용 흐름은 [README](../README.md)를 참고하세요.

## Architecture
- **Frontend**: `src/` (React + Vite)
- **Backend**: `server/` (Express API + 정적 파일 서빙)
- **Storage**: `server/data/` (JSON, 조회수·익명 방문 통계 분리 저장), `server/uploads/` (이미지 업로드)
- **Prod Serving**: 백엔드가 `dist/` 정적 자산을 서빙하고 SPA fallback을 제공합니다. (`server/app.js`)

## Tech Stack
- **Frontend**: React, Vite, TypeScript
- **Styling**: TailwindCSS
- **State**: Zustand
- **Editor**: Tiptap (Headless WYSIWYG)
- **Backend**: Node.js(Express), JWT(Auth cookie)
- **Infra**: Docker, GitHub Actions(빌드·검증), 운영 서버 systemd 배포 에이전트

## Key Features
- **Admin 글쓰기/관리**: Tiptap 기반 편집, 이미지 업로드/붙여넣기, 미리보기
- **자동 목차(TOC)**: 글 본문의 `h1/h2/h3` 기반 TOC 생성 + 스크롤 스파이
- **검색/필터링**: 카테고리/태그/검색 기반 탐색
- **방문 통계**: 실시간 접속자, 오늘·누적 순 방문자/페이지뷰, 최근 7일·30일·90일 집계
- **SEO**: 메타/OG, 라우트 기반 메타 주입, 사이트맵/RSS
- **보안**: JWT 인증(쿠키), CORS 제어, Rate Limit, 링크 프리뷰 SSRF 방어

## Local Development
### Prerequisites
- Node.js 24, npm 11

### 1) Install
```bash
npm ci
```

### 2) Run (Dev)
터미널 2개를 사용합니다.

```bash
# API server (http://localhost:4000)
npm run server
```

```bash
# Vite dev server (http://localhost:5173)
npm run dev
```

Vite는 기본적으로 `/api`, `/uploads`를 `http://localhost:4000`으로 프록시합니다. (`vite.config.ts`)
API와 Vite는 개발 환경에서 기본적으로 `127.0.0.1`에만 바인딩됩니다.

Tailscale 또는 LAN에 개발 서버를 의도적으로 공개하려면 임시 기본 계정을 사용하지 말고,
두 프로세스에 동일한 명시적 허용 플래그와 별도 비밀값을 전달해야 합니다.

```bash
# 예시는 실제 Tailscale IP와 충분히 긴 임의 값으로 바꿉니다.
HOST=100.64.0.10 HAMLOG_ALLOW_EXTERNAL_DEV=true \
  JWT_SECRET='<random-secret>' ADMIN_PASSWORD='<strong-password>' npm run server

VITE_DEV_HOST=100.64.0.10 HAMLOG_ALLOW_EXTERNAL_DEV=true \
  VITE_DEV_API_TARGET=http://100.64.0.10:4000 \
  JWT_SECRET='<random-secret>' ADMIN_PASSWORD='<strong-password>' npm run dev
```

`npm run dev -- --host 0.0.0.0`처럼 CLI로 호스트를 덮어써도 위 안전 검사를 우회할 수 없습니다.

### 3) Build
```bash
npm run build
```

### 4) Test
```bash
npm run test
```

### 5) Data Integrity Check
`posts.json` 인덱스와 `server/data/posts/*.json` 개별 글 파일이 서로 맞는지 확인합니다.

```bash
npm run verify:data
```

## Dependency Security

- `sharp`는 `0.35.5` 이상과 보안 수정된 `libheif 1.23.2`, `librsvg 2.63.2` 이상을 사용합니다. AVIF·SVG 디코딩과 WebP 변환, 실제 Docker 런타임의 디코더 버전을 회귀 테스트로 확인합니다.
- ESLint의 개발 의존성인 `js-yaml`은 잠금 파일에서 빈 매핑 병합의 자원 제한이 수정된 `4.3.2`를 사용합니다.
- Tiptap 패키지는 `3.33.1`로 버전을 통일합니다. 업그레이드할 때는 에디터와 서버 HTML 렌더러를 함께 검증해야 합니다.
- Express 4와 body-parser가 사용하는 `qs`는 `overrides`로 `6.17.1`을 사용합니다. `6.16.0`은 [콤마 형식 stringify 취약점](https://github.com/advisories/GHSA-6pq8-jhm2-2vcw) 범위에 들어갑니다. 상위 패키지에서 수정 버전을 지원하기 전까지 이 설정을 유지합니다.
- cheerio가 cheerio-select·css-select를 거쳐 사용하는 `css-what`은 `overrides`로 `8.1.0`을 사용합니다. 그보다 낮은 버전은 [깊이 중첩된 선택자 파싱의 스택 초과](https://github.com/advisories/GHSA-2xp8-p559-r942), [선택자 직렬화의 스택 초과](https://github.com/advisories/GHSA-9j36-46c5-8qff), [선택자 구분자 주입](https://github.com/advisories/GHSA-4x64-245j-54h4) 권고 범위에 들어가 CI의 `npm audit`이 실패합니다. cheerio-select `2.1.0`과 css-select `5.2.2`가 `^6.1.0`만 선언하므로, 상위 패키지가 `8.1.0` 이상을 지원하면 이 설정을 제거합니다. 8.x는 ESM 전용이라 CommonJS로 불러오는 경로는 Node의 `require(esm)`을 사용합니다. css-select는 중첩 선택자를 여전히 재귀로 컴파일하므로 cheerio에는 코드에 적은 고정 선택자만 넘깁니다.
- DOMPurify와 React Router DOM의 최소 버전은 각각 `3.5.0`, `7.18.5`입니다. HamLog와 Mermaid가 사용하는 DOMPurify, React Router DOM이 사용하는 `react-router`, Happy DOM이 사용하는 `ws`(`8.23.0` 이상)를 실제 해석 경로에서 회귀 테스트로 확인합니다.
- Axios는 `1.20.0` 이상을 사용합니다. 잠금 파일에는 보안 수정 버전의 body-parser `1.20.9`, follow-redirects `1.16.2`, Undici `7.30.1`, ip-address `10.7.5`와 brace-expansion을 유지합니다.
- `@tiptap/html`의 서버 렌더러가 사용하는 Happy DOM은 [import alias 코드 실행 취약점](https://github.com/advisories/GHSA-834v-8h66-3h79)이 `21.0.4`에서 수정되었습니다. Tiptap `3.33.1`부터 `^21.0.4`를 지원하므로 `overrides` 고정을 제거했으며, 해석된 버전이 `21.0.4` 이상인지는 회귀 테스트로 확인합니다.
- KaTeX는 `0.18.2` 이상을 사용하고 `overrides`로 Mermaid에도 같은 버전을 적용합니다. 잠금 파일의 `proxy-addr`도 `2.0.8` 이상으로 유지하여 IPv4-mapped IPv6 신뢰 주소 검사를 보호합니다.
- 개발 의존성은 TypeScript ESLint `8.73.0` 이상과 잠금 파일의 `cross-spawn 7.1.2`, `minimatch 11.0.11`을 사용합니다. Tailwind CSS가 사용하는 `sucrase 3.35.1`은 파일 탐색에 `tinyglobby`를 사용합니다. 기존 [`braces` 권고문](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)은 철회됐습니다.
- Tiptap 3의 표·다단 메뉴는 Floating UI를 사용합니다. `tippy.js`는 자체 슬래시 명령 메뉴에서 여전히 필요합니다.
- 의존성 변경 후 `npm ci`, `npm audit`, `npm run lint`, `npm test`, `npm run build`, `npm run test:e2e`를 실행합니다. 보안 회귀 테스트는 `server/tests/dependency-security.test.js`에 포함되어 있습니다.

## 에디터 저장·복구 동작

- 입력 내용은 약 1초 후 현재 브라우저에 임시 저장됩니다. 탭이 숨겨지거나 페이지를 떠날 때도 마지막 입력을 즉시 보관하며 서버 저장·발행은 자동 실행하지 않습니다.
- 상단에는 핵심 저장 상태만 표시하고, `저장 상태 상세`를 펼치면 브라우저 임시 저장 상태와 서버 저장 시각을 각각 확인할 수 있습니다. 브라우저 복구본이 있으면 복구 또는 삭제를 선택하기 전 서버 저장을 막아 확인하지 않은 사본을 보호합니다.
- `집중 모드`는 관리자 헤더와 글 목록·설정 패널을 숨겨 작성 공간을 넓힙니다. 입력 내용과 기존 패널 설정은 유지하며, 같은 버튼으로 해제할 수 있습니다.
- 브라우저 임시 저장본에는 편집의 기준이 된 서버 저장 버전도 함께 보관합니다. 복구 후 서버에 저장할 때 원래 기준 버전으로 충돌을 확인하며, 기준 버전이 없는 예전 임시 저장본은 서버 저장 전에 덮어쓰기 여부를 명시적으로 확인합니다.
- 서버 저장 중 추가한 입력은 그대로 남으며, 저장된 부분과 아직 저장되지 않은 변경을 구분합니다. 새 글이 서버 ID를 받은 경우 추가 입력을 새 ID의 임시 저장본에 먼저 복사한 뒤 이전 키를 정리합니다.
- 반복 저장·삭제 단축키는 요청 하나로 제한합니다. 글 전환 후 늦게 도착한 응답과 저장 이전에 시작한 목록 조회가 현재 편집본·목록을 되돌리지 않게 합니다. 초안의 기준 버전은 단순 목록 새로고침으로 변경하지 않습니다.
- 기존 글 수정 API는 `expectedUpdatedAt` 문자열을 필수로 요구합니다. 누락·잘못된 타입은 428, 현재 저장 버전과 불일치는 409로 거부하며, 글 생성은 이 값을 요구하지 않습니다.
- 글 생성·수정·이력 복구는 저장 전 상태를 데이터 디렉터리의 `post-save.json`에 기록합니다. 저장이 중단되면 다음 쓰기 요청을 처리하거나 서버를 시작하기 전에 인덱스·개별 파일·이력을 이전 저장 상태로 복원합니다. 복구가 끝나면 기존 버전으로 저장을 재시도할 수 있습니다. 무결성 검사는 복구 대기 상태를 실패로 보고합니다.
- 기존 글은 본문 전체를 확인하기 전 편집을 열지 않습니다. 로딩 실패와 없는 글을 구분하고, 재시도할 때 요청한 글 주소를 유지합니다. 이미 편집 중인 글은 백그라운드 목록 오류로 초기화하지 않습니다.
- 글을 열거나 테마를 전환할 때 에디터의 초기 정규화를 사용자 수정으로 기록하지 않습니다. 표·다단 레이아웃 메뉴는 본문이나 메뉴에 포커스가 있을 때 표시하며 키보드 조작과 실행 취소를 지원합니다.
- 저장 중 인증이 만료되면 관리자 섹션과 글 ID를 유지한 채 재인증합니다. 기존 브라우저 복구본은 계속 보존하며 자동으로 서버에 덮어쓰지 않습니다.
- 자기소개 저장도 요청 이후 입력한 필드와 소셜·표시 설정을 보존합니다. 저장된 부분과 아직 저장하지 않은 변경을 구분하고 임시 초안에도 최신 입력을 유지합니다.
- 자기소개 조회 응답의 `scope`는 관리자용 전체 사본(`admin`)과 숨김 항목을 뺀 공개 사본(`public`)을 구분합니다. 처음 불러올 때(실패 뒤 다시 불러올 때 포함) 로그인이 만료되어 공개 사본을 받으면, 편집기에 열지 않고 로그인 만료 안내와 다시 불러오기 화면을 보여 줍니다. 이미 편집 중일 때 되돌리기가 실패하면 입력을 그대로 두고 오류만 알립니다.
- 이 브라우저에 남은 저장하지 않은 입력은, 다음에 불러온 서버 사본이 그 입력의 바탕이 된 사본과 같을 때만 다시 엽니다. 그사이 다른 곳에서 소개가 바뀌었으면 입력을 열지 않고 안내하며, 이 브라우저 사본도 서버 사본으로 바뀝니다.
- 응답을 받지 못한 저장은 서버에 저장될 결과의 지문(53비트 해시)으로 보낸 순서대로 기록해 두고, 서버 사본이 그중 하나와 같으면 그 위에서 입력을 다시 엽니다. 이때 서버는 도착한 순서대로 쓰므로, 그 저장과 그보다 먼저 보낸 저장은 기록에서 지웁니다. 나머지는 아직 서버에서 기다리는 중일 수 있어 남겨 둡니다. 그 저장들이 보낸 업로드 이미지 주소도 함께 기록해, 저장이 아직 도착할 수 있는 동안 미사용 이미지 정리가 지우지 않게 합니다.
- 같은 입력은 한 번만 기록하며, 다시 보내면 맨 뒤로 옮깁니다. 기록은 50개까지 두며(보내는 중인 저장은 응답을 기다리는 동안 하나 더), 넘치면 가장 오래된 것부터 지웁니다. 서버가 거절한 저장(4xx)은 아무것도 바꾸지 않았으므로 기록을 그 저장 전으로 되돌립니다. 저장에 성공하거나, 되돌리기를 누르거나, 입력을 열지 않은 로드는 기록을 비웁니다. 되돌리기가 서버 사본을 불러오는 동안에는 저장할 수 없습니다. 입력이 곧 그 사본으로 바뀌기 때문입니다.
- 늦게 끝난 저장과 되돌리기는 브라우저 사본이 아직 그 화면이 마지막으로 쓴 그대로일 때만 결과를 사본에 씁니다. 처음 불러오기는 응답을 기다리는 사이 사본이 바뀌지 않았을 때만 씁니다. 그래서 다른 탭이나 다시 연 자기소개 화면이 그사이 쓴 새 입력을 덮어쓰지 않습니다. 관리자 화면을 떠난 뒤에 끝난 불러오기·저장·이미지 업로드는 사본에 아무것도 쓰지 않습니다. 사본은 그 뒤 다시 연 화면의 것이고, 떠나기 전 보낸 저장이 도착했는지는 다음 불러오기가 기록으로 확인합니다.
- 카테고리 이름 변경·삭제로 글이 재분류되면 해당 글의 저장 버전도 갱신합니다. 다른 탭의 오래된 편집본이 이전 카테고리를 되살리지 않도록 충돌 검사합니다.

### 관리자 글 목록과 발행

- `/admin?section=posts`에서 전체 글을 관리합니다. 새 글은 `&new=1`, 기존 글은 `&post=<id>`로 엽니다. 편집기 안의 글 목록으로 다른 글을 빠르게 찾거나 상단 글 관리 메뉴로 전체 목록에 돌아갑니다.
- 검색어, 상태, 카테고리, 태그, 시리즈, 날짜 범위, 점검 항목, 정렬, 페이지와 표시 개수를 주소에 보존합니다. 본문 검색에는 공개본과 수정 초안을 모두 포함합니다. 수정 초안이 있으면 목록은 초안의 제목·분류를 우선 표시하고 기존 제목을 함께 보여 줍니다. 수정 초안 수는 발행·예약 건수와 중복될 수 있습니다.
- 관리용 `GET /api/posts/manage/list`는 서버에서 검색과 정렬을 마친 뒤 10·20·50·100개 단위로 본문 없는 목록을 반환합니다. `selection=1`은 검색 결과 전체의 선택 정보를 돌려줍니다. 미리보기와 복제에는 `GET /api/posts/manage/item/:id`, 편집에는 `GET /api/posts?editor=<id>`로 필요한 본문만 요청합니다. 이 조회들은 관리자 인증이 필요합니다.
- 페이지를 이동해도 선택을 유지합니다. 카테고리 이동, 태그 추가·제거, 시리즈 지정·해제, 비공개 전환, 휴지통 이동을 지원합니다. 비공개 전환은 예약을 해제합니다. 각 글의 버전을 확인해 순서대로 처리하며, 한 글의 충돌이 다른 글의 작업을 취소하지 않습니다. 결과에서 실패한 글과 사유를 확인할 수 있습니다.
- 글 복제는 기존 버전과 수정 초안 중 선택한 저장본으로 새 주소의 비공개 초안을 만듭니다. 기존 글의 예약·추천·검색 설정·시리즈 번호는 복제하지 않습니다.
- 관리자 화면은 자기소개 저장과 글 휴지통 이동 요청에 `If-Match`를 보냅니다. 자기소개는 관리자용 응답의 `version`, 글은 편집을 시작한 시점의 `updatedAt`을 사용합니다. 불일치하면 서버는 412로 거절합니다. 이전 클라이언트의 헤더 없는 요청은 호환을 위해 허용합니다.
- 발행 설정을 취소하면 열기 전 설정으로 돌아갑니다. 공개 상태를 바꾸지 않고 ‘편집기에 적용’을 선택하면 서버 저장 없이 변경을 유지합니다. 이미지 업로드 중 공개 저장은 기다려야 합니다. 본문 이미지가 올라가는 동안 비공개 초안을 먼저 저장했다면 이미지가 들어간 뒤 다시 저장해야 합니다.
- 예약 대기 목록과 달력은 사이트 시간대를 기준으로 표시합니다. 예약 시각이 지나면 공개 건수에 합산하고 글 목록에 예약 발행 완료로 표시합니다.

### 글 휴지통

- 글 삭제는 즉시 영구삭제하지 않고 휴지통으로 이동합니다. 공개 화면·검색·RSS·사이트맵에서 제외되지만 서버에 저장된 본문·댓글·조회수·수정 이력·이미지는 보존합니다. 저장하지 않은 입력은 서버 복원본에 포함되지 않습니다.
- 글 관리 상단의 **휴지통**에서 복원할 수 있습니다. 수정 초안이 있는 글은 두 제목 모두로 검색하고 기존 버전과 수정 초안 중 복원 대상을 선택할 수 있습니다. 복원된 글은 예약 발행을 해제한 **비공개 초안**이며, URL은 그대로 유지됩니다. 휴지통에 있는 동안 같은 URL을 다른 글에 사용할 수 없습니다.
- 휴지통은 자동으로 비우지 않습니다. 영구삭제는 휴지통에서 글 제목을 정확히 입력해야 하며 본문·댓글·조회수·수정 이력을 제거합니다. 이미지는 별도의 미사용 이미지 정리에서 관리합니다.
- 휴지통 복원·영구삭제는 삭제 시점 버전을 확인하므로 다른 탭에서 이미 복원하거나 다시 삭제한 글에 오래된 작업을 적용하지 않습니다. 휴지통 데이터도 기존 데이터 백업·검증 대상에 포함됩니다.
- 영구삭제 요청은 데이터 디렉터리의 `post-deletions/`에 먼저 기록합니다. 댓글·조회수·이력·글 파일 정리가 중단되면 휴지통에 미완료 상태가 남고 복원은 차단됩니다. 제목 확인 후 재시도하거나 서버 재시작 시 남은 정리를 이어서 처리합니다. 완료 전에는 이전 URL도 계속 예약됩니다.
- 무결성 검사는 미완료 영구삭제를 별도로 알립니다. 이 상태에서 백업·배포 검증이 중단되면 저장소 오류를 해결한 뒤 정리를 완료하고 다시 검증해야 합니다.
- 저장 이력은 보관된 최근 최대 25개를 펼쳐 볼 수 있습니다. 선택한 저장본의 텍스트와 현재 초안의 문단·메타데이터 차이를 확인한 뒤 명시적으로 복구합니다. 복구 API도 `expectedUpdatedAt`을 요구하며 누락은 428, 충돌은 409입니다.
- 마크다운 텍스트를 붙여넣으면 제목·목록·인용·표·코드 블록·링크·굵게·인라인 코드와 ` ```mermaid `·`$$수식$$`을 서식으로 변환합니다. 글 제목이 H1이므로 붙여넣은 최상위 제목은 H2부터 시작하고 H3보다 깊은 제목은 H3로 맞춥니다. 체크리스트는 `[ ]`·`[x]` 텍스트로 남깁니다.
- 여러 줄은 제목·목록·코드 펜스 같은 블록 문법이 있을 때만, 한 줄은 링크·굵게·인라인 코드가 있을 때만 변환합니다. 웹 페이지·문서의 서식 있는 복사, 에디터 안에서 복사한 내용, 코드 블록으로 복사된 내용(문서 사이트·GitHub·IDE), 코드 블록 안 붙여넣기, `Ctrl/Cmd+Shift+V`는 기존처럼 처리하며, VS Code에서는 마크다운 파일에서 복사한 내용만 변환합니다. 변환은 한 번의 실행 취소로 되돌립니다.
- 긴 글의 목차는 변경 구간을 반영하고, 같은 문서의 HTML·JSON 변환 결과는 재사용합니다. 저장·미리보기에는 지연된 초안이 아닌 현재 입력을 사용합니다.

### 댓글 관리

- 관리자 `댓글 관리`에서 전체·숨긴 댓글·숨기지 않은 댓글을 페이지별로 확인합니다. 비공개 글과 휴지통의 댓글도 확인할 수 있습니다.
- 숨김은 되돌릴 수 있고 방문자에게는 표시되지 않습니다. 관리자 영구삭제는 별도의 확인을 거치며 작성자 비밀번호를 요구하지 않습니다. 기존 방문자 본인 삭제는 비밀번호 방식 그대로 유지됩니다.
- 관리 API는 인증·변경 요청 출처·댓글 버전을 확인합니다. 비밀번호와 해시는 응답에 포함하지 않습니다. 상태가 바뀌거나 작업 결과를 확인할 수 없으면 최신 목록을 확인한 뒤 다시 작업합니다.

### 글 주소와 독자 탐색

- 글 주소를 바꾸면 이전 슬러그를 보관합니다. 공개 글의 이전 주소는 현재 주소로 영구 리디렉션하며, 비공개·예약 전·휴지통 글의 대상 주소는 공개하지 않습니다. 과거 주소는 다른 글에서 사용할 수 없고, 영구삭제가 완료되면 해제됩니다.
- 검색은 제목 일치를 본문 일치보다 우선하며, 일치 수준이 같으면 발행일과 글 ID로 안정적으로 정렬합니다. 페이지별 결과와 전체 건수·더보기를 제공하고 태그·시리즈 조건을 함께 사용할 수 있습니다.
- 검색 API는 `page` 또는 `pageSize`를 주면 `{posts,total,page,pageSize,hasMore}`를 반환합니다(기본 25, 최대 50). 두 값이 없는 기존 요청은 최대 25건의 배열 응답을 유지합니다.
- 시리즈 목차와 이전·다음 글은 공개된 같은 시리즈의 글을 연결합니다. 발행 설정에서 지정한 순서가 있으면 번호가 작은 글부터, 그 다음에는 번호가 없는 글을 발행일 순으로 표시합니다. 순서가 같은 글은 발행일 순입니다. 태그·시리즈·카테고리 링크의 특수문자는 URL에 안전하게 인코딩합니다.

## Environment Variables

Cloudflare Access 로그인 통합은 [설정 가이드](cloudflare-access.md)를 참고하세요.
기본 인증 방식은 비밀번호이며, 운영 전환은 Access 경로·정책 확인 후 명시적으로 활성화합니다.

### Backend (`server`)
- `PORT` (default: `4000`)
- `HOST` (optional)
  - 개발 기본값은 `127.0.0.1`, production 기본값은 컨테이너 내부 통신을 위한 `0.0.0.0`
- `HAMLOG_ALLOW_EXTERNAL_DEV` (optional, default: `false`)
  - production이 아닌 서버를 loopback 밖에 열 때만 `true`로 지정
  - 이 경우 기본값이 아닌 `JWT_SECRET`, `ADMIN_PASSWORD`도 반드시 필요
- `APP_VERSION` (optional)
  - `/api/health`에 노출할 배포 버전. 운영 GitHub Actions는 커밋 SHA 앞 7자를 자동 주입합니다.
- `HAMLOG_DATA_DIR` (optional, default: `server/data`)
  - JSON 저장 경로. 테스트는 실제 데이터를 보호하기 위해 `.tmp` 경로로 재지정합니다.
- `HAMLOG_UPLOAD_DIR` (optional, default: `server/uploads`)
  - 업로드 파일 저장 경로
- `JWT_SECRET`
  - production에서는 **필수**
- `ADMIN_PASSWORD`
  - production에서는 **필수**
- `ANALYTICS_SECRET` (optional)
  - 익명 방문자 식별자를 HMAC 처리하는 별도 비밀값. 미설정 시 `JWT_SECRET`을 사용합니다.
  - 값을 바꾸면 기존 방문자는 새 방문자로 집계되므로 운영 중에는 고정하는 것을 권장합니다.
- `ANALYTICS_TIME_ZONE` (optional, default: `Asia/Seoul`)
  - 오늘·일별 방문 통계와 글 발행일의 날짜 기준 시간대
  - 편집기가 새 글과 예약 글의 발행일을 이 시간대 날짜로 채웁니다(`/api/auth/config`로 전달). 서버도 예약 글과 발행일 없이 만든 글에 같은 날짜를 씁니다.
  - RSS `pubDate`, 구조화 데이터 `datePublished`, `article:published_time`은 발행일을 이 시간대의 그날 0시로 표기합니다.
- `CORS_ORIGINS` (optional)
  - 허용할 Origin 목록을 콤마(`,`)로 구분
  - 예: `https://hamlog.com,https://www.hamlog.com`
- `RATE_LIMIT_LOGIN_MAX` (optional, default: `10`)
- `RATE_LIMIT_UPLOAD_MAX` (optional, default: `30`)
- `RATE_LIMIT_PREVIEW_MAX` (optional, default: `120`)
- `RATE_LIMIT_SEARCH_MAX` (optional, default: `180`)
- `RATE_LIMIT_COMMENT_MAX` (optional, default: `20`)
- `RATE_LIMIT_VIEW_MAX` (optional, default: `240`)
- `RATE_LIMIT_ANALYTICS_MAX` (optional, default: `1200`)
- `RATE_LIMIT_ANALYTICS_PUBLIC_MAX` (optional, default: `120`)
- `TRUST_PROXY` (optional, default: `0`)
  - Express 앞에 신뢰할 수 있는 reverse proxy가 있을 때만 hop 수 또는 IP/subnet을 지정
  - 예: 프록시가 정확히 한 단계면 `1`, 직접 노출이면 `0`
  - 요청 횟수 제한은 요청이 내부 주소(루프백·사설망·Docker 브리지)에서 들어오면 Cloudflare의
    `CF-Connecting-IP`를 방문자 주소로 사용합니다. 그래서 `TRUST_PROXY=0`으로 터널 뒤에서 운영해도
    방문자마다 따로 제한됩니다. 이 헤더는 내부 주소에서 온 요청에만 적용되므로, 앱 포트를 외부에 직접
    열지 말고 기본값처럼 `127.0.0.1`에만 연결하세요.
- `SITE_URL` (optional, production에서 권장)
  - canonical, Open Graph, 사이트맵, RSS, `robots.txt`에 쓰이는 대표 주소. 예: `https://blog.example.com`
  - 관리자 **자기소개 → 사이트 주소**에 값이 있으면 그 값이 우선합니다.
  - 둘 다 없으면 `http://localhost:<PORT>`를 쓰며, production에서는 시작할 때 경고를 남깁니다.
  - 홈 제목 뒤 문구와 검색 키워드는 관리자 **자기소개** 화면에서 설정합니다.
- `GOOGLE_SITE_VERIFICATION` (optional)
  - Search Console의 HTML 태그 인증을 사용할 때 메타 태그 content 값
  - 예: Search Console이 `<meta name="google-site-verification" content="abc123" />`를 주면 `abc123`
- `NAVER_SITE_VERIFICATION` (optional)
  - 네이버 서치어드바이저 HTML 태그 인증의 content 값
- `DAUM_SITE_VERIFICATION` (optional)
  - 다음/카카오 검색 등록에서 HTML 메타 태그 인증을 사용할 때의 content 값
- `DAUM_WEBMASTER_PIN` (optional)
  - 다음 웹마스터도구 PIN 인증을 사용할 때 `/robots.txt`에 `DaumWebMasterTool: <PIN>` 형식으로 노출
- `COOKIE_SAME_SITE` (optional: `lax`, `strict`, `none`)
  - 미설정 시 `CORS_ORIGINS`가 있으면 `none`, 아니면 `lax`
- `COOKIE_SECURE` (optional: `true`, `false`)
  - 미설정 시 HTTPS 요청 또는 `SameSite=None`일 때 `true`

관리자 프론트엔드와 API가 서로 다른 Origin에 있다면 `CORS_ORIGINS`를 반드시 설정해야 하며,
대부분의 경우 쿠키는 `SameSite=None; Secure`가 필요합니다. 현재 서버는 이 경우를 자동으로 맞추도록 되어 있습니다.
같은 Origin에서 `http://<ip>:4000/admin`처럼 직접 접속하는 환경은 기본적으로 `Secure`를 끄고 동작합니다.

### Frontend (`vite`)
- `VITE_API_BASE_URL` (optional)
  - 기본값은 `'/api'`이며, dev에서는 Vite proxy로 백엔드에 연결됩니다.
- `VITE_DEV_HOST` (optional, default: `127.0.0.1`)
  - 외부 주소를 지정하면 `HAMLOG_ALLOW_EXTERNAL_DEV=true`와 기본값이 아닌 관리자 비밀값이 필요
- `VITE_DEV_API_TARGET` (optional, default: `http://127.0.0.1:4000`)
  - 개발 프록시가 연결할 API 주소

## Visitor Analytics

공개 홈과 포스트 페이지는 1년 유효의 `HttpOnly` 익명 방문자 쿠키를 사용합니다. 원본 쿠키 ID와
IP는 통계 파일에 저장하지 않고, 서버 비밀값으로 만든 HMAC과 집계 수치만 저장합니다. 일별 데이터는
최근 90일을 보관하며 누적 방문자와 페이지뷰는 계속 유지합니다.

실시간 접속자는 화면이 활성화된 동안 전송되는 30초 heartbeat를 기준으로 최근 90초 이내 방문자를
계산합니다. 이 presence 정보는 프로세스 메모리에 있으므로 서버 재시작 때 초기화되고, 여러 서버
인스턴스 사이에서는 공유되지 않습니다.

공개 화면의 상단 네비게이션에는 누적 방문자와 실시간 접속자만 표시합니다. 오늘 수치와 페이지뷰,
일별 내역은 인증된 관리자 대시보드에서 최근 7일·30일·90일 단위로 조회합니다. 기간 선택은 보관 중인 최근 90일 안에서 가능합니다.

## Editor Guide (Admin)
### 수정 초안과 작성 도구

- 새 글과 비공개 글의 저장은 서버 초안을 갱신합니다. 발행한 글 또는 예약 글에서 **수정 초안 저장**을 누르면 기존 본문, 공개 주소, 예약 시각은 유지됩니다. 새 설정을 적용할 때는 **발행 설정**에서 공개 발행, 예약 저장 또는 비공개 저장 중 하나를 선택합니다.
- 수정 초안은 관리자 전용 리비전에 저장합니다. 글과 기준 버전이 일치하는 최신 수정 초안을 편집기에 자동으로 엽니다. **글 메뉴 → 수정 초안 폐기**를 눌러 원래 글로 돌아갈 수 있습니다. 이전 수정 초안은 리비전 보관 한도 안에서 복구할 수 있습니다. 수정 초안이 있는 글은 휴지통 이동을 제외한 일괄 변경 대상에서 제외합니다.
- 관리자 글 수정 API의 `editAction`은 `save`(수정 초안), `apply`(설정 반영), `discard`(초안 폐기)입니다. 모든 작업에 편집을 시작한 관리용 응답의 `updatedAt`을 `expectedUpdatedAt`으로 보냅니다. 수정 초안이 있는데 동작을 지정하지 않은 갱신은 충돌로 처리합니다.
- 요약을 비우면 편집기가 첫 문단에서 최대 150자를 추출합니다. 직접 쓴 요약이 우선합니다. 자동 요약은 목록과 검색 설명에 사용하며 글 본문 위에 반복하지 않습니다.
- 미리보기에서 현재 화면과 PC(1280px), 태블릿(768px), 모바일(390px)을 전환할 수 있습니다. 기기별 보기는 해당 폭을 사용하고 편집 영역보다 넓으면 축소합니다.
- **작성 도구**에서 업로드 이미지 재사용, 공개 글 연결, 블록 순서 변경, 템플릿, 마크다운, 단축키를 선택합니다. 블록 손잡이를 끌거나 화살표로 옮긴 뒤 순서 적용을 누릅니다. 템플릿은 본문 끝에 추가합니다.
- 마크다운 가져오기와 내보내기는 본문만 다룹니다. 원문 편집은 20만 자까지 변환하며 색상과 글자 크기 등 일부 서식은 달라질 수 있습니다. 영상과 링크 카드는 링크로 변환합니다. 본문에 적용한 직후 실행 취소로 되돌릴 수 있습니다.
- 글자 수와 단어 수는 본문 기준이고, 읽기 시간은 분당 500자 또는 220단어로 계산한 값 중 긴 쪽을 올림합니다. 모바일에서는 하단 저장 상태를 눌러 통계를 확인합니다.

### Shortcuts
- 저장: `Ctrl/Cmd+S`
- 초안 저장: `Ctrl/Cmd+Shift+S`
- 발행 설정 열기: `Ctrl/Cmd+Enter`
- 미리보기 토글: `Alt+Shift+P`

본문에서 `/`를 입력하거나 툴바의 `/` 버튼을 누르면 수식, Mermaid 다이어그램, 유튜브, 링크 카드,
표와 2·3단 레이아웃 같은 고급 블록을 삽입할 수 있습니다.

### Autosave
편집 중 자동 저장본이 남아있으면 관리자 화면에서 **복구/삭제**가 가능합니다.

### Image Cleanup Safety
관리자의 **이미지 정리**는 저장된 글·수정 이력·프로필뿐 아니라 현재 초안과 같은 브라우저의
글 임시 저장본, 아직 저장하지 않은 자기소개 입력에서 참조하는 이미지도 보호합니다. 최근 24시간 이내 업로드는 정리 대상에서 제외하며,
삭제할 파일은 직접 선택해야 합니다. 삭제 직전에 참조를 다시 확인하고 글·프로필 저장과 순서를 조정합니다.
참조 데이터나 브라우저 임시 저장본을 읽지 못하면 안전을 위해 정리를 중단합니다.

다른 기기에만 남아 있는 미저장 초안은 확인할 수 없습니다. 정리 전 다른 기기의 글도 먼저 저장하세요.
업로드 도중 취소된 파일도 보호기간이 지난 뒤 미사용 이미지 목록에서 정리할 수 있습니다.

### SEO Description Consistency
공개 상세 API와 최초 HTML은 서버에서 계산한 읽기 전용 `metaDescription`을 전달합니다.
브라우저의 검색·공유 메타 태그와 구조화 데이터도 같은 값을 사용하며,
직접 입력한 SEO 설명을 우선합니다. 짧은 글 요약은 본문으로 보충하되 원본 요약은 변경하지 않습니다.

## TOC Placement (Post Page)
본문의 `h1/h2/h3`를 기준으로 목차를 만듭니다. 1536px 미만 화면에서는 본문 위의 접이식 목차를,
`2xl` 이상에서는 우측 고정 목차를 표시합니다. 제목이 없는 글에는 목차를 표시하지 않습니다.
절을 선택하면 URL 해시와 키보드 포커스가 이동하며, 링크 공유·새로고침·뒤로/앞으로 이동을 지원합니다.
최초 HTML과 브라우저가 같은 절 ID를 사용하고, 중복 제목은 고유 ID로 구분합니다.

## Public Search
홈 검색은 제목·요약·태그·시리즈·카테고리뿐 아니라 본문의 실제 텍스트도 검색합니다.
검색 결과에는 본문 전체 대신 일치한 부분의 짧은 발췌를 표시합니다. 하위 카테고리·태그·시리즈
필터를 먼저 적용하고 제목 일치 수준, 발행일, 글 ID 순으로 정렬합니다. 기본 25편씩 더보기로
탐색하며, 비공개 글과 아직 공개되지 않은 예약 글·휴지통 글은 제외합니다.

검색어(`q`)와 카테고리·태그·시리즈·불러온 페이지 수는 URL에 보존되어 글을 읽은 뒤 돌아오거나 새로고침해도 유지됩니다.
입력 요청은 250ms 지연하고 한글 조합이 끝난 뒤 실행하며, 이전 검색 요청은 취소합니다.
검색 실패 시 재시도를 제공하고 결과 없음과 구분합니다. 검색 조건·목차 해시 변경은 별도 방문으로 집계하지 않습니다.

## Docker
### docker-compose (추천)
```bash
docker compose up -d --build
```

`docker-compose.yml`은 아래를 볼륨으로 마운트합니다.
- `./server/data:/app/server/data`
- `./server/uploads:/app/server/uploads`

환경변수는 `.env`를 사용합니다. (`docker-compose.yml`)
`.env.example`을 복사한 뒤 `JWT_SECRET`, `ADMIN_PASSWORD`를 반드시 변경해야 합니다.
운영 컨테이너는 두 값이 없으면 시작하지 않습니다.
컨테이너 프로세스는 root가 아닌 Node 사용자로 실행되며, 호스트의 4000번 포트는 기본적으로
`127.0.0.1`에만 열립니다. 같은 호스트의 reverse proxy가 아닌 곳에서 직접 연결해야 하는 명확한
이유가 있을 때만 `.env`의 `HAMLOG_BIND_ADDRESS`를 변경합니다. 운영 배포 에이전트는
`/etc/hamlog/deploy.env`의 같은 이름 값을 사용합니다.
Compose는 앱 실행 전에 마운트 권한을 제한적으로 준비합니다. 호스트 기본 그룹 ID가 1000이 아니면
`.env`의 `HAMLOG_DATA_GID`를 `id -g` 결과로 설정합니다.

`bash scripts/setup-server.sh`는 `HAMLOG_IMAGE`(또는 `HAMLOG_GITHUB_REPOSITORY=owner/repo`)로 받을 이미지를
정하고, 둘 다 없으면 서버에 받아 둔 저장소의 `origin` 주소에서 찾습니다. 찾지 못하면 임의의 이미지를 쓰지 않고 멈춥니다.
`bash scripts/setup-server.sh`로 수동 재배포할 때도 기존 `hamlog` 컨테이너가 있으면 중단 전에
데이터를 검증하여 백업합니다. 기본 백업 위치는 `$HOME/hamlog-backups`, 보관 기간은 30일이며
`HAMLOG_BACKUP_DIR`, `BACKUP_RETENTION_DAYS`, `HAMLOG_BACKUP_HOOK`으로 기존 백업 정책을 그대로
지정할 수 있습니다. 데이터가 완전히 비어 있는 최초 설치만 `HAMLOG_ALLOW_EMPTY_BACKUP=true`를
명시해야 하며, 백업이나 검증이 실패하면 기존 컨테이너를 건드리지 않고 배포를 중단합니다.

파일 저장소의 쓰기 잠금은 단일 Node.js 프로세스 안에서만 유효합니다. 여러 컨테이너나
여러 호스트가 동시에 쓰는 구성에는 SQLite/PostgreSQL 같은 공유 데이터베이스를 사용해야 합니다.

## CI/CD (GitHub Actions)
`.github/workflows/docker-deploy.yml`은 GitHub 호스티드 러너에서만 실행됩니다. 운영 서버에는
GitHub runner가 없으며, 저장소의 어떤 워크플로나 PR도 운영 서버에서 명령을 실행할 수 없습니다.
- 작업 브랜치는 `main` 하나입니다. 저장소 관리자는 `main`에 직접 push할 수 있고, 그 밖의 변경은 PR을 거칩니다.
  `main` 대상 PR에서는 `ci.yml`의 `quality`(의존성 감사·린트·서버 테스트·빌드·브라우저 테스트)와
  `docker-deploy.yml`의 `build-and-push`(운영 이미지 빌드와 Docker 스모크 테스트)가 필수 검사로 실행됩니다.
- CI는 E2E 실행 후 `.tmp/e2e/data`를 검사합니다. 데이터가 생성되지 않았거나 무결성 검사를 통과하지 못하면 CI가 실패합니다.
- `main`에 push되면(PR 병합 또는 직접 push) 배포 워크플로가 같은 CI를 그 커밋에서 실행하고, 통과한 경우에만
  이미지를 빌드·스모크 테스트한 뒤 GHCR에 `latest`와 `sha-<커밋>`으로 업로드합니다. 직접 push는 PR의 사전 검사를
  거치지 않으므로, 이 단계가 운영 배포를 막는 검사입니다.
- 작업은 `release-quality` → `build-and-push` → `publish` → `verify-release` 순서로 나뉩니다. 저장소·npm 코드를 실행하는
  작업은 읽기 권한만 가지며, GHCR 쓰기 권한(`packages: write`)은 저장소 코드를 실행하지 않고 커밋 SHA로 고정한 액션만 쓰는
  `publish`에만 있어 워크플로 안의 코드가 레지스트리 토큰을 얻을 수 없습니다. 다만 이미지에는 `npm ci`로 설치한 의존성이
  들어가므로, 오염된 패키지는 운영 이미지에도 포함될 수 있습니다.
- CI의 E2E는 한 번까지 재시도하고(재시도로 통과하면 flaky로 표시), 실패하면 trace·스크린샷·HTML 보고서를
  아티팩트로 올립니다
- 이미지 업로드 후 공개 헬스 API가 새 커밋 버전을 보고할 때까지 기다려 배포 반영을 확인(최대 약 23분)
- GitHub 호스티드 러너가 15분마다 홈·헬스 API를 외부에서 점검

외부 점검 주소를 바꾸려면 Repository Variable `PUBLIC_SITE_URL`을 설정합니다.
미설정 시 `https://tech.hamwoo.co.kr`을 사용합니다.

### 운영 서버 배포 에이전트

운영 서버의 systemd 타이머가 GHCR의 공개 이미지를 직접 확인해 배포합니다(`scripts/server-deploy.sh`).
- `hamlog-deploy.timer`: 2분마다 `latest` 이미지를 받아 실행 중인 컨테이너와 다를 때만 배포
- 배포 전 `$HOME/hamlog-data`를 `$HOME/hamlog-backups`에 검증된 백업으로 남기고 30일간 보관
- 각 Docker 이미지에 해당 커밋의 `scripts/verify-data.js`를 포함합니다. 새 컨테이너는 데이터 초기화와 복구가 끝난 뒤 이 검증기로 운영 데이터를 검사하며, 통과한 뒤에만 HTTP 요청을 받습니다.
- 새 컨테이너의 로컬 및 `HAMLOG_PUBLIC_URL` 공개 헬스 응답에서 커밋 버전과 데이터 쓰기를 확인하고,
  마지막으로 공개 첫 화면이 열리는지 확인. 공개 경로의 확인은 2초 간격으로 최대 15번 다시 시도하므로
  일시적인 응답 실패로는 배포가 실패하지 않음
- 확인이 끝까지 실패하면 직전 컨테이너로 자동 롤백하고, 그 이미지는 새 이미지가 올라올 때까지 다시 시도하지 않음.
  릴리스가 아닌 공개 경로 장애로 차단된 이미지는 서버에서 `sudo rm /var/lib/hamlog/failed-image`로
  기록을 지우면 다음 타이머 실행 때 다시 배포함
- `hamlog-backup.timer`: 매일 03:17(KST)에 같은 백업을 실행하고 30일간 보관
- 배포와 백업은 같은 잠금을 사용하여 겹치지 않으며, 운영 데이터 무결성·압축 목록·SHA-256 재검증 중
  하나라도 실패하면 백업과 배포를 중단
- 비밀값은 서버의 `/etc/hamlog/hamlog.env`(root 소유, 배포 사용자 읽기 전용)에서 `docker --env-file`로
  전달하므로 프로세스 목록에 나타나지 않음
- 컨테이너 로그는 파일당 10MB, 최대 3개로 회전

설치·갱신은 운영 서버에서 저장소를 받은 뒤 데이터 소유 사용자(Docker 그룹)를 지정해 실행합니다.

```bash
sudo bash scripts/install-server-agent.sh <배포-사용자>
```

설치 스크립트는 `/opt/hamlog/bin`에 스크립트를 복사하고(root 소유), 없을 때만
`/etc/hamlog/deploy.env`와 `/etc/hamlog/hamlog.env`를 만듭니다. `hamlog.env`는 실행 중인 `hamlog`
컨테이너의 설정에서 애플리케이션 값만 옮겨 기존 비밀값을 그대로 이어받습니다. 두 파일은
`KEY=VALUE` 형식이며 따옴표를 쓰지 않습니다. 배포 알림을 받으려면 `deploy.env`에 `TELEGRAM_BOT_TOKEN`,
`TELEGRAM_CHAT_ID`를 지정합니다. 같은 실패는 한 번만 알립니다.

```bash
journalctl -u hamlog-deploy -n 50        # 최근 배포 확인
systemctl list-timers 'hamlog-*'          # 다음 실행 시각
sudo systemctl start hamlog-backup        # 즉시 백업
```

GHCR 패키지 `ghcr.io/jangmalza/hamlog`는 공개로 두어 서버에 레지스트리 자격 증명을 두지 않습니다.
이미지에는 공개 저장소와 같은 코드와 빌드 결과만 있고 비밀값은 없습니다.

## Backup and Restore

운영 배포는 데이터와 업로드를 잠시 멈춘 뒤 일관된 `tar.gz` 백업과 SHA-256 체크섬을 생성합니다.
백업 검사에는 실행 중이던 컨테이너의 정확한 이미지에 포함된 검증기를 사용합니다. 검증기가 포함되지 않은 이전 이미지나 Docker 없이 실행하는 경우에는 호스트에 있는 검증기를 사용합니다.
수동 백업도 같은 스크립트를 사용할 수 있습니다.

```bash
BACKUP_RETENTION_DAYS=30 \
  HAMLOG_VERIFY_DATA=true \
  bash scripts/backup-data.sh "$HOME/hamlog-data" "$HOME/hamlog-backups"
```

데이터 디렉터리가 없거나 비어 있으면 기본적으로 실패합니다. 완전한 최초 설치를 확인한 경우에만
`HAMLOG_ALLOW_EMPTY_BACKUP=true`를 명시할 수 있습니다.

복구는 기존 데이터 위에 압축을 덮어풀지 않고 아래 스크립트로 수행합니다. 백업 이후 생긴 글 파일이나
영구삭제 요청이 남으면 복구한 글이 다시 삭제될 수 있으므로 `data/`와 `uploads/`를 함께 교체합니다.
실행 전 같은 서버의 배포·예약 백업 작업을 중단하여 복구 중 다른 작업이 데이터를 변경하지 않게 합니다
(`sudo systemctl stop hamlog-deploy.timer hamlog-backup.timer`, 복구 후 `start`).

```bash
bash scripts/restore-data.sh \
  "$HOME/hamlog-backups/hamlog-YYYYMMDDTHHMMSSZ-SHA.tar.gz" \
  "$HOME/hamlog-data"
```

아카이브 옆의 같은 이름에 `.sha256`을 붙인 체크섬 파일이 필요합니다. 스크립트는 아카이브 사본의
체크섬과 항목 경로를 확인하고 새 디렉터리에 해제한 뒤 데이터 무결성을 검증합니다. 두 최상위 디렉터리가
모두 있는 백업만 복구하며, 경로 이탈·심볼릭 링크·하드 링크·특수 파일·중복 항목은 거부합니다.
호스트에는 Bash, GNU tar, SHA-256 도구와 UTF-8 로케일(`C.UTF-8`)이 필요하며, 무결성 검증은
호스트 Node.js 또는 기존 컨테이너 이미지의 Node.js를 사용합니다.

기본 대상 컨테이너는 `hamlog`이며 `HAMLOG_CONTAINER_NAME`으로 변경할 수 있습니다. 컨테이너의
데이터 마운트 경로가 복구 대상과 일치하는지 확인한 후, 실행 중인 컨테이너를 중지하고 두 디렉터리를
교체하여 다시 시작합니다. 재시작·헬스 확인·교체가 실패하거나 종료 신호를 받으면 기존 디렉터리와
원래 실행 상태를 복구합니다. 이미 중지된 컨테이너는 복구 후에도 중지 상태를 유지합니다.
컨테이너가 만든 디렉터리의 소유권과 권한을 보존하기 위해, Docker 복구는 대상 경로만 연결한
보조 컨테이너에서 원자적으로 이동합니다. 보조 작업의 종료를 확인한 후에만 롤백하며, Docker 장애로
종료를 확인할 수 없으면 `.hamlog-restore-lock`을 유지합니다. 이 경우 `hamlog.restore.id` 라벨의
보조 컨테이너가 모두 중지·제거되고 디렉터리 상태가 복구된 것을 확인한 뒤 잠금을 정리합니다.
Docker 없이 복구할 때는 모든 서버 프로세스를 직접 중지한 뒤 `HAMLOG_CONTAINER_NAME=''`으로
실행하며, 이 경우 서버 시작도 직접 수행합니다.

성공해도 이전 데이터는 출력된 `.hamlog-before-restore.*` 디렉터리에 보존합니다. 복구된 사이트를
확인한 뒤 이 디렉터리를 별도로 보관하거나 삭제합니다. 교체가 실패하면 새 스냅샷도
`.hamlog-restore.*`에 남기므로 오류 메시지의 경로를 확인할 수 있습니다. 서버와 디스크가 강제로 종료되어
자동 복구가 실행되지 않았다면, 서버를 중지한 상태에서 보존된 두 디렉터리를 확인하여 수동 복구합니다.

이 백업은 동일 호스트의 배포·데이터 손상 복구용입니다. 호스트 장애에 대비하려면
`$HOME/hamlog-backups`를 별도의 암호화된 오브젝트 스토리지나 백업 서버로 동기화해야 합니다.

저장소는 특정 외부 공급자로 데이터를 보내지 않습니다. 오프사이트 저장소와 자격 증명을 선택한 뒤,
운영 서버에 아래 계약을 따르는 실행 파일을 설치하고 `/etc/hamlog/deploy.env`의
`HAMLOG_BACKUP_HOOK`에 그 **절대 경로**를 지정할 수 있습니다.

```text
backup-hook /absolute/path/hamlog-....tar.gz /absolute/path/hamlog-....tar.gz.sha256
```

훅은 업로드와 원격 체크섬 확인까지 성공했을 때 0을 반환해야 합니다. 설정된 훅이 없으면 외부 전송은
일어나지 않으며, 훅이 실패하면 로컬 백업은 보존되지만 해당 백업·배포 작업은 실패 처리됩니다.

## Branch Protection

GitHub의 `main`은 PR을 통해 변경합니다. 병합하려면 GitHub Actions의 `quality`와
`build-and-push` 검사를 통과해야 합니다. 강제 푸시와 브랜치 삭제도 금지합니다.
