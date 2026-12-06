export const webPage = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Google Photos 연동</title>
<style>
  :root { color-scheme: light dark; --bg: #fff; --fg: #1f2328; --muted: #6b7280; --line: #d1d5db; --accent: #4250af; --ok: #15803d; --warn: #b45309; }
  @media (prefers-color-scheme: dark) { :root { --bg: #111318; --fg: #e5e7eb; --muted: #9ca3af; --line: #374151; --accent: #adcbfa; --ok: #4ade80; --warn: #fbbf24; } }
  body { margin: 0; background: var(--bg); color: var(--fg); font: 15px/1.6 system-ui, -apple-system, sans-serif; }
  main { max-width: 640px; margin: 0 auto; padding: 16px; display: flex; flex-direction: column; gap: 12px; }
  h1 { font-size: 20px; margin: 0; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; }
  button { font: inherit; padding: 6px 14px; border-radius: 999px; border: 1px solid var(--line); background: transparent; color: var(--fg); cursor: pointer; }
  button.primary { background: var(--accent); border-color: var(--accent); color: var(--bg); }
  button:disabled { opacity: .5; cursor: default; }
  button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  #status { color: var(--muted); margin: 0; }
  #status b.ok { color: var(--ok); } #status b.warn { color: var(--warn); }
  ol { margin: 0; padding-left: 20px; }
  code { font-size: 13px; overflow-wrap: anywhere; }
</style>
</head>
<body>
<main>
  <h1>Google Photos 연동</h1>
  <p id="status">상태 확인 중…</p>
  <div class="row">
    <button id="check">연동 확인</button>
    <button id="sync" class="primary">최근 1년 가져오기</button>
  </div>
  <h2 style="font-size:16px;margin:8px 0 0">Google 로그인 (서버 Mac에서 한 번)</h2>
  <ol>
    <li>Mac에서 사이드카용 Chrome 창을 찾습니다(평소 쓰는 Chrome과 별개). 없으면 터미널에서 <code>cd ~/Work/immich/gphotos-sidecar &amp;&amp; node src/main.ts login</code></li>
    <li>그 창에서 Google에 로그인하고 Google Photos 사진 목록이 보이면 끝</li>
    <li>여기서 "연동 확인" → "최근 1년 가져오기"</li>
  </ol>
</main>
<script>
  const base = location.pathname.endsWith('/') ? location.pathname : location.pathname + '/';
  const $ = (id) => document.getElementById(id);
  const post = (path) =>
    fetch(base + path, { method: 'POST' }).then((r) => r.json().then((json) => (r.ok ? json : Promise.reject(new Error(json.error || r.status)))));
  let loggedIn = null;

  const render = (s) => {
    const login = loggedIn ?? s.loggedIn;
    const state = login === true ? '<b class="ok">연동됨</b>' : login === false || s.loginRequired ? '<b class="warn">로그인 필요</b>' : '확인 안 됨';
    const last = s.lastSync ? ' · 마지막 동기화 ' + new Date(s.lastSync.at).toLocaleString() + ' (' + s.lastSync.ok + '장' + (s.lastSync.failed ? ', 실패 ' + s.lastSync.failed : '') + ')' : '';
    const error = s.lastSync && s.lastSync.error ? ' · 오류: ' + s.lastSync.error : '';
    $('status').innerHTML = state + ' · 가져온 사진 ' + s.imported + '장 · 기준일 ' + s.cutoff.slice(0, 10) + last + (s.syncing ? ' · <b>가져오는 중…</b>' : '') + error;
    $('sync').disabled = !!s.syncing;
  };
  const refresh = () => fetch(base + 'status').then((r) => r.json()).then(render).catch(() => {});
  refresh();
  setInterval(refresh, 3000);

  $('check').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try { loggedIn = (await post('check')).loggedIn; await refresh(); } catch (err) { $('status').textContent = '확인 실패: ' + err.message; }
    e.target.disabled = false;
  });
  $('sync').addEventListener('click', () => post('sync').then(refresh).catch((e) => { $('status').textContent = '실행 실패: ' + e.message; }));
</script>
</body>
</html>
`;
