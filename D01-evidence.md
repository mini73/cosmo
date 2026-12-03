# D01 증거 기록 · 부분 검증

**관측 시각** 2026-11-30 23:13 KST. 제품 경로는 `/Users/imgyeongmin/ai work/personal-document-search/gyeol`이다. 아래 결과는 해당 시각에 독립적으로 재실행한 결과이다. 이 기록만으로 D01을 완료 처리하지 않는다.

## 같은 Day에서 이어갈 작업

1. Cosmo 제품 폴더를 작업 폴더로 연다. 이 패키지의 `AGENTS.md`와 함께 참조하는 설계·개발·검증 문서 3개를 제품 루트에 적용한다. 그 사이 생긴 기존 파일이 있으면 변경점을 대조한다.
2. 대화 기억을 넘기지 않은 독립 세션을 해당 폴더에서 시작한다. 설계 원칙·사용할 스킬·승인 범위·잠금 해제 목적지를 그 세션이 실제 프로젝트 지침으로부터 확인했는지 기록한다.
3. D01의 일회용 제품 인스턴스를 별도 볼륨과 합성 자료로 실행한다. 브라우저에서 로그인과 검색을 수행하고 DB의 문서 ID까지 대조한다. 운영 웹사이트의 공개 화면 관찰은 별도 근거다.
4. 이 증거와 [화면별 조작 목록](D01-controls.md)을 맞춰 D01을 판정한 뒤 D02에 들어간다. D10의 다섯 항목은 시범 구현에서 얻은 증거로 판정한다.

## 재현 기준

- 제품 HEAD는 `650f3b0908c055a79516efc8beb492d19eb96295`이다. 테스트 전후 `git status --short -- .`에서 아래 두 항목이 동일하게 보였다. 해시는 시험 후 원본을 읽어 기록했다.
- 제품 루트의 `AGENTS.md`와 `docs/`는 관측 시점에 존재하지 않았다. 제품 소스의 일반 파일명 검색에서도 D01·progress·implementation-status에 대응하는 계획 진행 파일이 발견되지 않았다. 실제 제품 루트에 지침과 연결 문서 3개를 새 파일로 설치하려 했으나, 현재 작업 폴더 밖 쓰기 권한 요청이 실행 전에 거절되었다. 제품 폴더에 지침을 배치하고 독립 세션으로 재확인하는 절차가 남아 있다.
- 최종 통합 HTML은 안내 보드 1개와 제품 화면 10개다. 최종 산출물 4종의 원본 SHA-256은 다음과 같다.

| 자료 | SHA-256 |
|---|---|
| Cosmo 최종 디자인 후보 — V5 × 모션 통합.html | `2556ebb9fc815ad936cde8f5ede31c89bc23ca0f317e11fbc52815eb01d268a3` |
| Cosmo 디자인 시스템.zip | `9a8de9fc23df2e0f80bd941bf5b84d2de9baad0952e238077a02492b3a8dfae9` |
| Cosmo 모션 명세 — 최종 후보.pdf | `149de62e7927a94c39bed224cc5eb0934df042807e5795e05afe8fa515eec64b` |
| Cosmo 최종 디자인 후보 — 개발 인수인계.pdf | `54ca9e823a0f89a3710134b043d1d54a1b16727f161929bda262890dd239da95` |

| 미커밋 자료의 제품 상대 경로 | Git | SHA-256 |
|---|---|---|
| `probes/v7_day45/RESULTS.md` | 추적 중·수정됨 | `3023210f6c54e0bdc25f226e4a2f0e1a342111a93224175367c2dd79c0ffc5c2` |
| `probes/v7_day45/LIVE_46_51.jsonl` | 미추적 | `31e6680ebece352b5824d6ba6bbb34017094b96e570502793ae63f6f27c90ae8` |

## 단위시험

| 실행 | 환경 | 결과 | 원시 출력의 SHA-256 |
|---|---|---|---|
| `node --test tests/*.test.mjs` | Node v22.19.0 | 4/4 통과, 실패·건너뜀 0, 종료 0 | `31c2c39a4d55db9da9f3fc0553043ac708df9d91101e292cb9db32453bd44b7d` |
| `PYTHONDONTWRITEBYTECODE=1 python3 -B -m unittest -v tests/test_login_attempt.py tests/test_planner.py tests/test_permission.py tests/test_map.py tests/test_retrieval.py` | Python 3.14.7 | 선택한 13/13 통과, 종료 0 | `a3e217c2e75bf680e8783799e3fd008809811db99f1f5613b63a288ac78b8d11` |

Python은 로그인 시도 1건, 일정 규칙 5건, AI 구독·권한 2건, 지도 규칙 2건, 검색·인용 3건이다. 두 명령의 가공 전 출력은 아래와 같다.

~~~text
TAP version 13
# Subtest: manifest keeps relative source and hashes exact bytes
ok 1 - manifest keeps relative source and hashes exact bytes
  ---
  duration_ms: 4.953959
  type: 'test'
  ...
# Subtest: mounting and empty input emit nothing; selection and approval are distinct
ok 2 - mounting and empty input emit nothing; selection and approval are distinct
  ---
  duration_ms: 0.577666
  type: 'test'
  ...
# Subtest: cancel restores camera, filters and history without accepting stale completion
ok 3 - cancel restores camera, filters and history without accepting stale completion
  ---
  duration_ms: 1.218
  type: 'test'
  ...
# Subtest: multi-membership counts each document once and keeps pending formats
ok 4 - multi-membership counts each document once and keeps pending formats
  ---
  duration_ms: 0.1625
  type: 'test'
  ...
1..4
# tests 4
# suites 0
# pass 4
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 45.660834
~~~

~~~text
test_session_match_expiry_and_single_use (tests.test_login_attempt.LoginAttemptTests.test_session_match_expiry_and_single_use) ... ok
test_confirmation_uses_recorded_source_dates (tests.test_planner.PlannerRules.test_confirmation_uses_recorded_source_dates) ... ok
test_filename_is_not_evidence (tests.test_planner.PlannerRules.test_filename_is_not_evidence) ... ok
test_no_date_invented_and_checks_are_grounded (tests.test_planner.PlannerRules.test_no_date_invented_and_checks_are_grounded) ... ok
test_reject_end_before_start (tests.test_planner.PlannerRules.test_reject_end_before_start) ... ok
test_unrelated_meeting_date_is_not_a_deadline (tests.test_planner.PlannerRules.test_unrelated_meeting_date_is_not_a_deadline) ... ok
test_quota_failure_stops_after_the_single_subscription_attempt (tests.test_permission.SubscriptionTests.test_quota_failure_stops_after_the_single_subscription_attempt) ... ok
test_unconfirmed_or_denied_settings_do_not_send (tests.test_permission.SubscriptionTests.test_unconfirmed_or_denied_settings_do_not_send) ... ok
test_layout_is_stable_across_reads (tests.test_map.MapRules.test_layout_is_stable_across_reads) ... ok
test_same_id_can_belong_to_two_paths (tests.test_map.MapRules.test_same_id_can_belong_to_two_paths) ... ok
test_citation_is_bound_to_version_generation_and_block (tests.test_retrieval.SearchContracts.test_citation_is_bound_to_version_generation_and_block) ... ok
test_number_from_other_document_cannot_be_attached_to_quote (tests.test_retrieval.SearchContracts.test_number_from_other_document_cannot_be_attached_to_quote) ... ok
test_question_keeps_document_code (tests.test_retrieval.SearchContracts.test_question_keeps_document_code) ... ok

----------------------------------------------------------------------
Ran 13 tests in 0.001s

OK
~~~

## 제공된 정적 파일

`http://127.0.0.1:8765/`의 루트 HTML 및 `/static/` 아래의 공개 자산을 GET으로 조회했다. 시험용 쿠키나 로그인 정보 없이 제공된 파일의 바이트를 Git blob과 비교했다. 확인 대상은 제품의 현재 `app/static/` 파일 54개였다.

| 판정 | 결과 |
|---|---|
| HTTP 응답 | 파일 내용 53건, `/static/result-meta.mjs` 404 1건 |
| 현재 HEAD의 바이트 일치 | 응답 53건 중 32개 일치, 21개 다름 |
| 기존 Git 기준 | `5d0f2e1c824115dbb38d98971a759705e9e4f1e4`의 정적 파일 53개 전부 일치 |
| 백엔드 버전 | 미확정. 정적 파일 관측으로 실행 서버나 DB의 버전을 판정할 수 없다. |
| 계산 기록 | 원시 출력 SHA-256 `95951259c646088faed4f5efe08ff18652f192b69d69aa6b05fd62820c032851` |

## 화면과 조작의 증거 범위

소스의 HTML 진입 파일은 11개다. 잠금·자료 추가가 같은 `index.html` 안의 상태를 공유하며, 홈·검색·원문·지도·Lens·달력·보관·설정과 합쳐 제품 화면은 10개다. 보조 경로는 `subscription-callback.html`, `demo.html`이다. 홈 진입은 승인된 목표 동선이며 현재 소스의 잠금 해제 후 자료 추가 진입과 구분한다.

`app/static/*.html`에서 고정 button/summary와 버튼·파일·체크 유형 input을 세는 정적 표본은 아래와 같다. 링크·select·실행 중 생성되는 제어는 이 집계에서 제외했다. 사용자에게 현재 보이는 버튼 수나 클릭 결과로 사용할 수 없다.

| HTML 이름 | 표본 수 | HTML 이름 | 표본 수 |
|---|---:|---|---:|
| brief | 4 | calendar | 6 |
| demo | 6 | evidence | 16 |
| home | 1 | index | 19 |
| retention | 4 | search | 26 |
| settings | 1 | space | 23 |
| subscription-callback | 0 | 합계 | 106 |

## 실제 제공 사이트의 잠금 화면 조작

같은 점검에서 내장 브라우저로 `http://127.0.0.1:8765/`를 열어 ‘궤도가 닫혀 있습니다’와 잠금 해제 폼을 관찰했다. 비밀번호가 비어 있는 상태에서 표시 버튼이 ‘보기 → 숨기기 → 보기’로 전환됐다. ‘최초 등록’을 펼치면 코드·비밀번호·확인 입력과 등록 제어가 나타났고, 다시 접으면 사라졌다. 비밀번호와 등록 정보 입력·제출은 실행하지 않았다. 이 관찰은 제공 중인 사이트의 잠금 전 상호작용에 해당한다. 별도 인스턴스 로그인·검색 연결 시험은 미실행이다.

## D01 판정과 다음 진입 조건

| 조건 | 상태 | 증거·남은 일 |
|---|---|---|
| 디자인·소스·실행 자산 식별 | 부분 검증 | 최종 산출물과 소스, 제공 정적 파일 53개의 버전을 대조했다. 실행 백엔드 버전은 식별되지 않았다. |
| 기존 단위시험 | 선택 집합 통과 | Node 4건, Python 13건. DB 및 브라우저 사례는 이 집계에 포함되지 않는다. |
| 별도 실제 제품·DB의 로그인 및 검색 | 미검증 | 현재 환경에서 `docker ps` 실행 시 Docker 소켓 접근이 거부되었다. 별도 인스턴스의 로그인 성공, 검색 응답, DB 읽기 연계를 관측하지 못했다. |
| 10화면과 두 보조 경로의 조건부 조작 목록 | 소스 대조 | [조작 목록](D01-controls.md)에 링크·입력 등을 포함한 정적 후보 191개와 동적·조건부 항목을 따로 기록했다. 실제 화면에서의 노출·작동은 조건별로 실행해 검증한다. |
| 다음 일차 진입 | 이 기록 기준 보류 | 실제 프로젝트 지침과 다음 세션 적용을 확인하고, 분리한 제품 인스턴스에서 실제 로그인·검색 연결 증거를 확보한 뒤 D01을 재판정한다. |

## 확정 결정과 현재 코드의 차이

현재 소스 `app/static/settings.mjs` 35~45행은 로그인 성공 후 `#collection`을 표시하고 포커스를 옮긴다. 같은 파일 79~82행은 이미 인증된 사용자가 자료 추가 URL을 열 때 쓰는 별도 경로다. `app/static/home.html` 상단에는 `/`로 연결되는 ‘넣기’ 링크가 있다. D03에서는 명시적으로 잠금 해제에 성공한 경우만 ‘오늘의 궤도’로 보내며 기존 직접 접근·수집·연속 입력을 회귀 시험한다. 모바일·데스크톱에서 기존 링크를 한 번에 찾고 열 수 있는지는 로그인된 실브라우저로 확인한다.

공식 Ponytail 5.3.3은 현재 개발 환경에 설치되어 있고 활성화 설정과 스킬 본문 로드를 확인했다. 다음 세션의 프로젝트 지침 자동 인식·스킬 적용 증거는 아직 없다. D02~D10은 미착수이고 D10 다섯 축은 미평가다.
