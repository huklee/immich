# Agent tasks

- 기준 문서: [PRD.md](PRD.md)
- 규칙
  - phase마다 브랜치 → PR(`huklee/immich` main 대상, upstream 아님) → 테스트 통과 후 merge
  - 완료 시 `[x]`와 완료 시각(KST) 기록, 새 할 일은 해당 phase에 추가하고 `(추가)` 표시
  - 커밋 전 민감정보 검사(회사·개인 정보, `*.ts.net`, 토큰)
- 테스트 계층
  - server: unit(`mise //server:test`), medium(Postgres 컨테이너)
  - web: unit/page(vitest 브라우저), medium(Playwright, API 모의)
  - sidecar: Google Photos 모의 페이지 fixture로 테스트
  - e2e: 실제 스택(API + Playwright web) + 실 Google 계정 스모크

## Phase 0: 환경과 문서

- [x] mise, colima, lima, docker CLI·compose 설치 — 2026-12-06 13:52
  - (추가) Homebrew 대신 GitHub 릴리스 arm64 바이너리를 `~/.local/bin`에 설치(체크섬 확인). 이 Mac은 M2인데 셸이 Rosetta라 처음엔 x86 빌드가 깔렸음
- [x] mise로 node 26.13.1, pnpm 12.23.0(arm64) 설치, `pnpm install` — 2026-12-06 13:58
- [x] Colima VM 기동(4 CPU, 4GB, vz), Postgres·Valkey 개발 컨테이너 기동 — 2026-12-06 14:08
- [x] native 애드온(rust) 빌드, server 빌드, 기존 server unit 테스트 통과 확인(기준선) — 2026-12-06 14:03
  - (추가) 기준선: 2915 통과. 이미지 편집 테스트 2개가 간헐적으로 실패(재실행 시 통과), 우리 변경과 무관
  - (추가) server 빌드 전에 `pnpm --filter @immich/plugin-sdk build`, `mise //:sdk:build` 필요
- [x] docs/PRD.md 이동, docs/agent-tasks.md 작성 — 2026-12-06 13:40
  - (추가) 저장소에 이미 Docusaurus `docs/`가 있어 그 최상위에 둠(사이트에는 게시되지 않음)
- [x] git 작성자 noreply 설정, PR #1 merge — 2026-12-06 14:21
  - (추가) 다른 곳에서 Intel Homebrew → `/opt/homebrew` 이전이 진행 중이라 gh가 사라짐 → gh arm64 바이너리를 `~/.local/bin`에 설치
  - (추가) 포크에는 CI가 돌지 않음(체크 없음) → 로컬 테스트 결과로 merge 판단

## Phase 1: cleanup 데이터 모델과 점수 (server)

- [x] 테이블 `cleanup_decision`(assetId PK, keepCount, hiddenUntil, updatedAt) — 2026-12-06 14:05
- [x] 테이블 `cleanup_queue`(assetId PK, queuedAt, status, attempts, error) — 2026-12-06 14:05
  - (추가) userId 컬럼은 빼고 asset.ownerId로 조인. 성공한 항목은 행을 지움(done 상태 없음): pending / due / failed
- [x] migration 생성, `ORDER` 반영 — 2026-12-06 14:09
- [x] `CleanupRepository`: 점수 계산 쿼리(age·burst·size·dup, keep 감쇠, 제외 규칙), 범위, 대기열, keep — 2026-12-06 14:12
  - (추가) burst는 사진 단위가 아니라 날짜 단위 percent_rank(가장 많이 찍은 날 = 1, 모든 날이 같으면 0)
  - (추가) 중복의 "대표"는 그룹 전체(삭제 안 된 자산)에서 파일이 가장 큰 것
- [x] 설정 `cleanup`(enabled, cronExpression, runLimit, dryRun, excludeAlbums, weights) 기본값 — 2026-12-06 14:08
  - (추가) keep 숨김 90일·감쇠 0.3은 코드 상수(`KEEP_HIDE_DAYS`, `KEEP_DECAY`)
- [x] 점수 공식·keep 감쇠·숨김 테스트 — 2026-12-06 14:12 (SQL이라 medium 테스트로 검증)
- [x] medium 테스트 9개: 정렬, 제외 규칙(즐겨찾기·휴지통·잠금·앨범·대기열·다른 사용자), keep 숨김·감쇠·되돌리기, 커서, 중복 대표, 범위, 대기열 — 2026-12-06 14:13
- [x] SQL 스냅샷(`mise //:sql`), OpenAPI·SDK 재생성 — 2026-12-06 14:19
- [x] 회귀 확인: unit 2915 통과, lint 통과, medium 전체 실행 — 2026-12-06 14:17
  - (추가) medium 8개 파일(exif·media·storage·library)은 변경 전 트리에서도 실패(46건): test-assets 서브모듈 미초기화·macOS 차이. 우리 변경과 무관
- [x] PR #2 merge — 2026-12-06 14:22

## Phase 2: cleanup API (server)

- [x] `GET /cleanup/scopes`: 유형별 1위(폭주한 날·오래된 달·영상·중복) — 2026-12-06 14:30
- [x] `GET /cleanup/deck`: 범위 안 점수순 카드, 커서(`점수_ID`), 중복은 그룹 카드(대표 제안) — 2026-12-06 14:30
- [x] keep / undo keep: `PUT·DELETE /cleanup/keep` — 2026-12-06 14:30
  - (추가) 건너뛰기는 서버 기록 없음: 커서가 지나가므로 같은 세션에서 다시 안 나옴
- [x] `GET /cleanup/queue`(다음 실행 시각·dryRun 포함), `PUT·DELETE /cleanup/queue`(대기열 추가·취소) — 2026-12-06 14:30
- [x] 권한(`requireAccess`: keep은 asset.update, 대기열은 asset.delete), 컨트롤러 테스트 11개, 서비스 테스트 11개 — 2026-12-06 14:36
- [x] `mise //:open-api`로 SDK 재생성, lint 통과, unit 2937 통과 — 2026-12-06 14:40
- [x] PR #3 merge — 2026-12-06 14:31

## Phase 3: 대기열 실행 (server)

- [x] 설정 `cleanup.enabled`, `cleanup.cronExpression`(기본 `0 */6 * * *`), `cleanup.runLimit`(300), `cleanup.dryRun`(true) — phase 1에서 추가
- [x] 크론 작업 `CleanupQueueRun`: pending 중 Google 매핑(`gphotos` 메타데이터) 있는 항목 → due, 없는 항목 → Immich 휴지통 — 2026-12-06 14:33
- [x] 사이드카용 `GET /cleanup/queue?status=due`, `POST /cleanup/queue/results` — 2026-12-06 14:33
- [x] 결과 처리: 성공 → 휴지통·대기열에서 제거, 실패 → attempts 증가, 3회 → failed — 2026-12-06 14:33
  - (추가) dryRun이면 어디서도 지우지 않음: 로컬은 로그만, Google 항목은 due로 표시(사이드카가 확인만), 성공 보고 시 pending으로 되돌림
  - (추가) 관리자용 `POST /cleanup/run`(즉시 실행) — 테스트·초기 세팅용
- [x] 단위 테스트(크론 등록·갱신, 실행, dryRun, 결과 보고, 권한), medium 테스트(배치·Google 플래그·실패 횟수), 컨트롤러 테스트 — 2026-12-06 14:36
- [x] 실서버 스모크: 개발 서버(호스트 Node)에서 업로드 6장 → 범위·덱·keep·대기열·실행·결과 보고까지 확인 — 2026-12-06 14:40
  - (추가) 스모크에서 버그 발견·수정: 설정 저장 시 API 프로세스에는 크론이 없어 500 → 크론을 만든 워커에서만 갱신
  - (추가) 호스트 실행에 지오데이터 필요 → 공식 이미지에서 `/build/geodata`만 추출해 `~/.local/share/immich-build`에 둠
- [x] unit 2950 통과, lint 통과 — 2026-12-06 14:42
- [x] PR #4 merge — 2026-12-06 14:44

## Phase 4: 스와이프 UI (web)

- [x] 사이드바 "Cleanup" 항목, 유틸리티 메뉴 링크, 라우트 `/cleanup`, `/cleanup/queue` — 2026-12-06 14:47
- [x] 시작 화면: 유형별 선택지 카드(폭주한 날·오래된 달·영상·중복), 비었을 때 안내 — 2026-12-06 14:47
- [x] 덱: 터치·마우스 스와이프(좌 삭제·우 keep·위 건너뛰기), 키보드(←→↑, Backspace·⌘Z 되돌리기), 되돌리기, 남은 카드 5장 이하면 다음 20장 미리 불러오기, 범위 끝나면 같은 유형 다음 범위 — 2026-12-06 14:50
- [x] 중복 그룹 카드(남길 사진 탭으로 선택, 기본은 가장 큰 파일) + "하나씩 보기" ↔ "그룹으로" 전환 — 2026-12-06 14:50
- [x] 영상 무음 자동 재생, 카드 정보(촬영 시각·크기·사유 한 줄) — 2026-12-06 14:50
- [x] 대기열 화면: 목록·상태·오류, 다음 실행 시각, dry-run 안내, 개별·전체 취소 — 2026-12-06 14:52
- [x] i18n 키(en.json), 쿼리 키, page 테스트 9개(시작 화면·스와이프·키보드·되돌리기·커서·그룹·하나씩·대기열 취소) — 2026-12-06 15:00
  - (추가) 웹 전체 ESLint가 이 Mac에서 27분 넘게 걸려 중단 → 변경 파일만 lint
- [x] 실서버(빌드한 웹을 개발 서버가 서빙)에서 브라우저 확인: 시작 화면(데스크톱), 덱(폰 400px), 실제 포인터 스와이프·Backspace 되돌리기·← 키, 대기열 화면 — 2026-12-06 15:15
- [x] 전체 web unit 1109 통과, svelte-check·tsc 통과 — 2026-12-06 15:08
- [x] PR #5 merge — 2026-12-06 15:17

## Phase 5: 사이드카 기반 (gphotos-sidecar)

- [x] 패키지 `gphotos-sidecar/`(Node 26 타입 스트리핑으로 .ts 직접 실행, 의존성은 playwright-core 하나, Immich API는 fetch로 직접 호출) — 2026-12-06 15:00
- [x] 전용 Chrome 프로필 실행 + CDP(`127.0.0.1:9333`) 연결, 로그인 상태 확인(`login`, `status`) — 2026-12-06 15:00
  - (추가) 9222는 chrome-devtools MCP가 쓸 수 있어 9333 사용
- [x] 설정 파일(Immich URL·API 키, 동기화 시작일 기본 최근 365일, 1회 상한 500, 지연), 상태 파일(`state.json`), `actions.log` — 2026-12-06 15:00
- [x] Google 페이지 셀렉터·단축키·URL을 `src/selectors.ts` 한 곳에 모음, 모의 Google Photos·모의 Immich 서버 fixture — 2026-12-06 15:05
- [x] 테스트 11개(라벨 파싱·기간 계산·가져오기·라이브 포토 zip·상한·삭제·dry-run·연속 실패 중단·로그아웃 감지), 실제 headless Chrome 사용 — 2026-12-06 15:12
  - (추가) phase 6·7 코드(동기화·삭제)도 같이 작성됨. 실계정 확인은 사용자 로그인 후 진행
- [x] PR #6 merge — 2026-12-06 15:24

## Phase 6: 증분 동기화

- [ ] 스파이크: 실계정 로그인 유지, 최근 항목 1장 원본 다운로드 (사용자 로그인 필요)
  - (추가) 15:25 로그인 창 띄움, 사용자 로그인 대기 중. 대기하는 동안 phase 8을 먼저 진행
  - (추가) 로그아웃 상태에서 Google이 `google.com/photos/about`로 보내는 것 확인 → 로그인 판별에 추가(테스트 포함)
- [ ] 타임라인 순회(최신 → 시작일), 항목 ID·촬영 시각 수집
- [ ] 원본 다운로드 → Immich 업로드 → 메타데이터 `gphotos` 기록, 이미 매핑된 항목 건너뜀
- [ ] 이어하기(마지막 지점), 1회 상한, 사람 같은 지연
- [ ] 상태 보고(마지막 실행·가져온 수·실패·로그인 필요)
- [ ] fixture 테스트, 실계정 소량(10장) 스모크, PR merge

## Phase 7: Google 삭제

- [ ] due 항목 폴링 → 해당 URL 열기 → 촬영 시각 대조 → 휴지통 이동 → 확인
- [ ] 연속 실패 5회 중단, `actions.log`
- [ ] dry-run 기본, fixture 테스트
- [ ] 실계정 테스트: 테스트용 사진 1장 업로드 후 대기열 → 삭제 확인 (사용자 확인 후)
- [ ] PR merge

## Phase 8: Takeout 가져오기

- [x] ~~`immich-go` 설치 절차와 실행 스크립트~~ → (변경) 사이드카 `takeout <폴더>` 명령이 직접 업로드하면서 Google ID를 기록. 별도 매칭 단계·외부 도구 불필요 — 2026-12-06 15:30
- [x] Takeout JSON(`title`·`url`·`photoTakenTime`) → 업로드 시 촬영 시각 지정, `gphotos` 메타데이터·state 기록. JSON 없는 라이브 포토 MOV는 같은 이름의 사진에 붙여 업로드 — 2026-12-06 15:30
- [x] 합성 Takeout fixture 테스트(`.supplemental-metadata.json`·`.json` 두 이름 형식, 라이브 포토, 짝 없는 파일 보고) — 2026-12-06 15:31
- [x] PR #7 merge — 2026-12-06 15:31

## Phase 9: 배포·초기 세팅·e2e

- [x] 운영 실행: `mac/docker-compose.yml`(Postgres 15432·Valkey 16379·ML 3003, Colima), `mac/start-server.sh`(호스트 Node, tmux `immich`), `mac/build.sh` — 2026-12-06 15:34
  - (추가) 개발용 컨테이너(5432·6379)와 분리. 비밀값은 `~/Library/Application Support/immich-mac/env`(600)
  - (추가) medium 테스트가 남긴 Postgres 컨테이너 7개 정리(3.3GB 회수). 디스크 여유 약 23GB → 사진 동기화 전 확인 필요
- [x] Tailscale HTTPS 공개: `tailscale serve --https=8456 → 127.0.0.1:2283` (tailnet 전용, 기존 ai-research-note 프록시는 건드리지 않음) — 2026-12-06 15:36
- [x] 관리자 계정(임시 이메일·무작위 비밀번호, env 파일에 보관), ML URL 설정, 사이드카 API 키(asset.read·upload·update·delete) 발급·설정 — 2026-12-06 15:35
- [x] e2e API 스펙 `cleanup.e2e-spec.ts` 8개: 인증, 범위, 커서·소유자 분리, 다른 사용자 자산 거부, keep·되돌리기, dry-run, 실행(로컬 휴지통·Google due·실패·성공 보고), 관리자 전용 실행 — 2026-12-06 15:40
  - (추가) 운영 DB를 지우지 않도록 별도 e2e 인스턴스(Postgres 5435, 서버 2285)에서 실행
  - (추가) 기존 trash e2e 중 오프라인 자산 3개는 test-assets 저장소가 필요해 실패(변경과 무관), system-config·api-key e2e 통과
- [x] e2e 웹 스펙 2개(실제 마우스 스와이프·Backspace·화살표 키·대기열 화면 취소, 사이드바 링크) + 기존 웹 e2e 4개 모두 통과 — 2026-12-06 15:45
  - (추가) 업로드 파일명이 모두 같아 카드 구분용 `data-asset-id` 추가
  - (추가) 실행 중인 서버의 웹 파일을 교체하면 서버가 죽음 → 빌드 후 재시작하도록 운영 문서에 명시
- [x] 운영 문서 `docs/operations.md` — 2026-12-06 15:46
- [x] ~~사이드카 daemon 상시 실행(tmux `gphotos-sidecar`)~~ → phase 10에서 실행 — 2026-12-06 16:48
- [ ] 최근 1년 동기화 시작 — 사용자가 `/gphotos/`에서 Google 로그인 후
- [ ] e2e: 사이드카 실계정 스모크(동기화 10장, 테스트 사진 1장 삭제) — phase 6·7과 함께
- [ ] PR merge

## Phase 10: 웹에서 Google 연동 (원격 로그인 화면) (추가)

- 결정: 서버 Chrome 화면을 웹으로 스트리밍해 Google 로그인. Immich와 같은 출처 `/gphotos/`(tailscale serve 경로)로 공개, Immich 로그인 쿠키로 관리자만 허용
- [x] 사이드카 `remote.ts`: HTTP 서버(의존성 없음), CDP 스크린캐스트 → SSE 프레임, 마우스·휠·키·텍스트 입력 POST — 2026-12-06 16:48
- [x] 인증: `immich_access_token` 쿠키 → Immich `/api/users/me`, 관리자만. POST는 Origin 동일 출처만 — 2026-12-06 16:48
- [x] 화면 기능: Google 로그인 열기, 연동 상태 확인, "최근 1년 가져오기" 실행(배치 반복)·진행 표시 — 2026-12-06 16:48
- [x] daemon에 원격 서버 내장(`remotePort` 기본 58457), 단독 실행 명령 `serve` — 2026-12-06 16:48
- [x] 테스트: 인증·Origin·좌표 변환·키 매핑·실제 Chrome 스크린캐스트 프레임 수신 — 2026-12-06 16:48
  - (추가) 간헐 실패 원인: Chrome 프레임 메타데이터가 이전 크기(500×413)를 보고하고, 로드 뒤 새 프레임을 안 보내기도 함 → 크기는 설정한 viewport 사용, 페이지 연 직후 스크린샷 1장 전송. 15회 연속 통과
  - (추가) 사이드카 테스트 22개, 웹 cleanup 테스트 10개 통과
- [x] Immich 웹: 클린업 화면에 "Google Photos" 버튼(→ `/gphotos/`), i18n, 페이지 테스트 — 2026-12-06 16:48
- [x] 배포: `tailscale serve --https=8456 --set-path /gphotos`, tmux `gphotos-sidecar` daemon 상시 실행, 운영 문서 — 2026-12-06 16:48
- [x] Tailscale 주소로 원격 화면 동작 확인(Google 로그인 페이지까지) — 2026-12-06 16:48
  - (추가) 브라우저 e2e: 클린업 화면 버튼 → 새 탭 → 실제 Google 로그인 화면 표시·입력 반영, 비로그인 401, 다른 출처 POST 403
- [x] PR #9 merge — 2026-12-06 16:49

## Phase 11: 화면 중계 폐기, 로그인은 호스트에서 (추가)

- 결정: 원격 화면 중계는 느려서 폐기(사용자 요청). Google 로그인은 Mac에서 사이드카 Chrome으로 직접. `/gphotos/`는 상태·연동 확인·1년 가져오기만 남김
- [x] 사이드카: 스크린캐스트·입력 중계 코드 삭제, `remote.ts` → `web.ts`, 상태는 `GET /status` 폴링 — 2026-12-06 18:27
- [x] 화면: 호스트 로그인 안내 + 상태·연동 확인·가져오기 버튼 — 2026-12-06 18:27
- [x] 테스트 갱신(인증·Origin·상태·확인·동기화), 전체 사이드카 테스트 — 2026-12-06 18:27
  - (추가) 사이드카 21개 통과, 설정 이름 `remotePort` → `webPort`
- [x] 배포(tmux `gphotos-sidecar` 재시작), Tailscale로 확인, 운영 문서 — 2026-12-06 18:27
  - (추가) Tailscale: 비로그인 401, 관리자 페이지·상태 JSON 200, 다른 출처 POST 403, 옛 중계 경로 404
- [x] PR #10 merge — 2026-12-06 18:27

## Phase 12: 동기화 타임아웃 원인 분석·개선 (추가)

- 원인(실측)
  - 메모리: Colima VM이 4.1GB 점유(컨테이너 실사용 약 0.4GB), 8GB Mac에서 스왑 6.2GB → Google Photos 렌더러가 응답 없음(evaluate 8초 이상 멈춤)
  - 대기 조건: `goto(..., domcontentloaded)` — Google Photos 문서는 readyState가 `loading`에 오래 머물러 30초 타임아웃
  - 사진마다 전체 페이지 새로 로드(무거운 앱 재시작) + Shift+D
  - 목록 버그: 마우스 휠을 좌표 (0,0)에서 보내 그리드가 스크롤되지 않음 → 1년 중 첫 화면 33장만 인식
  - (다른 세션 변경 반영) Rosetta 셸에서 띄운 Chrome이 x86_64로 실행되던 문제 → arm64 강제, 백그라운드 탭 스로틀링 끄기, 열린 Google Photos 탭 재사용
- 검토했으나 버림: 썸네일 URL `=d` 직접 다운로드 — 재인코딩본(회전 적용, 크기 다름)이라 원본 아님. 변형 8개 모두 원본 불일치
- [x] Colima 메모리 4GB → 2GB (VM 4.1GB → 1.7GB, 스왑 6.2GB → 4.1GB) — 2026-12-06 18:50
- [x] 페이지 이동은 `commit`까지만 기다리고 필요한 요소를 직접 대기, DOMContentLoaded는 최대 15초만 참고 — 2026-12-06 18:50
- [x] 사진 사이 이동은 뷰어에서 → 키(앱 재시작 없음), 실패 시에만 URL로 열기·1회 재시도 — 2026-12-06 18:50
- [x] 목록 스크롤 전에 마우스를 화면 가운데로 — 2026-12-06 18:50
- [x] 테스트: 가짜 Google이 화살표 이동·가운데 휠만 반응하도록 갱신, 22개 통과(수정 전 코드로는 3개 실패) — 2026-12-06 18:50
- [x] 실계정 스모크: 10장 2회, 실패 0, 사진당 약 2초, 1년 3,667장 인식 — 2026-12-06 18:50
- [x] 1년 전체 가져오기 — Phase 13에서 실행·완료 — 2026-12-06 22:46
- [x] PR #11 merge — 2026-12-06 18:50

## Phase 13: 1년 전체 동기화 실행 (추가)

- [x] 디스크 보호: 여유 공간이 `minFreeGB`(기본 10GB) 미만이면 다운로드 전에 동기화 중단·로그(`sync-stopped`), 테스트 추가(23개 통과) — 2026-12-06 19:03
- [x] 사이드카 설정 `syncLimit` 500 복구(스모크 때 10) — 2026-12-06 19:03
- [x] 1년 전체 가져오기 실행 — 3,668장 중 남은 것 0, 실패 0(서버 재시작 중 업로드 5건은 다음 배치에서 재시도 성공), 라이브러리 8.6GB — 2026-12-06 22:46
- [x] PR #12 merge — 2026-12-06 19:03

## Phase 14: 동기화 Chrome 소리 끄기 (추가)

- 원인: 클린업 화면 영상은 접속한 브라우저에서 음소거 재생(소리 없음). 소리는 1년 동기화 중 호스트의 사이드카 Chrome이 Google Photos 뷰어에서 영상을 자동 재생한 것(macOS "Playing audio" 단언이 사이드카 Chrome pid)
- [x] 실행 중인 동기화 탭은 재시작 없이 페이지 내 미디어 음소거(동기화 계속 진행 확인) — 2026-12-06 19:52
- [x] Chrome 실행 인자에 `--mute-audio` 추가(다음 실행부터 적용) — 2026-12-06 19:52
- [x] 사이드카 테스트 23개 통과, PR merge — 2026-12-06 19:52

## Phase 15: 클린업 사진 확대·축소 (추가)

- [x] 단일 사진 카드: 두 번 탭/더블클릭(1×↔2.5×), 핀치, 마우스 휠, 키 `+`·`-`·`0`, 확대·축소 버튼(최대 5×) — 2026-12-06 20:04
- [x] 확대 중 드래그는 스와이프 대신 이동(가장자리 제한), 다음 카드로 넘어가면 원래 크기 — 2026-12-06 20:04
- [x] 확대 중에는 원본 로드(웹 호환 형식), 그 외 형식은 fullsize(없으면 서버가 미리보기로 대체) — 2026-12-06 20:04
- [x] 테스트: 키·버튼·원본 전환, 확대 중 드래그 시 대기열 미등록, 두 번 탭 확대·복귀, 축소 상태 스와이프 정상(12개 통과, 3회 반복) — 2026-12-06 20:04
  - (추가) 실브라우저 e2e(Tailscale, 실제 사진)에서 확대 상태 두 번 탭이 복귀 안 되는 버그 발견 → 이동 판정을 누른 위치 기준으로 바꿔 수정, 재검증 통과. 클린업 쓰기 요청 0건
- [x] PR merge — 2026-12-06 20:04
- 범위 밖: 중복 그룹 카드(여러 장 격자)·영상은 확대 없음 → 그룹은 "하나씩 보기"에서 확대 가능

## Phase 16: 호스트에서 간헐적으로 나는 소리 차단 (추가)

- 원인: phase 14의 즉시 조치(현재 문서 음소거)는 그 문서에만 적용 → 배치마다 홈으로 다시 열거나 → 키 실패 시 URL로 열 때 새 문서에서 영상이 소리와 함께 자동 재생. `--mute-audio`는 Chrome 재시작 전이라 미적용
- [x] 사이드카가 여는 모든 Google Photos 문서 음소거(`addInitScript` + 현재 문서), 테스트: 직접 열기·→ 이동·재로드 후 모두 음소거(24개 통과, 수정 전 코드로는 실패) — 2026-12-06 20:18
- [x] 사이드카 Chrome을 `--mute-audio`로 재시작(arm64), 1년 가져오기 이어서 재개(1,613 → 진행 중), "Playing audio" 단언 없음 확인 — 2026-12-06 20:18
- [x] PR merge — 2026-12-06 20:18

## Phase 17: 삭제 대기열 → Google 삭제 경로 점검 (추가)

- 점검 결과
  - 구조: 대기열 → 서버 실행(6시간) 시 Google 연결 항목 due → 사이드카가 Google 휴지통 이동 → 성공 보고 → Immich 휴지통. 실패는 대기열에 오류와 함께 남음
  - 연결: 대기열 141개 모두 `gphotos` id·URL 보유(사이드카 상태와 Immich 메타데이터 일치)
  - 실제 Google 화면: 대기열 사진 1장에서 `#` → "Move to trash" 확인 창 표시("Remove from your Google Account…") → Esc로 취소, 사진 유지
  - dry-run 켜짐: 현재는 어디서도 지우지 않음(존재 확인만)
  - (문제) 사이드카가 `sync` 끝난 뒤에야 `daemon` 시작 → 1년 가져오기(약 2시간) 동안 삭제 처리·상태 화면 중단
- [x] Google 작업 직렬화(가져오기·삭제·연동 확인이 같은 탭을 동시에 쓰지 않음), 테스트 추가(25개 통과) — 2026-12-06 20:32
- [x] 가져오기 배치 사이마다 due 삭제 처리, daemon 시작 시 가져오기 이어서 실행 → tmux는 `daemon`만 — 2026-12-06 20:32
- [x] 실데이터 dry-run 전체 경로: 서버 실행 → due 141 → 사이드카 확인 141/141 성공 → 보고 → pending 141, 오류 0 — 2026-12-06 20:32
- [x] daemon 재시작 후 상태 화면 응답, 가져오기 재개(1,707장) — 2026-12-06 20:32
- [ ] 실제 삭제 1장 시험(dry-run 해제 전) — 사용자 확인 필요
- [x] PR merge — 2026-12-06 20:32

## Phase 18: 1년 동기화가 중간에 멈추는 문제 (추가)

- 원인: 배치 반복 종료 조건 `pending <= ok + failed` — pending은 배치 후 남은 수인데 이번 배치 수와 비교해 472장 남은 상태에서 종료, 다음 동기화는 다음 날 03시
- [x] 종료 조건을 `pending === 0`(또는 0장 성공·디스크 중단)으로 수정 — 2026-12-06 22:24
- [x] 데몬 재시작 후 남은 472장 가져오기 확인(실패 0) — 2026-12-06 22:46
- [x] PR #17 merge — 2026-12-06 22:25

## Phase 19: 삭제 대기열 "Delete now" (추가)

- [x] 삭제 대기열 화면에 "Delete now" 버튼(관리자만): 확인 창 → 기존 `POST /cleanup/run` 실행 → 목록 새로고침(상태가 "Waiting for Google Photos"로 바뀜) — 2026-12-07 12:20
- [x] Google 연결 항목은 사이드카가 다음 확인(최대 10분) 때 Google 휴지통으로 이동, dry-run이면 아무것도 지우지 않음 — 2026-12-07 12:20
  - (추가) 실측: 141장 처리에 약 35분(대기 최대 10분 + 장당 10~15초) → 확인 창 문구를 "몇 분 안에"에서 "1장씩, 시간이 걸릴 수 있음"으로 수정
- [x] 테스트: 취소 시 실행 안 함·확인 시 1회 실행·목록 새로고침·비관리자 숨김(333개 통과, 3회 반복, 관리자 조건·새로고침을 빼면 실패 확인) — 2026-12-07 12:20
- [x] 실브라우저 e2e(Tailscale, dry-run): 확인 창 문구, 취소 시 요청 0건, 확인 시 POST 1건, 141개 → due — 2026-12-07 12:20

## Phase 20: Delete now 진행상황 웹 표시 (추가)

- 원인: 사이드카가 결과를 모두 끝낸 뒤 한꺼번에 보고 → 끝날 때까지(141장 약 35분) 웹 상태가 그대로. 중간에 Immich가 재시작되면 그 회차 결과 전부 유실(실제로 `fetch failed` 발생)
- [x] 사이드카: 1장 처리할 때마다 바로 보고(유실 범위도 1장으로 축소), 테스트(25개 통과) — 2026-12-07 13:10
- [x] 삭제 대기열 화면: due 항목이 있으면 5초마다 자동 새로고침 + "Google Photos에서 1장씩 삭제 중: N장 남음" 안내, 없으면 숨김·폴링 중지. 테스트(336개 통과, 3회 반복) — 2026-12-07 13:10
- [x] 실브라우저 e2e(Tailscale, dry-run, 새로고침 없이): 13:05 141 → 13:07 140·138·136·134·131로 자동 감소 — 2026-12-07 13:10

## Phase 21: Delete now 선택 삭제 (추가)

- [x] 서버: `POST /cleanup/run`에 선택 항목 `ids`(선택, 1개 이상 UUID) — 없으면 기존처럼 전체, 있으면 삭제 권한 확인 후 그 항목만 실행. OpenAPI·SDK·SQL 쿼리 파일 재생성 — 2026-12-07 13:30
- [x] 삭제 대기열 화면: 항목별 체크박스·"Select all"(관리자, Queued 항목만 선택 가능), 선택 시 버튼이 "Delete N now", 실행 후 선택 해제 — 2026-12-07 13:30
- [x] 테스트: 서버 39개(선택 실행·권한 거부·빈/잘못된 목록 400), 웹 338개(선택만 전송·진행 중 항목 비활성·전체 선택), 3회 반복, 선택 ids를 빼면 실패 확인 — 2026-12-07 13:30
- [x] 실브라우저 e2e(dry-run): 1개 선택 → "Delete 1 now" → 요청 `{"ids":[1개]}` → due 1·pending 140 — 2026-12-07 13:30

## Phase 22: 삭제 대기열 화면의 dry-run 스위치 (추가)

- [x] `/cleanup/queue` 상단에 관리자용 "Dry run" 스위치: 끌 때는 경고 확인 창(취소하면 스위치 복귀), 켤 때는 바로 적용. 기존 관리자 설정 저장(`updateAdminConfigMutation`)으로 `cleanup.dryRun`만 변경 — 2026-12-07 13:45
- [x] 테스트: 취소 시 저장 안 함·확인 시 false 저장·켤 때 확인 없이 true 저장·비관리자 숨김(341개 통과, 3회 반복) — 2026-12-07 13:45
- [x] 실브라우저 e2e: 스위치 켜짐 표시 → 끄기 → 확인 창 문구 → 취소 → 스위치 그대로, 설정 쓰기 0건(실제 끄기는 사용자 결정) — 2026-12-07 13:45
