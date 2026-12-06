export const remotePage = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Google Photos 연동</title>
<style>
  :root { color-scheme: light dark; --bg: #fff; --fg: #1f2328; --muted: #6b7280; --line: #d1d5db; --accent: #4250af; --ok: #15803d; --warn: #b45309; }
  @media (prefers-color-scheme: dark) { :root { --bg: #111318; --fg: #e5e7eb; --muted: #9ca3af; --line: #374151; --accent: #adcbfa; --ok: #4ade80; --warn: #fbbf24; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--fg); font: 15px/1.5 system-ui, -apple-system, sans-serif; }
  main { max-width: 1280px; margin: 0 auto; padding: 16px; display: flex; flex-direction: column; gap: 12px; }
  h1 { font-size: 20px; margin: 0; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  button { font: inherit; padding: 6px 14px; border-radius: 999px; border: 1px solid var(--line); background: transparent; color: var(--fg); cursor: pointer; }
  button.primary { background: var(--accent); border-color: var(--accent); color: var(--bg); }
  button:disabled { opacity: .5; cursor: default; }
  button:focus-visible, input:focus-visible, #screen:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  #status { color: var(--muted); }
  #status b.ok { color: var(--ok); } #status b.warn { color: var(--warn); }
  #screen { width: 100%; border: 1px solid var(--line); border-radius: 8px; min-height: 200px; display: block; touch-action: manipulation; cursor: pointer; background: #0001; }
  input[type=text], input[type=password] { flex: 1; min-width: 160px; font: inherit; padding: 6px 10px; border-radius: 8px; border: 1px solid var(--line); background: transparent; color: var(--fg); }
  .hint { color: var(--muted); font-size: 13px; margin: 0; }
</style>
</head>
<body>
<main>
  <h1>Google Photos 연동</h1>
  <p id="status">상태 확인 중…</p>
  <div class="row">
    <button id="open" class="primary">Google 로그인 화면 열기</button>
    <button id="check">연동 확인</button>
    <button id="sync">최근 1년 가져오기</button>
  </div>
  <p class="hint">아래 화면은 서버의 Chrome입니다. 클릭·스크롤하고, 데스크톱에서는 화면을 클릭한 뒤 바로 입력하세요. 휴대폰에서는 아래 입력칸을 쓰세요.</p>
  <img id="screen" tabindex="0" alt="서버 Chrome 화면">
  <form id="typing" class="row">
    <input id="text" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="입력할 내용">
    <label class="row"><input id="hide" type="checkbox"> 가리기</label>
    <button type="submit">입력</button>
    <button type="button" data-key="Enter">Enter</button>
    <button type="button" data-key="Backspace">지우기</button>
    <button type="button" data-key="Tab">Tab</button>
  </form>
</main>
<script>
  const base = location.pathname.endsWith('/') ? location.pathname : location.pathname + '/';
  const $ = (id) => document.getElementById(id);
  const screen = $('screen');
  const post = (path, body = {}) =>
    fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then((r) => r.json().then((json) => (r.ok ? json : Promise.reject(new Error(json.error || r.status)))));
  const input = (body) => post('input', body).catch(() => {});
  let loggedIn = null;

  const render = (s) => {
    const login = loggedIn ?? s.loggedIn;
    const state = login === true ? '<b class="ok">연동됨</b>' : login === false || s.loginRequired ? '<b class="warn">로그인 필요</b>' : '확인 안 됨';
    const last = s.lastSync ? ' · 마지막 동기화 ' + new Date(s.lastSync.at).toLocaleString() + ' (' + s.lastSync.ok + '장' + (s.lastSync.failed ? ', 실패 ' + s.lastSync.failed : '') + ')' : '';
    const error = s.lastSync && s.lastSync.error ? ' · 오류: ' + s.lastSync.error : '';
    $('status').innerHTML = state + ' · 가져온 사진 ' + s.imported + '장 · 기준일 ' + s.cutoff.slice(0, 10) + last + (s.syncing ? ' · <b>가져오는 중…</b>' : '') + error;
    $('sync').disabled = !!s.syncing;
  };

  const events = new EventSource(base + 'events');
  events.addEventListener('frame', (e) => { screen.src = 'data:image/jpeg;base64,' + JSON.parse(e.data).data; });
  events.addEventListener('status', (e) => render(JSON.parse(e.data)));

  const point = (e) => { const r = screen.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
  screen.addEventListener('click', (e) => { screen.focus(); input({ type: 'click', ...point(e) }); });
  screen.addEventListener('wheel', (e) => { e.preventDefault(); input({ type: 'scroll', ...point(e), dy: e.deltaY }); }, { passive: false });
  screen.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    input(e.key.length === 1 ? { type: 'text', text: e.key } : { type: 'key', key: e.key });
  });
  screen.addEventListener('paste', (e) => { e.preventDefault(); input({ type: 'text', text: e.clipboardData.getData('text') }); });

  $('typing').addEventListener('submit', (e) => { e.preventDefault(); if ($('text').value) input({ type: 'text', text: $('text').value }); $('text').value = ''; });
  $('hide').addEventListener('change', (e) => { $('text').type = e.target.checked ? 'password' : 'text'; });
  document.querySelectorAll('[data-key]').forEach((b) => b.addEventListener('click', () => input({ type: 'key', key: b.dataset.key })));

  $('open').addEventListener('click', () => {
    const width = Math.min(Math.max(Math.round(screen.clientWidth || innerWidth), 360), 1280);
    post('open', { width, height: Math.min(Math.round(width * 1.1), 1000) }).catch((e) => alert(e.message));
  });
  $('check').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try { loggedIn = (await post('check')).loggedIn; } catch (err) { $('status').textContent = '확인 실패: ' + err.message; }
    e.target.disabled = false;
  });
  $('sync').addEventListener('click', () => post('sync').catch((e) => alert(e.message)));
</script>
</body>
</html>
`;
