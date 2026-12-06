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
- [ ] git 작성자 noreply 설정, PR #1 merge
  - (추가) 다른 곳에서 Intel Homebrew → `/opt/homebrew` 이전이 진행 중이라 gh 일시 부재

## Phase 1: cleanup 데이터 모델과 점수 (server)

- [ ] 테이블 `cleanup_decision`(assetId PK, keepCount, hiddenUntil, updatedAt)
- [ ] 테이블 `cleanup_queue`(assetId PK, userId, queuedAt, status, attempts, error, updatedAt)
- [ ] migration 생성, `ORDER` 반영
- [ ] `CleanupRepository`: 점수 계산 쿼리(age·burst·size·dup, keep 감쇠, 제외 규칙)
- [ ] 점수 가중치 기본값과 설정 키(`cleanup.weights`)
- [ ] 단위 테스트: 점수 공식, keep 감쇠·숨김
- [ ] medium 테스트: 실제 Postgres에서 제외 규칙(즐겨찾기·잠금·앨범·대기열·숨김)과 정렬
- [ ] SQL 스냅샷(`mise //:sql`) 갱신, PR merge

## Phase 2: cleanup API (server)

- [ ] `GET /cleanup/scopes`: 유형별 1위(폭주한 날·오래된 달·대용량 영상·중복)
- [ ] `GET /cleanup/deck`: 범위 안 점수순 카드, 커서, 중복은 그룹 단위
- [ ] `POST /cleanup/decisions`: keep / delete / skip / undo
- [ ] `GET /cleanup/queue`, `DELETE /cleanup/queue` (취소)
- [ ] 권한(`requireAccess`), 컨트롤러 테스트, 서비스 테스트
- [ ] `mise //:open-api`로 SDK 재생성, PR merge

## Phase 3: 대기열 실행 (server)

- [ ] 설정 `cleanup.enabled`, `cleanup.cron`(기본 `0 */6 * * *`), `cleanup.runLimit`(300), `cleanup.dryRun`(true)
- [ ] 크론 작업: pending → due 전환, Google 매핑 없는 항목은 바로 Immich 휴지통
- [ ] 사이드카용 `GET /cleanup/queue?status=due`, `POST /cleanup/queue/result`
- [ ] 결과 처리: 성공 → 휴지통·done, 실패 → attempts 증가, 3회 → failed
- [ ] 단위·medium 테스트(상태 전이, 상한, dryRun), PR merge

## Phase 4: 스와이프 UI (web)

- [ ] 사이드바·유틸리티 메뉴에 "정리" 추가, 라우트 `/cleanup`
- [ ] 시작 화면: 선택지 카드 3~4개
- [ ] 덱: 터치 스와이프(좌 삭제·우 keep·위 건너뛰기), 키보드, 되돌리기, 20장 미리 불러오기, 범위 끝나면 다음 범위
- [ ] 중복 그룹 카드 + "하나씩 보기" 전환
- [ ] 영상 무음 자동 재생, 카드 정보(촬영일·크기·사유)
- [ ] 대기열 화면: 목록, 다음 실행까지 시간, 개별·전체 취소
- [ ] i18n 키(en.json), 쿼리 키, page/unit 테스트, medium 테스트
- [ ] 폰 너비 레이아웃 확인, PR merge

## Phase 5: 사이드카 기반 (gphotos-sidecar)

- [ ] 패키지 `gphotos-sidecar/`(Node, Playwright, @immich/sdk)
- [ ] 전용 Chrome 프로필 실행 + CDP 연결, 로그인 상태 확인
- [ ] 설정 파일(Immich URL·API 키, 동기화 시작일 기본 최근 1년, 상한), 상태 파일
- [ ] Google 페이지 셀렉터를 한 파일로 모음, 모의 페이지 fixture
- [ ] 단위 테스트, PR merge

## Phase 6: 증분 동기화

- [ ] 스파이크: 실계정 로그인 유지, 최근 항목 1장 원본 다운로드 (사용자 로그인 필요)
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

- [ ] `immich-go` 설치 절차와 실행 스크립트
- [ ] Takeout JSON URL → `gphotos` 매핑 스크립트, 합성 Takeout fixture 테스트
- [ ] PR merge

## Phase 9: 배포·초기 세팅·e2e

- [ ] 운영 실행: Colima 자동 시작, 서버·사이드카 tmux, 저장 경로, 디스크 여유 확인
- [ ] Tailscale HTTPS 공개(기존 ai-research-note 프록시 포트 재사용 검토)
- [ ] 관리자 계정, API 키, cleanup 설정, 사이드카 최근 1년 동기화 시작
- [ ] e2e: API 스펙(cleanup 전 흐름), Playwright web 스펙(스와이프→대기열→실행)
- [ ] e2e: 사이드카 fixture 전 흐름 + 실계정 스모크
- [ ] 운영 문서 `docs/operations.md`, PR merge
