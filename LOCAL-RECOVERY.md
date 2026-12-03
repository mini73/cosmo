# 「결」 소유자 PC 기동·중지·복구

프로젝트 폴더에서 실행합니다. 운영 기본 프로젝트는 `gyeol-local`입니다. 인수 시험용 `gyeol-part2-test`와 이름 있는 볼륨을 구분해 주세요.

## 기동과 잠금

1. Docker Desktop을 시작하고 `./start-local.sh`를 실행합니다. 준비된 로컬 모델 이미지가 있으면 의미 검색도 시작합니다.
2. 최초 등록은 `docker compose exec web-api python -m app.bootstrap setup-code`의 일회 코드를 사용합니다. 브라우저에서 [결 자료함](http://127.0.0.1:8765/)을 열어 소유자를 등록하거나 잠금을 해제합니다.
3. 사용 후 화면의 **잠그기**를 누릅니다. 전체 중지는 `docker compose --profile semantic stop`입니다. 다시 시작할 때 같은 프로젝트 이름을 사용해야 기존 자료가 열립니다.

## 휴지통과 내보내기

자료함의 **보관 관리**에서 자료를 휴지통으로 옮기거나 복원합니다. 같은 문서의 버전들이 함께 이동합니다. **삭제 영향 확인**에서 제목과 파생 자료·답변·제안 수를 확인한 뒤 **영구 삭제**를 누르면 작업이 접수됩니다. 창을 닫거나 Esc를 누르면 검토를 취소합니다. **상태 새로고침**에서 삭제 완료를 확인합니다. 이미 내려받은 파일과 독립 백업은 별도로 관리해 주세요.

**원본·메모·관계 내보내기**로 받은 ZIP에는 해시로 이름을 붙인 원본, 문서 이름과 출처를 연결하는 JSON, 읽을 수 있는 Markdown이 들어 있습니다. 이 ZIP은 자료 열람용입니다. 전체 운영 상태를 복원할 때는 다음 백업을 사용합니다.

## 백업과 삭제 목록

**로컬 백업 만들기**를 누르거나 `docker compose exec -T web-api python -m app.recovery backup`을 실행합니다. 성공하면 `/state/backups/manual-…` 이름을 표시합니다. 유지보수 컨테이너는 한국 날짜 기준으로 하루 한 번 백업하며, 중지한 동안 놓친 경우 다음 기동 시 현재 시점의 복구점을 만듭니다. 최근 일일 7개와 그 이전 주간 4개를 보관합니다. 수동 백업은 별도입니다.

삭제 기록은 `docker compose exec -T web-api python -m app.recovery ledger`로 꺼낼 수 있습니다. PC나 디스크 전체 손실에도 영구 삭제 결정을 보존하려면 최신 JSON 결과를 백업과 별도로 보관해 주세요. 오래된 백업 하나만으로는 백업 이후 삭제 결정을 알 수 없습니다.

외부 매체에는 수신자의 공개 인증서로 암호화하여 복사합니다. 아래의 대문자 자리에는 실제 경로와 복구점 이름을 넣습니다. 개인키는 다른 위치에서 관리합니다.

```sh
python3 archive-local.py encrypt gyeol-local SNAPSHOT RECEIVER_CERT.pem OUT.cms
python3 archive-local.py decrypt OUT.cms RECEIVER_KEY.pem NEW_LOCAL_DIRECTORY
```

## 새 볼륨 복구와 이행

운영 서비스가 살아 있다면 `python3 recover-local.py gyeol-local NEW_PROJECT SNAPSHOT`을 실행합니다. 새 프로젝트 이름이 필요합니다. 실행 중인 DB와 앱 이미지 ID를 고정하고, 원래 볼륨을 읽기 전용으로 연결해 새 볼륨으로 복구합니다. 원본 해시·표별 해시와 건수를 대조한 뒤 최신 삭제 목록을 재적용합니다. 기존 서비스는 계속 이용할 수 있습니다. 동시에 두 프로젝트의 브라우저 진입점에 같은 포트를 게시할 수는 없습니다.

PC 전체를 교체했다면 로컬 이미지를 준비하고 새 프로젝트에서 DB만 시작합니다. 복호화한 스냅샷 폴더와 별도 보관한 최신 삭제 목록 JSON을 읽기 전용으로 제공해 아래처럼 복원합니다. 복원 대상 DB는 최초 등록 전의 빈 DB여야 합니다.

```sh
docker compose -p NEW_PROJECT up -d --wait --pull never db
docker compose -p NEW_PROJECT run --rm -T --no-deps \
  -v /absolute/path/to/SNAPSHOT:/snapshot:ro \
  -v /absolute/path/to/deletions.json:/ledger.json:ro \
  web-api python -m app.recovery restore /snapshot /ledger.json
```

앱 이미지를 바꾸려면 `python3 upgrade-local.py SOURCE NEW_PROJECT sha256:IMAGE_ID`로 후보 스키마 초기화와 항목 수를 복사본에서 먼저 검사합니다. 실제 전환은 **또 다른 새 프로젝트 이름**으로 같은 명령에 `--switch`를 붙입니다. 기존 서비스의 쓰기를 정지하고 최종 백업을 새로 만들며, 실패하면 원래 볼륨과 고정 이미지들로 서비스를 다시 엽니다. 로컬에 이전 이미지가 없으면 전환 전 점검에서 중단됩니다. 복구한 서비스에서는 소유자 재등록이 필요하며 AI는 일시 정지됩니다.

색인 전체 재구축은 `docker compose exec -T web-api python -m app.recovery reindex`입니다. 중단 후에는 `resume-index`로 남은 문서부터 처리합니다. 처리 도중에는 문서별 교체 트랜잭션이 끝날 때까지 이전 색인이 보이며, 같은 블록·본문의 기존 벡터는 재사용합니다.

## ChatGPT 구독 연결

로컬 소유자 잠금을 해제한 뒤 자료 추가 화면에서 **ChatGPT 구독 연결 → ChatGPT로 연결**을 선택합니다. 공식 OpenAI 화면에서 계정과 권한을 확인하면 결의 로컬 콜백으로 돌아옵니다. 계정 연결과 구독 사용 권한은 별도로 표시됩니다. 실제 AI 전송은 비용 조건 검증 전까지 차단됩니다.

인증 컨테이너에는 문서·DB가 마운트되지 않습니다. 발급된 클라이언트 등록 ID만 전용 볼륨에 보존하며, 토큰은 해당 프로세스 메모리에 보관합니다. 컨테이너 재기동 또는 액세스 토큰 만료 시 다시 로그인합니다. **연결 해제**는 결의 자격증명을 지우고 공급자가 제공하는 철회 경로가 있으면 철회도 요청합니다. 공급자 철회가 미확인일 때는 ChatGPT의 로그인 연결 설정에서 확인할 수 있습니다.

## D24 UI 복귀 실기

저장소의 D20 합성 백업으로 D24 절차를 다시 실행할 수 있습니다. 이 명령은 새 무작위 Compose 프로젝트에서만 작동합니다. 제품 루트에서 실행합니다.

```sh
python3 -B probes/cosmo_a/d24-rollback.py probes/cosmo_a/evidence/days/d20/historical-fixture.tar.gz
```

현재 UI, Git 기준 `650f3b0`의 UI, 현재 UI 순서로 같은 복원 DB에 연결합니다. Chrome으로 두 원본과 저장 인용·일정을 대조한 뒤 전용 볼륨을 정리합니다. 복원에서 제외하는 전송 권한은 시험 소유자가 대상 버전에 한해 다시 부여합니다. [실행 결과](probes/cosmo_a/D24-acceptance.md)
