# 운영 (이 Mac)

## 구성

| 구성요소 | 실행 위치 | 주소 |
|---|---|---|
| Postgres·Valkey·ML | Colima(Docker), `mac/docker-compose.yml` (프로젝트 `immich-mac`) | 127.0.0.1:15432 / 16379 / 3003 |
| Immich 서버+웹 | 호스트 Node, tmux `immich`, `mac/start-server.sh` | 127.0.0.1:2283 |
| 외부 접속 | `tailscale serve --https=8456` (tailnet 전용), `/gphotos` 경로는 사이드카 원격 로그인 화면 | https://<tailnet 호스트>:8456 |
| gphotos-sidecar | 호스트 Node, tmux `gphotos-sidecar` (`node src/main.ts daemon`) | 원격 로그인 127.0.0.1:58457, Chrome CDP 127.0.0.1:9333 |

- 비밀값: `~/Library/Application Support/immich-mac/env` (600) — `DB_PASSWORD`, 초기 관리자 계정
- 사이드카 설정·상태: `~/Library/Application Support/gphotos-sidecar/` (`config.json`의 `apiKey`, `state.json`, `actions.log`, Chrome 프로필)
- 사진 저장: `~/Immich/library` (`IMMICH_MEDIA_LOCATION`로 변경 가능)
- 웹 빌드·지오데이터: `~/.local/share/immich-build/{www,geodata}`

## 시작·재시작

```sh
colima start                                   # 재부팅 후
docker compose -f mac/docker-compose.yml --env-file ~/Library/Application\ Support/immich-mac/env up -d
tmux new -d -s immich -c ~/Work/immich ./mac/start-server.sh
tmux new -d -s gphotos-sidecar -c ~/Work/immich/gphotos-sidecar 'node src/main.ts daemon'
```

- 코드 갱신 후: `./mac/build.sh` → tmux `immich` 재시작 (웹 파일을 바꾸면 실행 중인 서버를 재시작해야 함)
- 지오데이터가 없으면 공식 이미지에서 복사: `docker create ghcr.io/immich-app/immich-server:release` → `docker cp <id>:/build/geodata ~/.local/share/immich-build/`

## 클린업

- 대기열 실행: 6시간마다(`cleanup.cronExpression`), 1회 300개(`cleanup.runLimit`)
- `cleanup.dryRun` 기본 켜짐: 아무것도 지우지 않고 로그만. 끄기: 관리자 설정 API `PUT /api/system-config`의 `cleanup.dryRun=false`
- 즉시 실행(관리자): `POST /api/cleanup/run`
- 복구: Immich 휴지통 30일, Google Photos 휴지통 60일

## Google 로그인

- 웹: 클린업 화면의 "Google Photos" 버튼 → `/gphotos/`(Immich 관리자 로그인 필요)
  - "Google 로그인 화면 열기" → 서버 Chrome 화면에서 로그인(클릭·입력, 휴대폰은 아래 입력칸) → "연동 확인"
  - "최근 1년 가져오기": 1회 상한(`syncLimit`)씩 끝날 때까지 반복
- 경로 공개(한 번만): `tailscale serve --bg --https=8456 --set-path /gphotos http://127.0.0.1:58457`
- 터미널 대안: `node src/main.ts status`로 확인, `loggedIn: false`면 `node src/main.ts login` 후 Mac 화면의 Chrome 창에서 로그인
- 동기화 범위 기본: 최근 365일(`syncDays`), 1회 최대 500장(`syncLimit`)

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
