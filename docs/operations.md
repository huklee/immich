# 운영 (이 Mac)

## 구성

| 구성요소 | 실행 위치 | 주소 |
|---|---|---|
| Postgres·Valkey·ML | Colima(Docker), `mac/docker-compose.yml` (프로젝트 `immich-mac`) | 127.0.0.1:15432 / 16379 / 3003 |
| Immich 서버+웹 | 호스트 Node, tmux `immich`, `mac/start-server.sh` | 127.0.0.1:2283 |
| 외부 접속 | `tailscale serve --https=8456` (tailnet 전용), `/gphotos` 경로는 사이드카 상태 화면 | https://<tailnet 호스트>:8456 |
| gphotos-sidecar | 호스트 Node, tmux `gphotos-sidecar` (`node src/main.ts daemon`) | 상태 화면 127.0.0.1:58457, Chrome CDP 127.0.0.1:9333 |

- 비밀값: `~/Library/Application Support/immich-mac/env` (600) — `DB_PASSWORD`, 초기 관리자 계정
- 사이드카 설정·상태: `~/Library/Application Support/gphotos-sidecar/` (`config.json`의 `apiKey`, `state.json`, `actions.log`, Chrome 프로필)
- 사진 저장: `~/Immich/library` (`IMMICH_MEDIA_LOCATION`로 변경 가능)
- 웹 빌드·지오데이터: `~/.local/share/immich-build/{www,geodata}`

## 시작·재시작

```sh
colima start --memory 2                        # 재부팅 후 (VM 2GB: 4GB면 8GB Mac이 스왑으로 느려져 Google Photos가 멈춤)
docker compose -f mac/docker-compose.yml --env-file ~/Library/Application\ Support/immich-mac/env up -d
tmux new -d -s immich -c ~/Work/immich ./mac/start-server.sh
tmux new -d -s gphotos-sidecar -c ~/Work/immich/gphotos-sidecar 'node src/main.ts daemon'
```

- 코드 갱신 후: `./mac/build.sh` → tmux `immich` 재시작 (웹 파일을 바꾸면 실행 중인 서버를 재시작해야 함)
- 지오데이터가 없으면 공식 이미지에서 복사: `docker create ghcr.io/immich-app/immich-server:release` → `docker cp <id>:/build/geodata ~/.local/share/immich-build/`

## 클린업

- 대기열 실행: 6시간마다(`cleanup.cronExpression`), 1회 300개(`cleanup.runLimit`)
- 흐름: 대기열 → 서버 실행 시 Google 연결된 항목은 "Google 대기"(due) → 사이드카 daemon이 10분마다(동기화 중이면 배치 사이마다) Google에서 휴지통 이동 → 성공 보고 시 Immich 휴지통. 사이드카는 `daemon`만 실행(가져오기 이어하기·상태 화면·삭제 처리 모두 포함)
- `cleanup.dryRun` 기본 켜짐: 아무것도 지우지 않고 로그만. 끄기: 삭제 대기열 화면(`/cleanup/queue`)의 "Dry run" 스위치(관리자, 확인 창) 또는 관리자 설정 API의 `cleanup.dryRun=false`
- 즉시 실행(관리자): 삭제 대기열 화면의 "Delete now" 버튼(확인 창 후 실행, 체크박스로 고르면 그 항목만 "Delete N now") 또는 `POST /api/cleanup/run`. Google 연결 항목은 사이드카가 다음 확인(최대 10분) 때부터 1장씩 처리(장당 약 10~15초, 141장에 약 35분)
- 실패: 사진마다 최대 5회 재시도, 그래도 안 되면(또는 로그인 끊김·중단) "Queued"로 돌아가고 오류 문구 표시 → 다음 실행이나 Delete now로 다시 시도
- 진행상황: 삭제 대기열 화면 상단에 "N items left"가 표시되고 5초마다 갱신(사이드카가 1장마다 보고)
- 복구: Immich 휴지통 30일, Google Photos 휴지통 60일

## Google 로그인

- 로그인은 Mac에서 직접(화면 중계는 느려서 폐기): 사이드카용 Chrome 창(평소 Chrome과 별개 프로필)에서 Google 로그인
  - 창이 없으면 `cd ~/Work/immich/gphotos-sidecar && node src/main.ts login`
- 웹 상태 화면: 클린업 화면의 "Google Photos" 버튼 → `/gphotos/`(Immich 관리자만) — 연동 상태, "연동 확인", 동기화 기간(월별 막대 위 드래그·손잡이·프리셋 또는 정확한 날짜, 종료일 비우면 오늘까지) → "이 기간으로 동기화"(1회 상한 `syncLimit`씩 끝날 때까지 반복). 화면은 Immich 테마·글꼴을 따름
  - 기간을 바꾸면 먼저 개수를 미리 보여 주고 확인 후 진행. 기간 밖이 된 **사이드카가 가져온 사진만** Immich 휴지통으로(복구 가능, Google Photos·폰 업로드 사진은 그대로, 삭제 대기열에서도 빠짐). 다시 기간 안에 들면 다음 동기화가 휴지통에서 복원
  - 기간은 `state.json`의 `range`에 저장되고 매일 자동 동기화도 이 기간을 따름(없으면 최근 `syncDays`일)
  - "기간별 사진" 트리맵: **Google Photos 전체** 기준. 연도 → 월 → 일로 칸을 눌러 들어가고(확대 애니메이션), 위 경로나 Esc로 올라옴. 크기는 용량/장수 전환, 동기화 기간 안·밖 색, 빗금은 아직 Immich에 없는 기간. 용량은 Immich에 있는 사진은 실제 원본 크기, 나머지는 같은 종류(사진/동영상) 평균으로 추정("약")
  - Google 전체 목록: 사이드카가 타임라인을 끝까지 스크롤해 라벨(ID·촬영 시각·동영상 여부)만 읽음, 다운로드 없음(약 30장/초). `library.json`에 저장, 매일 동기화 뒤 20시간 넘었으면 다시 읽음. 화면의 "Google 전체 다시 읽기" 또는 `node src/main.ts scan`
- 경로 공개(한 번만): `tailscale serve --bg --https=8456 --set-path /gphotos http://127.0.0.1:58457`
- 터미널 확인: `node src/main.ts status`
- 동기화 범위 기본: 최근 365일(`syncDays`), 1회 최대 500장(`syncLimit`)
- 속도(이 Mac 실측): 타임라인 목록 약 2분(1년 3,667장), 사진당 약 2초 → 1년 약 2시간
- 타임아웃이 잦으면: `memory_pressure`·`sysctl vm.swapusage`로 스왑 확인, Colima 메모리·다른 앱 줄이기. 사이드카 Chrome이 Rosetta(x86_64)로 떠 있지 않은지 확인(`vmmap --summary <pid> | grep "Code Type"`)

## 테스트

```sh
mise //server:test --run                       # server unit
mise //server:test-medium --run                # Docker 필요, 끝나면 남은 테스트 컨테이너 정리
cd web && pnpm exec vitest --run               # web unit
cd gphotos-sidecar && npm test                 # 사이드카(모의 Google·Immich)
```

- e2e는 운영 DB를 초기화하므로 별도 인스턴스에서만: Postgres `127.0.0.1:5435`, 서버 `IMMICH_PORT=2285`, 그다음
  `VITEST_DISABLE_DOCKER_SETUP=true pnpm exec vitest --run src/specs/server/api/cleanup.e2e-spec.ts`,
  `PLAYWRIGHT_DISABLE_WEBSERVER=1 pnpm exec playwright test --project=web` (e2e 폴더, `test-assets/albums` 폴더 필요)
