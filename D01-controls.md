# D01 · Cosmo 기존 제품 화면의 조작 대상

기준 소스는 커밋 `650f3b0`의 `app/static/` 직속 HTML 11개, JS 1개, MJS 23개다. 파일명과 본문의 합산 SHA-256은 `b4aa1651f69ee0b09b4d7aeb65b7a6c2f0f7ce5fcaed8c4c2a0dac3e4626de6e`이다. 파일 위치는 모두 해당 디렉터리를 기준으로 한다.

정적 마크업의 후보는 **191개**다. 여기에는 폼 입력, 그룹 펼치기, 조건부 항목, 키보드 포커스 영역도 들어 있다. 공통 내비게이션 템플릿과 데이터에 따라 반복되는 컨트롤은 별도로 집계한다. 이 문서의 목록은 소스 추적 결과이며, 이 조사에서 실제 브라우저 조작·성공·실패로 기록한 건수는 0이다. 다른 실측 증거와 결합할 때 화면·조건·대상을 먼저 일치시킨다.

## 화면별 범위

| 파일 | 제품 화면과 보조 경로 | 정적 수 | 직접 불러오는 동작 파일 |
|---|---|---:|---|
| `index.html` | ① 잠금 / ③ 자료 추가 (동일 진입점) | 28 |  `navigation.js`,  `settings.mjs` |
| `home.html` | ② 오늘의 궤도 | 9 |  `navigation.js`,  `home.mjs` |
| `search.html` | ④ 검색 | 44 |  `navigation.js`,  `search.mjs` |
| `evidence.html` | ⑤ 원문 근거 | 42 |  `navigation.js`,  `evidence.mjs` |
| `space.html` | ⑥ 자료 지도 | 29 |  `navigation.js`,  `three.min.js`,  `space.mjs` |
| `brief.html` | ⑦ Lens | 9 |  `navigation.js`,  `analysis-state.mjs`,  `planner.mjs` |
| `calendar.html` | ⑧ 일정 | 7 |  `navigation.js`,  `planner.mjs` |
| `retention.html` | ⑨ 보관·휴지통 | 6 |  `navigation.js`,  `retention.mjs` |
| `settings.html` | ⑩ 설정 | 7 |  `navigation.js`,  `settings-overview.mjs` |
| `demo.html` | 보조 · 격리 시연 | 8 |  `navigation.js`,  `three.min.js`,  `demo.mjs` |
| `subscription-callback.html` | 보조 · 구독 인증 응답 | 2 |  `subscription-callback.mjs` |

D01 기준 제품에서 세션 확인/해제 후 기존 `#collection`이 표시된다. 승인된 목표인 ② 홈 첫 진입 및 홈에서 자료 추가에 쉽게 접근하는 동선은 변경 후 별도로 검증한다. 시연 화면은 분리해 추적한다.

## 정적 요소 목록

파일명과 L번호는 소스 위치다. 같은 줄에 여러 컨트롤이 있으면 CSS 선택자로 특정한다. 보호 화면의 조회와 쓰기는 소유자 세션 및 실제 서버 응답에 따른다. “숨김 해제”는 초기 HTML 속성이며 실제 노출 조건은 동작표에 보충했다. 선택 메뉴의 개별 선택지는 해당 select의 값 조합으로 시험한다. 각 행의 기대값은 검증 예정 항목이다.

### ① 잠금 / ③ 자료 추가 (동일 진입점) · `index.html` (28개)

| 줄 | 조작 대상 | CSS 선택자 | 시작 조건 | 기대 효과 |
|---:|---|---|---|---|
| L4 | 자료 추가 영역 | `#collection` | 숨김 해제(collection) | 드롭·붙여넣기 대상으로 사용할 수 있다. 파일·이미지·텍스트 추가에 따라 로컬 자료가 생성될 수 있다. |
| L9 | 파일 선택 | `#files` | 숨김 해제(collection) | 선택한 파일/폴더를 실제 수집 요청으로 전송한다. 기존 버전 선택 시 한 파일 제한을 확인한다. |
| L10 | 폴더 선택 | `#folder` | 숨김 해제(collection) | 선택한 파일/폴더를 실제 수집 요청으로 전송한다. 기존 버전 선택 시 한 파일 제한을 확인한다. |
| L12 | 저장 방식 | `#previous` | 숨김 해제(collection) | 다음 자료 수집의 대상 버전/로컬 제안 추출 허용값을 바꾼다. |
| L13 | 처리 후 이 자료에서 로컬 비서 제안 찾기 | `#planner-permit` | 숨김 해제(collection) | 다음 자료 수집의 대상 버전/로컬 제안 추출 허용값을 바꾼다. |
| L17 | 텍스트 입력 메모·붙여넣기 | `#collection > div > div:nth-of-type(2) > details:nth-of-type(1) > summary` | 숨김 해제(collection) | 접기/펼치기로 내부 도구 또는 내용을 표시한다. |
| L18 | 제목 (선택) | `#note-title` | 숨김 해제(collection) · 펼침(텍스트 입력 메모·붙여) | 저장 전 입력만 변경한다. |
| L19 | 본문 | `#note-body` | 숨김 해제(collection) · 펼침(텍스트 입력 메모·붙여) | 저장 전 입력만 변경한다. |
| L20 | 텍스트 저장 | `#note > div:nth-of-type(3) > button` | 숨김 해제(collection) · 펼침(텍스트 입력 메모·붙여) | 메모를 실제 자료로 저장한다. |
| L21 | 공개 URL | `#url-panel > summary` | 숨김 해제(collection) | 접기/펼치기로 내부 도구 또는 내용을 표시한다. |
| L22 | 수집할 주소 | `#public-url` | 숨김 해제(collection) · 펼침(url-panel) | 주소 입력. VTT/SRT 조건에서 자막 권리 확인값을 재설정하고 노출한다. |
| L22 | 이 자막을 수집할 권리와 접근 권한이 있습니다. | `#caption-rights` | 숨김 해제(collection) · 펼침(url-panel) · 숨김 해제(caption-confirm) | 해당 자막 URL 수집에 대한 사용자 확인을 표시한다. |
| L22 | 링크와 공개 본문 수집 | `#url-form > div:nth-of-type(2) > button` | 숨김 해제(collection) · 펼침(url-panel) | 유효한 공개 URL 수집과 사본 생성을 요청한다. |
| L24 | 보관 자료와 처리 상태 저장·추출·검색·AI·지도 | `#history > summary` | 숨김 해제(collection) | 열 때 수집·처리 이력을 조회한다. |
| L25 | 상태 새로고침 | `#reload-history` | 숨김 해제(collection) · 펼침(history) | 수집 및 처리 상태를 다시 읽는다. |
| L26 | ChatGPT 구독 연결 AI 전송은 차단 상태 유지 | `#subscription > summary` | 숨김 해제(collection) | 구독 상태와 연결/해제 조작을 표시한다. |
| L27 | ChatGPT로 연결 | `#subscription-start` | 숨김 해제(collection) · 펼침(subscription) | 구독 연결 절차를 시작한다. 외부 계정 연결 화면이 열릴 수 있다. |
| L28 | 연결 해제 | `#subscription-disconnect` | 숨김 해제(collection) · 펼침(subscription) · 숨김 해제(subscription-disconnect) | 현재 구독 연결을 해제한다. |
| L31 | 비밀번호 | `#owner-password` | 화면 진입 | 세션 해제/설정 폼 입력. 값과 쿠키는 증거에서 가린다. |
| L31 | 비밀번호 보기 | `#show-password` | 화면 진입 | 현재 비밀번호 입력의 표시 여부만 바꾼다. |
| L31 | 잠금 해제 | `#unlock > button:nth-of-type(2)` | 화면 진입 | 인증을 요청하고 세션 및 노출 화면을 확인한다. |
| L32 | 최초 등록 처음 한 번만 | `#registration > summary` | 화면 진입 | 접기/펼치기로 내부 도구 또는 내용을 표시한다. |
| L32 | CLI 일회 코드 | `#setup > label:nth-of-type(1) > input` | 펼침(registration) | 최초 등록 전 입력을 변경한다. 민감 값은 기록에서 가린다. |
| L32 | 새 비밀번호 (12자 이상) | `#setup > label:nth-of-type(2) > input` | 펼침(registration) | 최초 등록 전 입력을 변경한다. 민감 값은 기록에서 가린다. |
| L32 | 비밀번호 확인 | `#confirm-password` | 펼침(registration) | 세션 해제/설정 폼 입력. 값과 쿠키는 증거에서 가린다. |
| L32 | 등록 | `#setup > button` | 펼침(registration) | 일회 코드·비밀번호 조건을 검증하고 최초 소유자를 등록한다. |
| L33 | 준비 상태 확인 | `#status` | 화면 진입 | 준비 상태를 읽는다. |
| L33 | 잠그기 | `#lock` | 화면 진입 | 소유자 세션을 잠그고 보호 내용을 숨긴다. |

### ② 오늘의 궤도 · `home.html` (9개)

| 줄 | 조작 대상 | CSS 선택자 | 시작 조건 | 기대 효과 |
|---:|---|---|---|---|
| L5 | 찾기 | `body > div > main > header > div:nth-of-type(2) > a:nth-of-type(1)` | 화면 진입 | 목적지 `/static/search.html`로 이동한다. |
| L5 | 넣기 | `body > div > main > header > div:nth-of-type(2) > a:nth-of-type(2)` | 화면 진입 | 목적지 `/`로 이동한다. |
| L6 | 다시 시도 | `#retry-home` | 숨김 해제(retry-home) | 실패한 홈 데이터를 다시 조회한다. |
| L8 | 일정에서 보기 | `#deadline-calendar` | 숨김 해제(overview) | 가장 가까운 마감 날짜가 있으면 그 날짜의 일정으로 이동한다. |
| L9 | Lens 비서에서 검토 | `#review-link` | 숨김 해제(overview) | 홈 집계와 연결된 Lens 검토 화면으로 이동한다. |
| L10 | 일정 열기 | `#overview > div:nth-of-type(1) > section:nth-of-type(3) > div:nth-of-type(2) > a` | 숨김 해제(overview) | 목적지 `/static/calendar.html`로 이동한다. |
| L11 | 일정에서 날짜 정하기 | `#overview > div:nth-of-type(1) > section:nth-of-type(4) > div:nth-of-type(2) > a` | 숨김 해제(overview) | 목적지 `/static/calendar.html#undated-section`로 이동한다. |
| L14 | 지도에서 보기 | `#overview > div:nth-of-type(2) > section:nth-of-type(1) > div > a` | 숨김 해제(overview) | 목적지 `/static/space.html?scope=all`로 이동한다. |
| L15 | 지도 열기 | `#overview > div:nth-of-type(2) > section:nth-of-type(2) > div > a` | 숨김 해제(overview) | 목적지 `/static/space.html`로 이동한다. |

### ④ 검색 · `search.html` (44개)

| 줄 | 조작 대상 | CSS 선택자 | 시작 조건 | 기대 효과 |
|---:|---|---|---|---|
| L7 | 검색어 | `#q` | 화면 진입 | 입력 또는 빠른 기간을 반영해 실제 로컬 조회를 다시 실행한다. |
| L7 | 검색 | `#find > div > button:nth-of-type(1)` | 화면 진입 | 입력 조건으로 실제 로컬 검색을 실행한다. |
| L7 | WPA2 검색 | `#sample` | 화면 진입 | WPA2를 입력해 실제 로컬 검색을 요청한다. |
| L8 | 검색 범위와 기간 형식·출처·상태·분류·기간 | `#find > details > summary` | 화면 진입 | 접기/펼치기로 내부 도구 또는 내용을 표시한다. |
| L9 | 형식 | `#find > details > div:nth-of-type(1) > label:nth-of-type(1) > input` | 펼침(검색 범위와 기간 형식) | 검색 조건 변경 후 로컬 조회를 갱신한다. |
| L10 | 출처 | `#find > details > div:nth-of-type(1) > label:nth-of-type(2) > select` | 펼침(검색 범위와 기간 형식) | 검색 조건 변경 후 로컬 조회를 갱신한다. |
| L11 | 처리 상태 | `#find > details > div:nth-of-type(1) > label:nth-of-type(3) > select` | 펼침(검색 범위와 기간 형식) | 검색 조건 변경 후 로컬 조회를 갱신한다. |
| L12 | 태그·분류 | `#find > details > div:nth-of-type(1) > label:nth-of-type(4) > input` | 펼침(검색 범위와 기간 형식) | 검색 조건 변경 후 로컬 조회를 갱신한다. |
| L12 | 묶음 | `#find > details > div:nth-of-type(1) > label:nth-of-type(5) > input` | 펼침(검색 범위와 기간 형식) | 검색 조건 변경 후 로컬 조회를 갱신한다. |
| L12 | 분류 축 | `#find > details > div:nth-of-type(1) > label:nth-of-type(6) > select` | 펼침(검색 범위와 기간 형식) | 검색 조건 변경 후 로컬 조회를 갱신한다. |
| L12 | 분류값 | `#find > details > div:nth-of-type(1) > label:nth-of-type(7) > input` | 펼침(검색 범위와 기간 형식) | 검색 조건 변경 후 로컬 조회를 갱신한다. |
| L12 | 미분류만 | `#find > details > div:nth-of-type(1) > label:nth-of-type(8) > input` | 펼침(검색 범위와 기간 형식) | 검색 조건 변경 후 로컬 조회를 갱신한다. |
| L13 | 내 정답·오답 기록 반영 | `#find > details > div:nth-of-type(1) > label:nth-of-type(9) > input` | 펼침(검색 범위와 기간 형식) | 검색 조건 변경 후 로컬 조회를 갱신한다. |
| L13 | 자료 ID | `#find > details > div:nth-of-type(1) > label:nth-of-type(10) > input` | 펼침(검색 범위와 기간 형식) | 검색 조건 변경 후 로컬 조회를 갱신한다. |
| L13 | 과거 버전 포함 | `#find > details > div:nth-of-type(1) > label:nth-of-type(11) > input` | 펼침(검색 범위와 기간 형식) | 검색 조건 변경 후 로컬 조회를 갱신한다. |
| L13 | 생성 정리문 포함 | `#find > details > div:nth-of-type(1) > label:nth-of-type(12) > input` | 펼침(검색 범위와 기간 형식) | 검색 조건 변경 후 로컬 조회를 갱신한다. |
| L14 | 날짜 기준 | `#find > details > div:nth-of-type(1) > label:nth-of-type(13) > select` | 펼침(검색 범위와 기간 형식) | 검색 조건 변경 후 로컬 조회를 갱신한다. |
| L15 | 빠른 기간 | `#period` | 펼침(검색 범위와 기간 형식) | 입력 또는 빠른 기간을 반영해 실제 로컬 조회를 다시 실행한다. |
| L16 | 시작일 | `#find > details > div:nth-of-type(1) > label:nth-of-type(15) > input` | 펼침(검색 범위와 기간 형식) | 검색 조건 변경 후 로컬 조회를 갱신한다. |
| L16 | 종료일 | `#find > details > div:nth-of-type(1) > label:nth-of-type(16) > input` | 펼침(검색 범위와 기간 형식) | 검색 조건 변경 후 로컬 조회를 갱신한다. |
| L17 | 검색 조건 초기화 | `#find > details > div:nth-of-type(2) > button` | 펼침(검색 범위와 기간 형식) | 기본 조건으로 초기화하고 로컬 검색을 갱신한다. |
| L18 | 필터 지우기 | `#clear-filters` | 숨김 해제(clear-filters) | 결과 없음/실패에서 조건을 초기화하거나 같은 조건으로 다시 조회한다. |
| L18 | 다시 검색 | `#retry-search` | 숨김 해제(retry-search) | 결과 없음/실패에서 조건을 초기화하거나 같은 조건으로 다시 조회한다. |
| L19 | 의미가 유사한 후보 AI 추정이 아닌 로컬 유사도 | `#related > summary` | 화면 진입 | 접기/펼치기로 내부 도구 또는 내용을 표시한다. |
| L20 | 결과로 돌아가기 | `#return-list` | 숨김 해제(preview) | 결과 목록 포커스·스크롤을 복원한다. |
| L21 | 원문 열기 | `#open` | 숨김 해제(preview) | 선택 결과의 파일·링크 사본 또는 해당 문서의 지도로 이동한다. |
| L21 | 자료 지도에서 보기 | `#open-map` | 숨김 해제(preview) · 숨김 해제(open-map) | 선택 결과의 파일·링크 사본 또는 해당 문서의 지도로 이동한다. |
| L21 | 오답 표시 | `#wrong` | 숨김 해제(preview) | 현재 검색어·자료의 오답/정답/보정 철회를 저장하고 조회를 갱신한다. |
| L21 | 정답 지정 | `#correct` | 숨김 해제(preview) | 현재 검색어·자료의 오답/정답/보정 철회를 저장하고 조회를 갱신한다. |
| L21 | 이 자료의 검색 보정 해제 | `#undo` | 숨김 해제(preview) | 현재 검색어·자료의 오답/정답/보정 철회를 저장하고 조회를 갱신한다. |
| L22 | 근거 AI 질문·전송 설정 전송 전 자료·세대를 직접 고릅니다 | `#analysis > summary` | 화면 진입 | 접기/펼치기로 내부 도구 또는 내용을 표시한다. |
| L23 | 전송 검토할 자료·세대 | `#sources` | 펼침(analysis) | 전송 후보 세대를 선택·추가·비운다. 선택이 바뀌면 이미지 포함값을 해제한다. |
| L24 | 미리보기 자료 추가 | `#add-source` | 펼침(analysis) | 전송 후보 세대를 선택·추가·비운다. 선택이 바뀌면 이미지 포함값을 해제한다. |
| L24 | 선택 비우기 | `#clear-sources` | 펼침(analysis) | 전송 후보 세대를 선택·추가·비운다. 선택이 바뀌면 이미지 포함값을 해제한다. |
| L25 | 부분 요약 블록 번호 | `#range` | 펼침(analysis) | 이번 AI 요청의 범위·이미지 포함·질문을 설정한다. |
| L25 | 이번 요청에 선택한 이미지 원본 전체 포함 | `#send-image` | 펼침(analysis) | 이번 AI 요청의 범위·이미지 포함·질문을 설정한다. |
| L25 | 질문 | `#question` | 펼침(analysis) | 이번 AI 요청의 범위·이미지 포함·질문을 설정한다. |
| L25 | 선택 자료에 질문 | `#ask` | 펼침(analysis) | 선택한 버전·세대, 권한, 비용 정책을 적용해 해당 요청을 처리한다. 외부 호출 여부는 서버 기록으로 따로 검증한다. |
| L26 | 선택 자료 요약 | `#summary` | 펼침(analysis) | 선택한 버전·세대, 권한, 비용 정책을 적용해 해당 요청을 처리한다. 외부 호출 여부는 서버 기록으로 따로 검증한다. |
| L26 | 선택 자료 분류 | `#classify` | 펼침(analysis) | 선택한 버전·세대, 권한, 비용 정책을 적용해 해당 요청을 처리한다. 외부 호출 여부는 서버 기록으로 따로 검증한다. |
| L27 | 연결 해제·권한 철회 | `#disconnect` | 펼침(analysis) | AI 연결/권한 철회, 일시 정지 또는 수동 재개 상태 변경을 요청한다. |
| L27 | AI 일시 정지 | `#pause` | 펼침(analysis) | AI 연결/권한 철회, 일시 정지 또는 수동 재개 상태 변경을 요청한다. |
| L27 | 수동 재개 | `#resume` | 펼침(analysis) | AI 연결/권한 철회, 일시 정지 또는 수동 재개 상태 변경을 요청한다. |
| L28 | 답변 이력 | `#history-toggle > summary` | 화면 진입 | 열 때 실제 AI 답변 이력을 조회한다. |

### ⑤ 원문 근거 · `evidence.html` (42개)

| 줄 | 조작 대상 | CSS 선택자 | 시작 조건 | 기대 효과 |
|---:|---|---|---|---|
| L5 | 자료 수집으로 돌아가기 | `body > div > main > header > div:nth-of-type(2) > span > a:nth-of-type(1)` | 화면 진입 | 목적지 `/`로 이동한다. |
| L5 | 검색으로 돌아가기 | `#back-search` | 화면 진입 | 진입 경로에 맞춰 검색·검토 등 전 화면 컨텍스트로 돌아간다. |
| L7 | 원본 다운로드 | `#original` | 숨김 해제(original) | 버전별 원본을 내려받는다. |
| L9 | 요약·관계·제안 | `#doc-context > summary` | 화면 진입 | 열 때 문서 요약·인용·관계를 조회한다. |
| L11 | 자료 설명과 사용자 편집 | `body > div > main > div > div > details:nth-of-type(2) > summary` | 화면 진입 | 접기/펼치기로 내부 도구 또는 내용을 표시한다. |
| L12 | 제목 | `#edit > label:nth-of-type(1) > input` | 펼침(자료 설명과 사용자 편) | 현재 문서의 편집 초안을 바꾼다. |
| L13 | 태그 | `#edit > label:nth-of-type(2) > input` | 펼침(자료 설명과 사용자 편) | 현재 문서의 편집 초안을 바꾼다. |
| L13 | 분류 | `#edit > label:nth-of-type(3) > input` | 펼침(자료 설명과 사용자 편) | 현재 문서의 편집 초안을 바꾼다. |
| L14 | 문서 종류 | `#edit > label:nth-of-type(4) > input` | 펼침(자료 설명과 사용자 편) | 현재 문서의 편집 초안을 바꾼다. |
| L14 | 주제 | `#edit > label:nth-of-type(5) > input` | 펼침(자료 설명과 사용자 편) | 현재 문서의 편집 초안을 바꾼다. |
| L14 | 수업 | `#edit > label:nth-of-type(6) > input` | 펼침(자료 설명과 사용자 편) | 현재 문서의 편집 초안을 바꾼다. |
| L14 | 프로젝트 | `#edit > label:nth-of-type(7) > input` | 펼침(자료 설명과 사용자 편) | 현재 문서의 편집 초안을 바꾼다. |
| L14 | 묶음 | `#edit > label:nth-of-type(8) > input` | 펼침(자료 설명과 사용자 편) | 현재 문서의 편집 초안을 바꾼다. |
| L14 | 제외 관계 | `#edit > label:nth-of-type(9) > input` | 펼침(자료 설명과 사용자 편) | 현재 문서의 편집 초안을 바꾼다. |
| L15 | 문서일 | `#edit > label:nth-of-type(10) > input` | 펼침(자료 설명과 사용자 편) | 현재 문서의 편집 초안을 바꾼다. |
| L15 | 메모 | `#edit > label:nth-of-type(11) > textarea` | 펼침(자료 설명과 사용자 편) | 현재 문서의 편집 초안을 바꾼다. |
| L16 | 사용자 요약 | `#edit > label:nth-of-type(12) > textarea` | 펼침(자료 설명과 사용자 편) | 현재 문서의 편집 초안을 바꾼다. |
| L16 | OCR 보정 | `#edit > label:nth-of-type(13) > textarea` | 펼침(자료 설명과 사용자 편) | 현재 문서의 편집 초안을 바꾼다. |
| L17 | 편집 저장 | `#edit > div > button:nth-of-type(1)` | 펼침(자료 설명과 사용자 편) | 문서 수정 내용을 리비전과 함께 저장한다. |
| L17 | 직전 값 복원 | `#undo` | 펼침(자료 설명과 사용자 편) | 직전 값 복원 요청 / 최신 편집 조회. 버튼명에 대응한다. |
| L17 | 최신 편집 열기 | `#reload-edit` | 펼침(자료 설명과 사용자 편) | 직전 값 복원 요청 / 최신 편집 조회. 버튼명에 대응한다. |
| L18 | 적용 범위 | `#rule > label:nth-of-type(1) > select` | 펼침(자료 설명과 사용자 편) | 규칙 저장 전 적용 조건을 바꾼다. |
| L19 | 대상 분류 | `#rule > label:nth-of-type(2) > input` | 펼침(자료 설명과 사용자 편) | 규칙 저장 전 적용 조건을 바꾼다. |
| L19 | 라벨 | `#rule > label:nth-of-type(3) > input` | 펼침(자료 설명과 사용자 편) | 규칙 저장 전 적용 조건을 바꾼다. |
| L19 | 근거 | `#rule > label:nth-of-type(4) > input` | 펼침(자료 설명과 사용자 편) | 규칙 저장 전 적용 조건을 바꾼다. |
| L20 | 제외 | `#rule > label:nth-of-type(5) > input` | 펼침(자료 설명과 사용자 편) | 규칙 저장 전 적용 조건을 바꾼다. |
| L20 | 규칙 저장 | `#rule > div > button` | 펼침(자료 설명과 사용자 편) | 선택 범위에 수정 규칙을 저장한다. |
| L21 | 기존 이름 | `#merge > label:nth-of-type(1) > input` | 펼침(자료 설명과 사용자 편) | 분류 병합 전 양쪽 이름을 입력한다. |
| L21 | 통합할 이름 | `#merge > label:nth-of-type(2) > input` | 펼침(자료 설명과 사용자 편) | 분류 병합 전 양쪽 이름을 입력한다. |
| L21 | 이름 통합 | `#merge > div > button` | 펼침(자료 설명과 사용자 편) | 분류 이름 통합을 요청한다. |
| L22 | AI 전송 권한 버전별 허용·철회 | `body > div > main > div > div > details:nth-of-type(3) > summary` | 화면 진입 | 접기/펼치기로 내부 도구 또는 내용을 표시한다. |
| L23 | 목적 | `#permission > label:nth-of-type(1) > select` | 펼침(AI 전송 권한 버전별) | 허용·철회할 목적·전송물·백그라운드 범위를 지정한다. |
| L24 | 전송물 | `#permission > label:nth-of-type(2) > select` | 펼침(AI 전송 권한 버전별) | 허용·철회할 목적·전송물·백그라운드 범위를 지정한다. |
| L25 | 배경 작업 | `#permission > label:nth-of-type(3) > input` | 펼침(AI 전송 권한 버전별) | 허용·철회할 목적·전송물·백그라운드 범위를 지정한다. |
| L25 | 현재 버전 허용 | `#permission > div > button:nth-of-type(1)` | 펼침(AI 전송 권한 버전별) | 해당 버전과 세대의 선택 범위를 허용한다. |
| L25 | 철회 | `#permission > div > button:nth-of-type(2)` | 펼침(AI 전송 권한 버전별) | 해당 버전과 세대의 선택 범위를 철회한다. |
| L26 | Office 사본 편집 | `#word-copy > summary` | 숨김 해제(word-copy) | 접기/펼치기로 내부 도구 또는 내용을 표시한다. |
| L27 | 교체할 원문 | `#word-values > label:nth-of-type(1) > input` | 펼침(word-copy) · 숨김 해제(word-copy) | 사본 차이 미리보기에 사용할 치환값을 입력한다. |
| L28 | 새 값 | `#word-values > label:nth-of-type(2) > input` | 펼침(word-copy) · 숨김 해제(word-copy) | 사본 차이 미리보기에 사용할 치환값을 입력한다. |
| L29 | 차이 미리보기 | `#word-values > div > button` | 펼침(word-copy) · 숨김 해제(word-copy) | 문서 사본의 차이 미리보기를 요청한다. |
| L30 | 확인한 사본을 새 버전으로 저장 | `#word-apply` | 펼침(word-copy) · 숨김 해제(word-copy) · 활성화 후 | 미리보기로 확인한 사본을 새 버전으로 저장한다. |
| L31 | 취소 | `#word-cancel` | 펼침(word-copy) · 숨김 해제(word-copy) | 현재 차이와 입력을 지운다. |

### ⑥ 자료 지도 · `space.html` (29개)

| 줄 | 조작 대상 | CSS 선택자 | 시작 조건 | 기대 효과 |
|---:|---|---|---|---|
| L5 | 공간 검색 | `#q` | 화면 진입 | 현재 지도 검색어를 반영하거나 지운다. |
| L5 | 검색 | `#query > button:nth-of-type(1)` | 화면 진입 | 지도에서 현재 조건을 반영한다. |
| L5 | 지우기 | `#clear` | 화면 진입 | 현재 지도 검색어를 반영하거나 지운다. |
| L7 | 이전 | `#back` | 화면 진입 | 지도 이전 경로, 최상위 경로, 진행 중 이동/선택 취소를 적용한다. |
| L7 | 전체 보기 | `#home` | 화면 진입 | 지도 이전 경로, 최상위 경로, 진행 중 이동/선택 취소를 적용한다. |
| L7 | 이동 취소 | `#cancel` | 활성화 후 | 지도 이전 경로, 최상위 경로, 진행 중 이동/선택 취소를 적용한다. |
| L8 | 목록 보기 | `#display` | 화면 진입 | 목록/공간 표시를 전환하거나 카메라를 정면/깊이로 바꾼다. |
| L8 | 정면 | `#front` | 화면 진입 | 목록/공간 표시를 전환하거나 카메라를 정면/깊이로 바꾼다. |
| L8 | 깊이 보기 | `#depth` | 화면 진입 | 목록/공간 표시를 전환하거나 카메라를 정면/깊이로 바꾼다. |
| L8 | 전체 화면 | `#full` | 화면 진입 | 전체 화면 전환 또는 카메라 확대/축소를 적용한다. |
| L9 | 확대 | `#near` | 화면 진입 | 전체 화면 전환 또는 카메라 확대/축소를 적용한다. |
| L9 | 축소 | `#far` | 화면 진입 | 전체 화면 전환 또는 카메라 확대/축소를 적용한다. |
| L10 | 자료 공간. 같은 자료는 아래 목록에서도 열 수 있습니다. | `#canvas` | 화면 진입 | 포커스·자료 선택·회전·팬·휠 이동을 처리한다. 목록에서 동등 작업도 확인한다. |
| L14 | 선택 자료를 가리는 필터 해제 | `#show-selection` | 숨김 해제(show-selection) | 선택 노드가 보이게 하거나 원문/수집 사본으로 이동한다. |
| L14 | 원문 열기 | `#selection-open` | 숨김 해제(selection-open) | 선택 노드가 보이게 하거나 원문/수집 사본으로 이동한다. |
| L14 | 범위 | `#scope` | 화면 진입 | 관계 범위는 관계 데이터를 다시 읽고 유형은 표시 결과를 바꾼다. |
| L15 | 유형 | `#kind` | 화면 진입 | 관계 범위는 관계 데이터를 다시 읽고 유형은 표시 결과를 바꾼다. |
| L16 | 관계 더 보기 | `#more` | 화면 진입 | 추가 관계 20개 또는 자료 50개까지 목록에 표시한다. |
| L17 | 자료 더 보기 | `#more-docs` | 화면 진입 | 추가 관계 20개 또는 자료 50개까지 목록에 표시한다. |
| L18 | 분류와 범례 | `body > div > main > div:nth-of-type(3) > details > summary` | 화면 진입 | 접기/펼치기로 내부 도구 또는 내용을 표시한다. |
| L18 | 모두 표시 | `#reveal` | 펼침(분류와 범례) | 숨긴 분류를 다시 모두 표시한다. |
| L20 | 카메라와 표시 설정 자동 회전·자유 이동·재배치 | `#camera-tools > summary` | 화면 진입 | 접기/펼치기로 내부 도구 또는 내용을 표시한다. |
| L20 | 자동 회전 | `#rotate` | 펼침(camera-tools) | 자동 회전·이동 속도·자유 이동·정지·동작 줄이기를 반영한다. |
| L21 | 속도 | `#speed` | 펼침(camera-tools) | 자동 회전·이동 속도·자유 이동·정지·동작 줄이기를 반영한다. |
| L22 | 자유 이동 시작 | `#free` | 펼침(camera-tools) | 자동 회전·이동 속도·자유 이동·정지·동작 줄이기를 반영한다. |
| L22 | 이동 정지 | `#stop` | 펼침(camera-tools) | 자동 회전·이동 속도·자유 이동·정지·동작 줄이기를 반영한다. |
| L23 | 움직임 줄이기 | `#reduce` | 펼침(camera-tools) | 자동 회전·이동 속도·자유 이동·정지·동작 줄이기를 반영한다. |
| L24 | 전체 재배치 | `#rearrange` | 펼침(camera-tools) | 레이아웃 재배치 또는 이전 배치 복원을 서버에 요청한다. |
| L24 | 재배치 되돌리기 | `#undo` | 펼침(camera-tools) | 레이아웃 재배치 또는 이전 배치 복원을 서버에 요청한다. |

### ⑦ Lens · `brief.html` (9개)

| 줄 | 조작 대상 | CSS 선택자 | 시작 조건 | 기대 효과 |
|---:|---|---|---|---|
| L5 | 분야 | `#domain` | 화면 진입 | 표시할 분야/자료를 바꾸고 관련 카드·선택 상태를 다시 계산한다. |
| L8 | 보류·거절한 제안 | `#review-history > summary` | 숨김 해제(review-history) | 접기/펼치기로 내부 도구 또는 내용을 표시한다. |
| L10 | 자료 | `#source` | 화면 진입 | 표시할 분야/자료를 바꾸고 관련 카드·선택 상태를 다시 계산한다. |
| L10 | 선택 자료 로컬 제안 허용/철회 | `#permit` | 화면 진입 | 선택한 자료의 로컬 비서 사용 허용 상태를 뒤집어 저장한다. |
| L12 | 새 AI 분석 상태 | `body > div > main > section:nth-of-type(2) > details > summary` | 화면 진입 | 접기/펼치기로 내부 도구 또는 내용을 표시한다. |
| L12 | 분석 및 전송 설정 | `body > div > main > section:nth-of-type(2) > details > a` | 펼침(새 AI 분석 상태) | 목적지 `/static/search.html#analysis`로 이동한다. |
| L12 | 대화 분야 | `#chat-domain` | 화면 진입 | 이번 로컬 대화의 분야·질문 입력을 변경한다. |
| L12 | 질문 | `#question` | 화면 진입 | 이번 로컬 대화의 분야·질문 입력을 변경한다. |
| L12 | 질문하기 | `#chat > button` | 화면 진입 | 선택 자료와 분야에 대해 로컬 질문을 저장하고 답을 표시한다. |

### ⑧ 일정 · `calendar.html` (7개)

| 줄 | 조작 대상 | CSS 선택자 | 시작 조건 | 기대 효과 |
|---:|---|---|---|---|
| L5 | 이전 달 | `#prev` | 화면 진입 | 이전 달·다음 달 또는 서버 기준 오늘 날짜로 이동한다. |
| L5 | 오늘 | `#today` | 화면 진입 | 이전 달·다음 달 또는 서버 기준 오늘 날짜로 이동한다. |
| L5 | 다음 달 | `#next` | 화면 진입 | 이전 달·다음 달 또는 서버 기준 오늘 날짜로 이동한다. |
| L5 | 직접 추가 | `#manual` | 화면 진입 | 직접 일정 추가 모달을 연다. |
| L7 | 유형 | `#kind` | 화면 진입 | 유형·날짜 미정·미승인 제안 필터를 반영한다. |
| L8 | 날짜 미정 표시 | `#show-undated` | 화면 진입 | 유형·날짜 미정·미승인 제안 필터를 반영한다. |
| L9 | 미승인 제안 표시 | `#candidates` | 화면 진입 | 유형·날짜 미정·미승인 제안 필터를 반영한다. |

### ⑨ 보관·휴지통 · `retention.html` (6개)

| 줄 | 조작 대상 | CSS 선택자 | 시작 조건 | 기대 효과 |
|---:|---|---|---|---|
| L5 | 로컬 백업 만들기 | `#backup` | 화면 진입 | 검증된 복구점 생성을 요청하고 결과를 표시한다. |
| L5 | 원본·메모·관계 내보내기 | `body > div > main > header > div:nth-of-type(2) > a` | 화면 진입 | 전체 자료를 내보내기 파일로 내려받는다. |
| L8 | 상태 새로고침 | `#refresh` | 화면 진입 | 현재 자료·휴지통·삭제 작업 목록을 다시 읽는다. |
| L9 | 격리 시연 프로필 | `body > div > main > section:nth-of-type(2) > div > a` | 화면 진입 | 목적지 `/static/demo.html`로 이동한다. |
| L10 | 취소 | `#review > form > button:nth-of-type(1)` | 대화상자 열림 | 확인창을 닫고 취소한다. |
| L10 | 영구 삭제 | `#review > form > button:nth-of-type(2)` | 대화상자 열림 | 대상과 영향 확인 후 영구 삭제 작업을 접수한다. |

### ⑩ 설정 · `settings.html` (7개)

| 줄 | 조작 대상 | CSS 선택자 | 시작 조건 | 기대 효과 |
|---:|---|---|---|---|
| L7 | 자료 추가 화면 | `body > div > main > section > ul > li:nth-of-type(1) > a` | 화면 진입 | 목적지 `/`로 이동한다. |
| L7 | 구독 연결 | `body > div > main > section > ul > li:nth-of-type(2) > a` | 화면 진입 | 목적지 `/#subscription`로 이동한다. |
| L7 | 문서별 전송 권한 열기 | `#document-permissions > summary` | 화면 진입 | 열 때 권한을 설정할 수 있는 자료를 조회한다. |
| L7 | 검색 화면 AI 설정 | `body > div > main > section > ul > li:nth-of-type(4) > a` | 화면 진입 | 목적지 `/static/search.html#analysis`로 이동한다. |
| L9 | 보관 관리 열기 | `body > div > main > div > section:nth-of-type(1) > div > a` | 화면 진입 | 목적지 `/static/retention.html`로 이동한다. |
| L10 | 자료 지도 열기 | `body > div > main > div > section:nth-of-type(2) > div > a` | 화면 진입 | 목적지 `/static/space.html`로 이동한다. |
| L11 | 격리 시연 열기 | `body > div > main > div > section:nth-of-type(3) > div > a` | 화면 진입 | 목적지 `/static/demo.html`로 이동한다. |

### 보조 · 격리 시연 · `demo.html` (8개)

| 줄 | 조작 대상 | CSS 선택자 | 시작 조건 | 기대 효과 |
|---:|---|---|---|---|
| L5 | 자료함으로 | `body > div > main > header > div:nth-of-type(2) > span > a` | 화면 진입 | 목적지 `/`로 이동한다. |
| L6 | 예시 3건 넣기 | `#sample` | 화면 진입 | 격리 시연 상태를 변경하고 합성 화면을 다시 그린다. |
| L7 | 규칙 기반 모의 AI | `#ai` | 화면 진입 | 격리 시연 상태를 변경하고 합성 화면을 다시 그린다. |
| L7 | 모의 3D 실패 | `#failure` | 화면 진입 | 격리 시연 상태를 변경하고 합성 화면을 다시 그린다. |
| L8 | 지도 시험 점 | `#points` | 화면 진입 | 격리 시연 상태를 변경하고 합성 화면을 다시 그린다. |
| L10 | 시연 자료 초기화 | `#reset` | 화면 진입 | 시연 초기화 확인 대화상자를 연다. |
| L11 | 취소 | `#confirm > form > button:nth-of-type(1)` | 대화상자 열림 | 대화상자 선택에 따라 시연 상태 초기화를 확정하거나 취소한다. |
| L11 | 초기화 | `#confirm > form > button:nth-of-type(2)` | 대화상자 열림 | 대화상자 선택에 따라 시연 상태 초기화를 확정하거나 취소한다. |

### 보조 · 구독 인증 응답 · `subscription-callback.html` (2개)

| 줄 | 조작 대상 | CSS 선택자 | 시작 조건 | 기대 효과 |
|---:|---|---|---|---|
| L1 | 설정으로 돌아가기 | `body > main > section > div > a:nth-of-type(1)` | 화면 진입 | 목적지 `/static/settings.html`로 이동한다. |
| L1 | 다시 연결 | `#retry` | 숨김 해제(retry) | 목적지 `/#subscription`로 이동한다. |

## 공통 내비게이션

`navigation.js:L4`의 공통 템플릿을 기준으로 한다. 현재 메뉴 표시·소유자 상태·잠금 처리는 L5–66에서 적용한다. HTML에서 해당 스크립트를 가져오는 화면만 대상이며, 공개 화면의 세션 도구는 제거/숨김 처리한다. 루트 경로의 잠금 버튼은 페이지 본문에 있다.

| 공통 대상 | 템플릿 기준 선택자 | 연결/효과 |
|---|---|---|
| Cosmo 오늘의 궤도 | `#intake-nav > a:nth-of-type(1)` | /static/home.html |
| 오늘의 궤도 | `#intake-nav > a:nth-of-type(2)` | /static/home.html |
| 자료 추가 | `#intake-nav > a:nth-of-type(3)` | / |
| 자료 검색 | `#intake-nav > a:nth-of-type(4)` | /static/search.html |
| 자료 지도 | `#intake-nav > a:nth-of-type(5)` | /static/space.html |
| Lens 비서 (개인비서) | `#intake-nav > a:nth-of-type(6)` | /static/brief.html |
| 일정 | `#intake-nav > a:nth-of-type(7)` | /static/calendar.html |
| 보관 관리 | `#intake-nav > a:nth-of-type(8)` | /static/retention.html |
| 설정 | `#intake-nav > a:nth-of-type(9)` | /static/settings.html |
| Lens 상태 확인 | `#rail-lens` | /static/settings.html |
| 잠그기 | `#lock` | 잠금 상태로 이동 |

## 실행 상태에 따라 추가되거나 목적지가 바뀌는 조작

반복 행은 값이 다른 같은 템플릿을 묶었다. 실측에서는 각 행마다 현재 버전·세대·리비전·선택 상태를 구별한다. 아래의 행 개수는 브라우저에 나타나는 버튼 개수가 아니다. 정적 표에 있는 컨트롤의 조건 분기도 여기에 보충했다.

| 화면 / 소스 위치 | 요소 또는 반복 단위 | 조건과 기대 효과 |
|---|---|---|
| 자료 추가 · `collect.mjs:L31–74` | `#collected` 파일마다 전송 중단, 원본 링크, 이 파일 다시 저장 | 전송 중에는 중단, 성공하면 해당 원본과 Lens 처리 상태, 실패하면 같은 파일 재저장. 연속 조작 시 브라우저 취소와 서버에 이미 반영된 상태를 각각 조회한다. |
| 자료 추가 · `collect.mjs:L75–95,L226–232`, `intake.mjs:L1–36` | 파일/폴더 선택, 드롭·붙여넣기, 메모 저장 | 여러 파일·빈 폴더·새 버전에 복수 파일 선택·입력창 안/밖의 붙여넣기 구분. 원본 파일, 상대 경로와 버전 연결을 확인한다. |
| 자료 추가 · `collect.mjs:L96–132` | `#collected` URL마다 본문 다시 수집, 링크 보충 텍스트, 보충 텍스트 저장, 저장 당시 사본 | URL 등록 후 기존 ID로 재수집·보충 메모 저장. 자막 권리는 동일 주소에 적용. 성공 회차의 사본 링크만 노출한다. |
| 자료 추가 · `collect.mjs:L139–201` | `#history-list` 자료마다 원본·대기 제안 링크, 버전 선택 옵션, 추출 취소/재시도, 취소하고 휴지통으로, 추출 세대 원문 | 대기/진행에서 취소, 실패/부분/취소/미지원에서 재시도. 원본까지 옮기는 조작은 확인창의 취소·확정을 각각 확인한다. 대기 제안 수와 보관 세대가 링크 목적지와 일치해야 한다. |
| 자료 추가 · `collect.mjs:L204–225` | 이력의 링크마다 사본 열기, 열린 이력 갱신 | 사본 리비전이 있고 오류 없는 링크에서만 해당 사본을 연다. 새로고침·재진입 후 최신 상태를 표시한다. |
| 공통 검토 · `review-context.mjs:L3–16,L20–49` | `#document-proposals`, `#preview-proposals`, 업로드 결과의 대기 N건 검토 / 대기 수 다시 확인 | 대기 있는 자료·세대는 해당 범위의 Lens로 이동한다. 업로드 처리 중에는 다시 조회하고 조회에 실패하면 눌러 복구한다. 대기 0건·꺼짐·확인 불가는 별도 상태다. |
| 잠금/계정 · `settings.mjs:L5–17,L32–82,L84–106` | 설정·잠금 해제·잠그기·표시 전환·구독 연결/해제 | 등록·로그인 폼 중 해당 조건을 선택하고, 비밀번호 불일치·잠금·재진입을 확인한다. 실제 계정 연결 변경과 외부 전송 허용은 각각 별도 상태다. |
| 홈 · `home.mjs:L12–29,L41–61,L85–91` | 마감·날짜 미정 내 근거마다 링크, 오류 카드마다 “다시 시도”, 전체 재시도 | 버전·세대·블록으로 열기. 카드 단위 오류와 홈 전체 오류에서 복구. 잠금·다른 페이지 갱신 뒤 오래된 제목이나 개수가 남는지 확인한다. |
| 검색 · `search.mjs:L32–83` | `#exact button[data-key]`, `#similar button[data-key]`, 선택한 결과의 원문·지도 | 결과 행마다 선택·미리보기를 확인한다. 파일은 원문, 링크는 저장 사본, 문서 ID가 있으면 지도로 연결한다. 유사/정확 목록 구분과 좁은 화면의 돌아가기를 확인한다. |
| 검색 · `search.mjs:L132–160,L218–231` | 기간/필터/초기화/다시 검색, 정답·오답·보정 철회 | 입력은 200ms 후 로컬 조회, 제출은 즉시 조회. 결과 없음·조회 실패·이전 페이지 복귀·서로 다른 자료 선택과 서버 피드백 반영을 구별한다. |
| 검색 · `search.mjs:L147–189` | 자료 선택 옵션 / 질문·부분 요약·분류 / 정지·재개·해제 | 실제 파일 및 세대를 기준으로 선택·중복 추가·비우기. 이미지 포함은 1회 선택이며 범위·복수 자료와의 조합을 검증한다. 전송 여부는 기존 정책·사용자 권한과 대조한다. |
| 검색 · `search.mjs:L197–218` | `#answers` 답변마다 인용 링크와 비교표·요약·정리문 새 자료로 저장 | 실제 답변이 있는 이력만 인용·저장 제공. 저장 후 해당 파생 자료와 원래 버전/블록 연결을 검증한다. 권한 철회·삭제 시 표시도 별도로 확인한다. |
| 원문 · `evidence.mjs:L9–37,L40–50,L90–104` | `#back-search`, `#original`, `#blocks a`, `#page-index a` | 검색·지도·Lens·일정 및 검토 새 탭에서 돌아오기. 세대 0, 잘못된 ID, 페이지/블록 앵커를 구별한다. 원본 다운로드는 보관 버전에 연결한다. |
| 원문 · `evidence.mjs:L53–86` | 내부 원본 내려받기 / 별도 자료로 수집 / 원문 영역 열기 | 첨부·수집가능 메타가 있을 때만 다운로드. 내부 항목 이름 조건에 맞으면 새 수집, 좌표 영역이 있을 때 강조 이미지 표시. 실패 후 재시도와 중복 수집을 확인한다. |
| 원문 · `editor.mjs:L17–44,L45–66` | 편집 저장·복원·규칙·분류 통합·허용/철회 및 `#doc-summaries a`, `#doc-relations a` | 변경 시 해당 리비전·버전·세대·목적을 확인한다. 실제 요약 인용은 블록, 실제 관계는 근거 또는 원본으로 이동한다. |
| 원문 · `evidence.mjs:L37`, `word-editor.mjs:L4–44` | Office 사본 변경 전·후값, 미리보기, 취소, 새 버전으로 저장 | DOCX/PPTX/XLSX에서만 노출. 입력을 바꾸면 예전 후보 무효. 반영 중 중복 제출 방지, 성공 시 기존 원본 보존·새 버전 1건을 확인한다. |
| 지도 · `space.mjs:L27–39` | `#crumbs button`, `#groups button`, `#legend input` | 분류 경로 깊이·범례별 반복. 클릭한 경로만 표시하거나 분류 가시성을 바꾸며 현재 조건·목록과 일치해야 한다. |
| 지도 · `space.mjs:L46–70,L82–92` | `#docs` 행마다 열기/공간에서 선택, `#selection-open`, `#edges` 관계 선택/근거 열기 | 자료 또는 관계 선택이 목록·패널·공간에 반영되고 저장된 원문/링크 회차로 이동한다. 블록 없는 관계는 근거 링크가 없다. |
| 지도 · `space.mjs:L131–174,L181–205,L209–221`, `space-scene.mjs` | 방향 6개(`#directions button`), 캔버스 포인터·휠, 키보드 W/A/S/D/Q/E·Shift·Esc, 표시/정면/깊이/전체화면/동작 감소/배치 복원 | 자유 이동·회전·정지, 포인터와 키보드 포커스 전환. WebGL 실패 시 목록 대체. 표시·동작 감소 환경설정과 서버에 저장한 지도 배치를 구별한다. |
| Lens/일정 · `planner.mjs:L19–34,L48–65,L77–89` | 제안·항목·대화 행마다 근거/관련 원본/검토/보류/거절/재검토/편집 | 제안 상태·도메인·자료/세대에 따라 버튼을 표시한다. 검토에서 여는 원문은 새 탭의 해당 블록. 보류·거절·재검토는 현재 리비전으로 서버 상태를 변경한다. |
| Lens · `planner.mjs:L83–89,L213–221` | `#source option`, `#permit`, `#starters button` 3개, 질문 폼 | 허용은 자료를 선택한 경우만 변경할 수 있다. 빠른 질문은 입력/포커스만 변경하고 폼 제출이 로컬 대화 기록을 만든다. 분야 ‘전체’일 때 대화 분야 선택을 표시한다. |
| 일정 · `planner.mjs:L93–110,L223–226` | 달력의 날짜마다 버튼 1개, 같은 버튼 안의 확정·미승인 건수 | 날짜·월·오늘·필터 전환 뒤 해당 날짜 목록이 표시된다. 미승인 제안 표시와 확정 일정 수를 별도로 검증한다. |
| Lens/일정 · `planner.mjs:L113–158` | `#editor form`의 제목·분야·유형·날짜·근거 날짜 넣기/연도·날짜 비우기·시작/종료·완료·체크 추가/삭제·체크 완료·체크 항목·제안 내용 편집 | 직접 추가/편집/제안 검토에 따라 폼과 필수값이 다르다. 날짜 없는 근거와 연도 없는 근거, 여러 체크 항목을 독립 상태로 시험한다. |
| Lens/일정 · `planner.mjs:L159–208` | 승인하여 등록/저장/닫기/보류/거절/직접 항목 삭제/승인 결과 다시 확인/겹쳐도 추가 | 직접 항목 삭제 확인창은 직접 생성된 항목에 한정. 승인 응답 유실 시 재조회를 먼저 하고 충돌 시 확인값으로 처리. 실제 승인 건의 달력 1건·재진입 후 상태·중복 방지를 확인한다. |
| 보관 · `retention.mjs:L4–23,L24–43` | `#active button` 휴지통으로, `#trash button` 복원/삭제 영향 확인, `#review` 두 선택, 복구점·내보내기 | 활성 원본과 삭제된 자료에서 가능한 조작이 다르다. 영향 수치 확인·취소·접수·작업 완료와 백업/내보내기 결과를 구별한다. 삭제는 대상 식별자와 확인값이 있는 건에만 적용한다. |
| 설정 · `settings-overview.mjs:L33–49` | 권한 패널의 `#permission-documents a` | 추출 세대가 있는 실제 파일마다 해당 원문 권한 폼으로 이동한다. 패널을 닫으면 동적 목록이 비워지고, 빈 목록·조회 실패를 구별한다. |
| 구독 응답 보조 화면 · `subscription-callback.mjs:L2–18` | 기본 설정 링크, 실패 시 `#retry` | 콜백 진입 자체가 완료 처리 요청을 수행할 수 있다. 실패·취소·권한 미확인·확인 상태를 구별한다. 민감한 콜백 값은 증거에 보관하지 않는다. |
| 시연 보조 화면 · `demo.mjs:L10–27` | `#sample`, 조건·점 수·초기화 모달 | 합성 자료와 브라우저의 전용 시연 상태를 바꾼다. 실제 데이터·AI·3D 제품 성과와 분리해 기록한다. |

**연결되지 않은 후보.** `collect.mjs:L12–22`의 `.method-actions button`은 이 기준 HTML에 매치되는 정적 요소가 없다. `views.mjs:L4–20`과 `actions.mjs:L1–9`의 합성 파일 추가·결과 선택·승인 함수는 조사한 제품 페이지 및 모듈에서 호출하는 진입점이 확인되지 않았다. 두 경우 모두 실제 보이는 버튼 수에서 제외했다. `local-api.mjs`, `result-meta.mjs`, `analysis-state.mjs`, `planner-overview.mjs`, `space-state.mjs`는 공통 요청·상태·표시 계산에 연결되는 모듈이다.

## 실물 검증 기록 방식

실제로 화면을 연 뒤 브라우저가 표시한 링크·버튼·폼과 위 목록을 맞춘다. 기본 화면뿐 아니라 로그인 전후, 빈/있는 결과, 각 처리 상태, 패널·모달을 연 뒤, 모바일 폭 및 실패 후 재시도까지 해당되는 조건을 확인한다. 각 대상의 결과는 **통과 / 실패 / 조건 미충족 / 미실행** 중 하나로 기록한다. 상태 변경 조작은 서버 재조회 또는 새로고침 후 수량·버전·권한으로 결과를 확인한다. 자료를 없애거나 외부 인증·호출이 발생하는 조작은 실제 영향 대상과 범위를 먼저 식별한다. 이 목록에 없는 동적 컨트롤이 실제 화면에 나타나면 당시의 접근성 이름과 전후 화면을 함께 추가한다.

| 화면·조건·선택자 | 사례·기대값 | 관찰·판정 | 중요도 | 근거 스크린샷 | 설명 | 고쳐야 할 대상 및 수정 방향 |
|---|---|---|---|---|---|---|
| 실제 실행 때 기록 | 사용자 조작과 예상 상태 | 실행 시각·결과와 확인한 저장 상태 | 실패일 때 영향·빈도 | 민감값을 가린 전후 캡처 | 재현 조건·예상/실제 차이 | 관련 파일·행, 고칠 동작과 재검증 방법 |
