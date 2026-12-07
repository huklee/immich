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
  form { display: flex; flex-wrap: wrap; align-items: end; gap: 8px; }
  label { display: flex; flex-direction: column; gap: 2px; font-size: 13px; color: var(--muted); }
  input[type=date] { font: inherit; color: var(--fg); background: transparent; border: 1px solid var(--line); border-radius: 8px; padding: 4px 8px; }
  input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .note { color: var(--muted); font-size: 13px; margin: 0; }
</style>
</head>
<body>
<main>
  <h1>Google Photos 연동</h1>
  <p id="status">상태 확인 중…</p>
  <div class="row">
    <button id="check">연동 확인</button>
  </div>
  <h2 style="font-size:16px;margin:8px 0 0">동기화 기간</h2>
  <form id="range">
    <label>시작일<input type="date" id="from" required></label>
    <label>종료일(비우면 오늘까지)<input type="date" id="to"></label>
    <button id="sync" class="primary" type="submit">이 기간으로 동기화</button>
  </form>
  <p class="note">기간 밖에 있는, Google에서 가져온 사진은 Immich 휴지통으로 옮깁니다(복구 가능). Google Photos에서는 아무것도 지우지 않습니다. 매일 자동 동기화도 이 기간을 따릅니다.</p>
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
  const post = (path, body) =>
    fetch(base + path, { method: 'POST', ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) }).then((r) => r.json().then((json) => (r.ok ? json : Promise.reject(new Error(json.error || r.status)))));
  let loggedIn = null;
  let filled = false;

  const render = (s) => {
    const login = loggedIn ?? s.loggedIn;
    const state = login === true ? '<b class="ok">연동됨</b>' : login === false || s.loginRequired ? '<b class="warn">로그인 필요</b>' : '확인 안 됨';
    const last = s.lastSync ? ' · 마지막 동기화 ' + new Date(s.lastSync.at).toLocaleString() + ' (' + s.lastSync.ok + '장' + (s.lastSync.failed ? ', 실패 ' + s.lastSync.failed : '') + ')' : '';
    const error = s.lastSync && s.lastSync.error ? ' · 오류: ' + s.lastSync.error : '';
    const range = s.range ? ' · 기간 ' + s.range.from + ' ~ ' + (s.range.to || '오늘') : '';
    $('status').innerHTML = state + ' · 가져온 사진 ' + s.imported + '장' + range + last + (s.syncing ? ' · <b>가져오는 중…</b>' : '') + error;
    $('sync').disabled = !!s.syncing;
    if (!filled && s.range) {
      filled = true;
      $('from').value = s.range.from;
      $('to').value = s.range.to || '';
    }
  };
  const refresh = () => fetch(base + 'status').then((r) => r.json()).then(render).catch(() => {});
  refresh();
  setInterval(refresh, 3000);

  $('check').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try { loggedIn = (await post('check')).loggedIn; await refresh(); } catch (err) { $('status').textContent = '확인 실패: ' + err.message; }
    e.target.disabled = false;
  });
  $('range').addEventListener('submit', async (e) => {
    e.preventDefault();
    const range = { from: $('from').value, to: $('to').value || undefined };
    $('sync').disabled = true;
    try {
      const { remove } = await post('preview', range);
      const span = range.from + ' ~ ' + (range.to || '오늘');
      const message = span + ' 사진을 Google Photos에서 가져옵니다.' +
        (remove > 0 ? '\\n\\n기간 밖의 가져온 사진 ' + remove + '장은 Immich 휴지통으로 옮깁니다(복구 가능, Google Photos는 그대로).' : '\\n\\nImmich에서 옮길 사진은 없습니다.') +
        '\\n\\n진행할까요?';
      if (confirm(message)) {
        await post('sync', range);
      }
    } catch (err) {
      $('status').textContent = '실행 실패: ' + err.message;
    }
    await refresh();
  });
</script>
</body>
</html>
`;
