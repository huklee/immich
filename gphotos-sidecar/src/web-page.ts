import { squarify } from './treemap.ts';

// Styled after the Immich web app (logo header, title bar with Back, outlined cards, GoogleSans, #4250af).
export const webPage = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Google Photos · Immich</title>
<link rel="icon" href="/favicon.ico">
<script>
  // Follow the theme chosen in Immich (same origin, same storage key).
  try {
    const theme = JSON.parse(localStorage.getItem('immich-ui-theme') || '"system"');
    if (theme === 'dark' || theme === 'light') document.documentElement.dataset.theme = theme;
  } catch {}
</script>
<style>
  @font-face { font-family: 'GoogleSans'; src: url('fonts/GoogleSans.ttf') format('truetype-variations'); font-weight: 410 900; font-display: swap; }
  :root {
    color-scheme: light;
    --bg: #ffffff; --text: #262626; --strong: #0a0a0a; --muted: #737373; --line: #e5e5e5;
    --primary: #4250af; --on-primary: #ffffff; --primary-soft: #eef0fb; --primary-tint: #dde1f7;
    --card-line: #dfe2f5; --field: #f3f4f6; --field-line: #e5e7eb;
    --bar-out: #d4d4d4; --cell-out: #f2f2f2; --cell-in: #dde1f7;
    --ok: #15803d; --ok-soft: #dcfce7; --warn: #b45309; --warn-soft: #fef3c7; --danger: #b91c1c;
    --shadow: 0 10px 30px rgb(0 0 0 / .12);
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      color-scheme: dark;
      --bg: #0a0a0a; --text: #e5e7eb; --strong: #fafafa; --muted: #a3a3a3; --line: #262626;
      --primary: #adcbfa; --on-primary: #0a0a0a; --primary-soft: #16203a; --primary-tint: #22325a;
      --card-line: #262626; --field: #212121; --field-line: #2e2e2e;
      --bar-out: #3a3a3a; --cell-out: #1a1a1a; --cell-in: #22325a;
      --ok: #4ade80; --ok-soft: #12301d; --warn: #fbbf24; --warn-soft: #3a2a08; --danger: #f87171;
      --shadow: 0 10px 30px rgb(0 0 0 / .6);
    }
  }
  :root[data-theme="dark"] {
    color-scheme: dark;
    --bg: #0a0a0a; --text: #e5e7eb; --strong: #fafafa; --muted: #a3a3a3; --line: #262626;
    --primary: #adcbfa; --on-primary: #0a0a0a; --primary-soft: #16203a; --primary-tint: #22325a;
    --card-line: #262626; --field: #212121; --field-line: #2e2e2e;
    --bar-out: #3a3a3a; --cell-out: #1a1a1a; --cell-in: #22325a;
    --ok: #4ade80; --ok-soft: #12301d; --warn: #fbbf24; --warn-soft: #3a2a08; --danger: #f87171;
    --shadow: 0 10px 30px rgb(0 0 0 / .6);
  }
  * { box-sizing: border-box; }
  html, body { overflow-x: clip; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 15px/1.5 'GoogleSans', system-ui, -apple-system, sans-serif; }
  button, input { font: inherit; color: inherit; }
  a { color: var(--primary); }
  :focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }

  .top { display: flex; align-items: center; gap: 16px; height: 72px; padding: 0 20px; border-bottom: 1px solid var(--line); }
  .logo { display: flex; align-items: center; gap: 8px; color: var(--primary); text-decoration: none; font-size: 26px; font-weight: 500; letter-spacing: -.01em; }
  .logo img { width: 34px; height: 34px; }
  .bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; height: 56px; padding: 0 20px; border-bottom: 1px solid var(--line); }
  .bar h1 { margin: 0; font-size: 17px; font-weight: 450; color: var(--text); }
  .back { display: inline-flex; align-items: center; gap: 6px; color: var(--text); text-decoration: none; font-weight: 500; padding: 6px 10px; border-radius: 999px; }
  .back:hover { background: var(--field); }

  main { max-width: 960px; margin: 0 auto; padding: 24px 16px 48px; display: flex; flex-direction: column; gap: 20px; }
  .card { border: 2px solid var(--card-line); border-radius: 18px; padding: 20px 24px; display: flex; flex-direction: column; gap: 16px; min-width: 0; }
  .card-head { display: flex; flex-wrap: wrap; align-items: start; justify-content: space-between; gap: 12px; }
  .card h2 { margin: 0; font-size: 18px; font-weight: 500; color: var(--primary); }
  .card-head p { margin: 2px 0 0; color: var(--muted); font-size: 14px; }

  .btn { border: 0; border-radius: 999px; padding: 9px 20px; font-weight: 500; cursor: pointer; background: var(--field); color: var(--text); transition: background-color .15s, opacity .15s; }
  .btn:hover { background: var(--primary-tint); }
  .btn.primary { background: var(--primary); color: var(--on-primary); }
  .btn.primary:hover { opacity: .9; }
  .btn:disabled { opacity: .45; cursor: default; }
  .seg { display: inline-flex; padding: 3px; border-radius: 999px; background: var(--field); }
  .seg button { border: 0; background: transparent; border-radius: 999px; padding: 5px 14px; font-size: 14px; cursor: pointer; color: var(--muted); }
  .seg button[aria-pressed="true"] { background: var(--bg); color: var(--primary); font-weight: 500; box-shadow: 0 1px 3px rgb(0 0 0 / .15); }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; }
  .chip { border: 1px solid var(--field-line); background: transparent; border-radius: 999px; padding: 5px 14px; font-size: 14px; cursor: pointer; transition: background-color .15s, border-color .15s; }
  .chip:hover { background: var(--field); }
  .chip[aria-pressed="true"] { background: var(--primary-soft); border-color: var(--primary); color: var(--primary); font-weight: 500; }

  .status { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; }
  .pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 12px; border-radius: 999px; font-size: 14px; font-weight: 500; background: var(--field); color: var(--muted); }
  .pill.ok { background: var(--ok-soft); color: var(--ok); }
  .pill.warn { background: var(--warn-soft); color: var(--warn); }
  .pill.busy::before { content: ''; width: 10px; height: 10px; border-radius: 50%; border: 2px solid currentColor; border-right-color: transparent; animation: spin .8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .facts { color: var(--muted); font-size: 14px; }
  .error { color: var(--danger); font-size: 14px; margin: 0; }
  details { font-size: 14px; color: var(--muted); }
  summary { cursor: pointer; color: var(--text); font-weight: 500; }
  details ol { margin: 8px 0 0; padding-left: 20px; }
  code { font: 13px 'GoogleSansCode', ui-monospace, monospace; overflow-wrap: anywhere; background: var(--field); padding: 1px 6px; border-radius: 6px; }

  .cal { display: grid; grid-template-columns: 52px repeat(12, minmax(0, 1fr)); gap: 4px; user-select: none; touch-action: none; }
  .cal .mh { font-size: 12px; color: var(--muted); text-align: center; }
  .cal .yr { border: 0; background: transparent; text-align: left; font-weight: 500; color: var(--text); padding: 0 6px; border-radius: 8px; cursor: pointer; font-variant-numeric: tabular-nums; }
  .cal .yr:hover { color: var(--primary); background: var(--primary-soft); }
  .mc { height: 40px; border: 0; border-radius: 8px; padding: 0; background: var(--field); color: var(--text); font-size: 12px; font-variant-numeric: tabular-nums; cursor: pointer; transition: background-color .12s, color .12s; }
  .mc:hover { box-shadow: inset 0 0 0 2px var(--primary); }
  .mc.empty { background: transparent; box-shadow: inset 0 0 0 1px var(--field-line); }
  .mc.in { background: var(--primary-tint); color: var(--strong); box-shadow: none; }
  .mc.edge { background: var(--primary); color: var(--on-primary); font-weight: 500; }
  .mc.anchor { box-shadow: 0 0 0 3px var(--primary-tint); }
  .mc:disabled { opacity: .3; cursor: default; box-shadow: none; background: transparent; }
  .summary { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: 16px; padding: 16px 18px; border-radius: 14px; background: var(--primary-soft); }
  .span { font-size: 22px; font-weight: 500; color: var(--strong); margin: 0; font-variant-numeric: tabular-nums; }
  .counts { margin: 4px 0 0; display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 14px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .counts b { color: var(--text); font-weight: 500; }
  .exact { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 14px; color: var(--muted); }
  .exact input { background: var(--field); border: 1px solid var(--field-line); border-radius: 10px; padding: 6px 10px; }
  .note { margin: 0; color: var(--muted); font-size: 13px; }

  #map { position: relative; width: 100%; overflow: hidden; border-radius: 10px; }
  .inner { position: absolute; inset: 0; transform-origin: 0 0; }
  .group { position: absolute; border-radius: 10px; background: var(--field); }
  .group-head { position: absolute; left: 0; right: 0; top: 0; height: 22px; padding: 0 8px; border: 0; background: transparent; text-align: left; font-size: 12px; font-weight: 500; color: var(--text); cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; border-radius: 10px 10px 0 0; }
  .group-head:hover { color: var(--primary); }
  .crumbs { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; font-size: 15px; }
  .crumbs button { border: 0; background: transparent; color: var(--primary); padding: 2px 8px; border-radius: 8px; cursor: pointer; font-weight: 500; }
  .crumbs button:hover { background: var(--primary-soft); }
  .crumbs .sep { color: var(--muted); }
  .crumbs b { padding: 2px 8px; font-weight: 500; color: var(--strong); }
  .cell { position: absolute; overflow: hidden; padding: 6px 8px; border: 0; border-radius: 8px; text-align: left; font-size: 12px; line-height: 1.3; color: var(--text); background: var(--cell-out); display: flex; flex-direction: column; align-items: flex-start; transition: background-color .15s; }
  .cell.in { background: var(--cell-in); }
  .cell.none { background-image: repeating-linear-gradient(135deg, transparent 0 6px, color-mix(in srgb, var(--muted) 22%, transparent) 6px 8px); }
  button.cell { cursor: pointer; }
  button.cell:hover { outline: 2px solid var(--primary); outline-offset: -2px; }
  .cell b, .cell span { white-space: nowrap; }
  .cell b { font-size: 14px; font-weight: 500; }
  .cell span { color: var(--muted); font-variant-numeric: tabular-nums; }
  .legend { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 13px; color: var(--muted); }
  .legend i { display: inline-block; width: 12px; height: 12px; border-radius: 4px; vertical-align: -1px; margin-right: 6px; }

  dialog { border: 0; border-radius: 20px; padding: 24px; width: min(440px, calc(100vw - 32px)); background: var(--bg); color: var(--text); box-shadow: var(--shadow); }
  dialog::backdrop { background: rgb(0 0 0 / .45); }
  dialog h3 { margin: 0 0 12px; font-size: 18px; font-weight: 500; color: var(--primary); }
  dialog p { margin: 0 0 10px; }
  dialog .warn { color: var(--warn); }
  dialog .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 20px; }

  @media (max-width: 640px) {
    .top { height: 60px; } .logo { font-size: 22px; } .logo img { width: 28px; height: 28px; }
    .card { padding: 16px; }
    .summary { grid-template-columns: minmax(0, 1fr); }
    .cal { grid-template-columns: 34px repeat(12, minmax(0, 1fr)); gap: 2px; }
    .mc { height: 32px; font-size: 10px; border-radius: 6px; }
    .cal .mh { font-size: 10px; }
    .cal .yr { font-size: 12px; padding: 0; }
    .span { font-size: 19px; }
  }
  @media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
</style>
</head>
<body>
<header class="top"><a class="logo" href="/"><img src="/icon.svg" alt="">immich</a></header>
<div class="bar"><h1>Google Photos 연동</h1><a class="back" href="/cleanup">← Back</a></div>
<main>
  <section class="card" aria-labelledby="h-status">
    <div class="card-head">
      <div><h2 id="h-status">연결 상태</h2><p>Google Photos에서 Immich로 사진을 가져오는 사이드카</p></div>
      <button id="check" class="btn">연동 확인</button>
    </div>
    <div class="status"><span id="login" class="pill">확인 중…</span><span id="facts" class="facts"></span></div>
    <p id="error" class="error" hidden></p>
    <details>
      <summary>Google 로그인 방법 (서버 Mac에서 한 번)</summary>
      <ol>
        <li>Mac에서 사이드카용 Chrome 창을 찾습니다(평소 쓰는 Chrome과 별개). 없으면 터미널에서 <code>cd ~/Work/immich/gphotos-sidecar &amp;&amp; node src/main.ts login</code></li>
        <li>그 창에서 Google에 로그인하고 Google Photos 사진 목록이 보이면 끝</li>
        <li>여기서 "연동 확인"을 누른 뒤 아래에서 기간을 고르고 동기화</li>
      </ol>
    </details>
  </section>

  <section class="card" aria-labelledby="h-range">
    <div class="card-head">
      <div><h2 id="h-range">동기화 기간</h2><p>월을 끌어서 고르거나, 시작 월과 끝 월을 차례로 누르세요. 연도를 누르면 그 해 전체</p></div>
    </div>
    <div class="chips" id="presets">
      <button class="chip" data-months="3">최근 3개월</button>
      <button class="chip" data-months="6">6개월</button>
      <button class="chip" data-months="12">1년</button>
      <button class="chip" data-months="24">2년</button>
      <button class="chip" data-months="36">3년</button>
      <button class="chip" data-months="all">전체</button>
    </div>
    <div class="cal" id="cal" role="group" aria-label="연도별 달력에서 동기화 기간 선택"></div>
    <form id="range" class="summary">
      <div>
        <p class="span" id="span">–</p>
        <p class="counts" id="counts"></p>
      </div>
      <button id="sync" class="btn primary" type="submit">이 기간으로 동기화</button>
      <div class="exact">정확한 날짜
        <input type="date" id="from" required aria-label="시작일"> ~
        <input type="date" id="to" aria-label="종료일(비우면 오늘까지)"> <span>비우면 오늘까지</span>
      </div>
    </form>
    <p class="note">칸의 숫자는 Google Photos에 있는 그 달의 사진 수입니다. 기간 밖이 되는, Google에서 가져온 사진은 Immich 휴지통으로 옮깁니다(복구 가능). Google Photos에서는 아무것도 지우지 않으며, 매일 자동 동기화도 이 기간을 따릅니다.</p>
  </section>

  <section class="card" aria-labelledby="h-map">
    <div class="card-head">
      <div><h2 id="h-map">기간별 사진</h2><p id="scanInfo">Google Photos 전체 기준</p></div>
      <div class="row" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center"><div class="seg" role="group" aria-label="칸 크기 기준"><button id="byBytes" aria-pressed="true">용량</button><button id="byCount" aria-pressed="false">장수</button></div><button id="rescan" class="btn">Google 전체 다시 읽기</button></div>
    </div>
    <nav class="crumbs" id="crumbs" aria-label="보고 있는 기간"></nav>
    <p class="facts" id="total" style="margin:-8px 0 0"></p>
    <div id="map" role="group" aria-label="기간별 사진 트리맵"></div>
    <div class="legend"><span><i style="background:var(--cell-in)"></i>선택한 기간</span><span><i style="background:var(--cell-out)"></i>기간 밖</span><span><i class="cell none" style="position:static;padding:0"></i>아직 Immich에 없음</span><span>칸을 누르면 더 자세히, Esc로 한 단계 위로</span></div>
  </section>
</main>

<dialog id="confirm">
  <h3>이 기간으로 동기화할까요?</h3>
  <p id="cSpan"></p>
  <p id="cRemove"></p>
  <div class="actions"><button class="btn" id="cCancel" type="button">취소</button><button class="btn primary" id="cOk" type="button">동기화</button></div>
</dialog>

<script>
  const base = location.pathname.endsWith('/') ? location.pathname : location.pathname + '/';
  const $ = (id) => document.getElementById(id);
  const post = (path, body) =>
    fetch(base + path, { method: 'POST', ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) }).then((r) => r.json().then((json) => (r.ok ? json : Promise.reject(new Error(json.error || r.status)))));
  ${squarify.toString()}
  const pad = (n) => String(n).padStart(2, '0');
  const dayOf = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const size = (b) => (b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.round(b / 1e3) + ' KB');
  const longDay = (s) => Number(s.slice(0, 4)) + '년 ' + Number(s.slice(5, 7)) + '월 ' + Number(s.slice(8, 10)) + '일';
  const sum = (list, key) => list.reduce((total, m) => total + m[key], 0);
  const thisMonth = dayOf(new Date()).slice(0, 7);

  let days = [];
  let stats = [];
  let byMonth = new Map();
  let scannedAt = null;
  let wasScanning = false;
  let months = [];
  let metric = 'bytes';
  let loggedIn = null;
  let saved = null;
  let filled = false;

  // ---- status ----
  const render = (s) => {
    const login = loggedIn ?? s.loggedIn;
    const pill = $('login');
    pill.className = 'pill' + (s.syncing ? ' busy' : login === true ? ' ok' : login === false || s.loginRequired ? ' warn' : '');
    pill.textContent = s.syncing ? '가져오는 중…' : login === true ? '연동됨' : login === false || s.loginRequired ? '로그인 필요' : '확인 안 됨';
    const last = s.lastSync ? ' · 마지막 동기화 ' + new Date(s.lastSync.at).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' (' + s.lastSync.ok + '장' + (s.lastSync.failed ? ', 실패 ' + s.lastSync.failed : '') + ')' : '';
    const range = s.range ? ' · 저장된 기간 ' + s.range.from + ' ~ ' + (s.range.to || '오늘') : '';
    $('facts').textContent = '가져온 사진 ' + Number(s.imported).toLocaleString() + '장' + range + last;
    $('error').hidden = !(s.lastSync && s.lastSync.error);
    $('error').textContent = s.lastSync && s.lastSync.error ? '오류: ' + s.lastSync.error : '';
    $('sync').disabled = !!s.syncing;
    saved = s.range || null;
    const scan = s.scan || {};
    const running = scan.running !== null && scan.running !== undefined;
    $('rescan').disabled = running;
    $('scanInfo').textContent = running
      ? 'Google 타임라인 읽는 중… ' + Number(scan.running).toLocaleString() + '장 (다운로드 없음)'
      : scan.last && scan.last.error
        ? '읽기 실패: ' + scan.last.error
        : scannedAt || (scan.last && scan.last.at)
          ? 'Google Photos 전체 기준 · ' + new Date(scannedAt || scan.last.at).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }) + '에 읽음'
          : 'Google Photos 전체를 아직 읽지 않았습니다';
    if (wasScanning && !running) loadStats();
    wasScanning = running;
    if (!filled && s.range) {
      filled = true;
      $('from').value = s.range.from;
      $('to').value = s.range.to || '';
      update();
    }
  };
  const refresh = () => fetch(base + 'status').then((r) => r.json()).then(render).catch(() => {});
  refresh();
  setInterval(refresh, 3000);
  $('check').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try { loggedIn = (await post('check')).loggedIn; await refresh(); } catch (err) { $('error').hidden = false; $('error').textContent = '확인 실패: ' + err.message; }
    e.target.disabled = false;
  });

  // ---- range model: the date inputs are the source of truth, the calendar edits them by month ----
  const monthIndex = (day) => months.indexOf(day.slice(0, 7));
  // Rows: years that have photos, the years of the chosen dates, and the last two years.
  const buildMonths = () => {
    const now = Number(thisMonth.slice(0, 4));
    const years = new Set([now - 1, now, ...stats.map((m) => Number(m.month.slice(0, 4)))]);
    for (const value of [$('from').value, $('to').value]) if (value) years.add(Number(value.slice(0, 4)));
    months = [];
    for (const y of [...years].sort((a, b) => a - b)) {
      for (let m = 1; m <= 12; m++) months.push(y + '-' + pad(m));
    }
  };
  const selection = () => {
    const from = $('from').value;
    const to = $('to').value;
    return { start: from ? Math.max(0, monthIndex(from)) : 0, end: to ? monthIndex(to) : months.indexOf(thisMonth) };
  };
  const inRange = (month) => {
    const from = $('from').value.slice(0, 7);
    return !!from && month >= from && month <= ($('to').value || '9999-12').slice(0, 7);
  };
  const setMonths = (start, end) => {
    const a = Math.min(start, end);
    const b = Math.max(start, end);
    $('from').value = months[a] + '-01';
    if (months[b] >= thisMonth) {
      $('to').value = '';
    } else {
      const last = new Date(Number(months[b].slice(0, 4)), Number(months[b].slice(5, 7)), 0);
      $('to').value = dayOf(last);
    }
    update();
  };

  // ---- calendar: one row per year, one cell per month; drag, or click a start then an end ----
  let anchor = null;
  let dragFrom = null;
  const compact = (n) => (n >= 10000 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n));
  const drawCalendar = () => {
    const { start, end } = selection();
    const cells = [Object.assign(document.createElement('span'), { className: 'mh' })];
    for (let k = 1; k <= 12; k++) cells.push(Object.assign(document.createElement('span'), { className: 'mh', textContent: k + '월' }));
    for (let i = 0; i < months.length; i += 12) {
      const y = months[i].slice(0, 4);
      const year = Object.assign(document.createElement('button'), { type: 'button', className: 'yr', textContent: y, title: y + '년 전체 선택' });
      year.dataset.year = y;
      cells.push(year);
      for (let j = i; j < i + 12; j++) {
        const m = months[j];
        const stat = byMonth.get(m);
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'mc' + (j >= start && j <= end ? ' in' : '') + (j === start || j === end ? ' edge' : '') + (j === anchor ? ' anchor' : '') + (stat ? '' : ' empty');
        cell.dataset.i = String(j);
        cell.disabled = m > thisMonth;
        cell.textContent = stat ? compact(stat.count) : '';
        cell.title = Number(y) + '년 ' + Number(m.slice(5)) + '월: ' + (stat ? stat.count.toLocaleString() + '장 · ' + (stat.estimated ? '약 ' : '') + size(stat.bytes) : '사진 없음');
        cell.setAttribute('aria-label', cell.title);
        cell.setAttribute('aria-pressed', String(j >= start && j <= end));
        cells.push(cell);
      }
    }
    $('cal').replaceChildren(...cells);
  };
  const cellAt = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const cell = el && el.closest('.mc');
    return cell && !cell.disabled ? Number(cell.dataset.i) : null;
  };
  const lastIndex = () => months.indexOf(thisMonth);
  // A first click marks the start; the next click (or the end of a drag) sets the end.
  const pick = (i) => {
    if (anchor === null) {
      anchor = i;
      setMonths(i, i);
    } else {
      const a = anchor;
      anchor = null;
      setMonths(a, i);
    }
  };
  $('cal').addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.yr')) return;
    const i = cellAt(e);
    if (i === null) return;
    e.preventDefault();
    if (anchor !== null) {
      pick(i);
      return;
    }
    dragFrom = i;
    $('cal').setPointerCapture(e.pointerId);
    setMonths(i, i);
  });
  $('cal').addEventListener('pointermove', (e) => {
    if (dragFrom === null) return;
    const i = cellAt(e);
    if (i !== null) setMonths(dragFrom, i);
  });
  const endDrag = (e) => {
    if (dragFrom === null) return;
    const i = cellAt(e);
    if (i === null || i === dragFrom) {
      anchor = dragFrom;
      drawCalendar();
    }
    dragFrom = null;
  };
  $('cal').addEventListener('pointerup', endDrag);
  $('cal').addEventListener('pointercancel', () => { dragFrom = null; });
  $('cal').addEventListener('click', (e) => {
    const year = e.target.closest('.yr');
    if (year) {
      const i = months.indexOf(year.dataset.year + '-01');
      anchor = null;
      setMonths(i, Math.min(i + 11, lastIndex()));
      return;
    }
    // Keyboard (Enter/Space) arrives as a click without a pointer.
    const cell = e.target.closest('.mc');
    if (cell && e.detail === 0) {
      pick(Number(cell.dataset.i));
      $('cal').querySelector('[data-i="' + cell.dataset.i + '"]').focus();
    }
  });

  // ---- presets ----
  const presetDay = (chip) => {
    if (chip.dataset.months === 'all') return days.length ? days[0].day : months[0] + '-01';
    const d = new Date();
    d.setMonth(d.getMonth() - Number(chip.dataset.months));
    return dayOf(d);
  };
  for (const chip of $('presets').querySelectorAll('.chip')) {
    chip.addEventListener('click', () => {
      $('from').value = presetDay(chip);
      $('to').value = '';
      anchor = null;
      update();
    });
  }
  const presetFor = () => {
    if ($('to').value) return null;
    for (const chip of $('presets').querySelectorAll('.chip')) {
      if (presetDay(chip) === $('from').value) return chip;
    }
    return null;
  };

  // ---- summary ----
  const drawSummary = () => {
    const from = $('from').value;
    const to = $('to').value;
    $('span').textContent = from ? longDay(from) + ' → ' + (to ? longDay(to) : '오늘') : '시작일을 고르세요';
    const inside = stats.filter((m) => inRange(m.month));
    const outside = stats.filter((m) => !inRange(m.month));
    const moving = sum(outside, 'imported');
    $('counts').innerHTML = '<span>기간 안 <b>' + sum(inside, 'count').toLocaleString() + '장 · ' + (sum(inside, 'estimated') ? '약 ' : '') + size(sum(inside, 'bytes')) + '</b></span>' +
      '<span>휴지통으로 <b>' + (moving ? '약 ' + moving.toLocaleString() + '장' : '없음') + '</b></span>';
    const unchanged = saved && saved.from === from && (saved.to || '') === to;
    $('sync').textContent = unchanged ? '지금 동기화' : '이 기간으로 동기화';
    const active = presetFor();
    for (const chip of $('presets').querySelectorAll('.chip')) chip.setAttribute('aria-pressed', String(chip === active));
  };

  // ---- treemap: Google items by year > month > day; click to drill down ----
  const KEYS = ['count', 'bytes', 'imported', 'estimated', 'videos'];
  let tree = null;
  let view = null;
  let rectOf = new Map();
  const node = (key, label, parent) => ({ key, label, parent, count: 0, bytes: 0, imported: 0, estimated: 0, videos: 0, children: new Map() });
  const child = (parent, key, label) => parent.children.get(key) || parent.children.set(key, node(key, label, parent)).get(key);
  const nextLen = (key) => (key.length === 0 ? 4 : key.length === 4 ? 7 : 10);
  const find = (key) => {
    let n = tree;
    for (const len of [4, 7, 10]) {
      if (!n || key.length < len) break;
      n = n.children.get(key.slice(0, len));
    }
    return n;
  };
  const buildTree = () => {
    tree = node('', 'Google 전체', null);
    for (const d of days) {
      const y = child(tree, d.day.slice(0, 4), d.day.slice(0, 4) + '년');
      const m = child(y, d.day.slice(0, 7), Number(d.day.slice(5, 7)) + '월');
      const leaf = child(m, d.day, Number(d.day.slice(8)) + '일');
      for (const n of [tree, y, m, leaf]) for (const k of KEYS) n[k] += d[k];
    }
    view = (view && find(view.key)) || tree;
  };
  const fullName = (n) => (n.key.length <= 4 ? n.label : n.key.length === 7 ? n.parent.label + ' ' + n.label : n.parent.parent.label + ' ' + n.parent.label + ' ' + n.label);
  const keyInRange = (key) => {
    const from = $('from').value;
    return !!from && key >= from.slice(0, key.length) && key <= ($('to').value || '9999-12-31').slice(0, key.length);
  };
  const sizeText = (n) => (n.estimated ? '약 ' : '') + size(n.bytes);
  const place = (el, r, inset) => Object.assign(el.style, { left: r.x + inset + 'px', top: r.y + inset + 'px', width: Math.max(0, r.w - 2 * inset) + 'px', height: Math.max(0, r.h - 2 * inset) + 'px' });
  const describe = (n) => fullName(n) + ': ' + n.count.toLocaleString() + '장 · ' + sizeText(n) + (n.videos ? ' (동영상 ' + n.videos.toLocaleString() + ')' : '') + ' · Immich에 ' + n.imported.toLocaleString() + '장';
  const leafCell = (n, r) => {
    const target = n.children.size ? n : n.parent;
    const clickable = target !== view;
    const cell = document.createElement(clickable ? 'button' : 'div');
    cell.className = 'cell' + (keyInRange(n.key) ? ' in' : '') + (n.imported === 0 ? ' none' : '');
    place(cell, r, 2);
    cell.title = describe(n);
    cell.setAttribute('aria-label', cell.title);
    if (r.w > 36 && r.h > 24) {
      cell.innerHTML = '<b>' + n.label + '</b>' + (r.w > 84 && r.h > 44 ? '<span>' + n.count.toLocaleString() + '장 · ' + sizeText(n) + '</span>' : '');
    }
    if (clickable) cell.addEventListener('click', () => zoomTo(target));
    return cell;
  };
  // Zoom in: the new level grows out of the clicked block. Zoom out: the old level shrinks back into its block.
  const animate = (inner, r, zoomIn) => {
    if (!r || r.w <= 0 || r.h <= 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const W = $('map').clientWidth;
    const H = $('map').clientHeight;
    inner.style.transform = zoomIn
      ? 'translate(' + r.x + 'px,' + r.y + 'px) scale(' + r.w / W + ',' + r.h / H + ')'
      : 'scale(' + W / r.w + ',' + H / r.h + ') translate(' + -r.x + 'px,' + -r.y + 'px)';
    inner.style.opacity = '0.3';
    inner.getBoundingClientRect();
    inner.style.transition = 'transform .35s cubic-bezier(.2,.7,.2,1), opacity .35s ease';
    inner.style.transform = '';
    inner.style.opacity = '';
  };
  const drawMap = (motion) => {
    const map = $('map');
    if (!tree || !tree.count) {
      map.style.height = '0px';
      return;
    }
    const W = map.clientWidth;
    const H = Math.max(280, Math.round(W * 0.55));
    map.style.height = H + 'px';
    const inner = document.createElement('div');
    inner.className = 'inner';
    rectOf = new Map();
    const kids = [...view.children.values()];
    const rects = squarify(kids.map((k) => k[metric]), 0, 0, W, H);
    kids.forEach((k, i) => {
      const r = rects[i];
      rectOf.set(k.key, r);
      const grand = [...k.children.values()];
      if (grand.length > 0 && r.w > 70 && r.h > 60) {
        const group = document.createElement('div');
        group.className = 'group';
        place(group, r, 2);
        const head = document.createElement('button');
        head.className = 'group-head';
        head.textContent = k.label + ' · ' + k.count.toLocaleString() + '장 · ' + sizeText(k);
        head.title = describe(k);
        head.addEventListener('click', () => zoomTo(k));
        group.append(head);
        inner.append(group);
        const sub = squarify(grand.map((c) => c[metric]), r.x + 2, r.y + 24, Math.max(0, r.w - 4), Math.max(0, r.h - 26));
        grand.forEach((c, j) => inner.append(leafCell(c, sub[j])));
      } else {
        inner.append(leafCell(k, r));
      }
    });
    map.replaceChildren(inner);
    for (const label of map.querySelectorAll('.cell b')) {
      if (label.scrollWidth > label.parentElement.clientWidth - 14) label.textContent = '';
    }
    if (motion) animate(inner, motion.rect, motion.zoomIn);
    const path = [];
    for (let n = view; n; n = n.parent) path.unshift(n);
    $('crumbs').replaceChildren(...path.flatMap((n, i) => {
      const parts = i > 0 ? [Object.assign(document.createElement('span'), { className: 'sep', textContent: '›' })] : [];
      if (n === view) {
        parts.push(Object.assign(document.createElement('b'), { textContent: n.label }));
      } else {
        const back = Object.assign(document.createElement('button'), { textContent: n.label });
        back.addEventListener('click', () => zoomTo(n));
        parts.push(back);
      }
      return parts;
    }));
    $('total').textContent = describe(view);
  };
  const zoomTo = (target) => {
    if (!target || target === view) return;
    const before = view;
    if (target.key.startsWith(before.key)) {
      // The clicked block in the current level, or the group on the path to it.
      const rect = rectOf.get(target.key) || rectOf.get(target.key.slice(0, nextLen(before.key)));
      view = target;
      drawMap({ rect, zoomIn: true });
    } else {
      view = target;
      drawMap(null);
      drawMap({ rect: rectOf.get(before.key.slice(0, nextLen(view.key))), zoomIn: false });
    }
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && view && view.parent && !$('confirm').open) zoomTo(view.parent);
  });

  const loadStats = () => fetch(base + 'stats').then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).then((data) => {
    days = data.days;
    scannedAt = data.at;
    const months = new Map();
    for (const d of days) {
      const key = d.day.slice(0, 7);
      const m = months.get(key) || months.set(key, { month: key, count: 0, bytes: 0, imported: 0, estimated: 0, videos: 0 }).get(key);
      for (const k of KEYS) m[k] += d[k];
    }
    stats = [...months.values()];
    byMonth = months;
    buildTree();
    buildMonths();
    update();
    if (!scannedAt) {
      $('total').textContent = '"Google 전체 다시 읽기"를 누르면 타임라인을 훑어 기간별 장수를 셉니다(다운로드 없음, 몇 분 걸릴 수 있음).';
    }
  }).catch((err) => { $('total').textContent = '통계를 불러오지 못했습니다: ' + err.message; });
  $('rescan').addEventListener('click', async () => {
    $('rescan').disabled = true;
    try { await post('scan'); } catch (err) { $('scanInfo').textContent = '읽기 시작 실패: ' + err.message; }
    await refresh();
  });

  const update = () => {
    const missing = (value) => !!value && monthIndex(value) < 0;
    if (months.length === 0 || missing($('from').value) || missing($('to').value)) buildMonths();
    drawCalendar();
    drawSummary();
    drawMap(null);
  };
  const setMetric = (next) => {
    metric = next;
    $('byBytes').setAttribute('aria-pressed', String(next === 'bytes'));
    $('byCount').setAttribute('aria-pressed', String(next === 'count'));
    update();
  };
  $('byBytes').addEventListener('click', () => setMetric('bytes'));
  $('byCount').addEventListener('click', () => setMetric('count'));
  $('from').addEventListener('input', update);
  $('to').addEventListener('input', update);
  addEventListener('resize', update);

  loadStats();

  // ---- sync with an in-page confirmation ----
  const ask = (span, remove) => new Promise((resolve) => {
    $('cSpan').textContent = span + ' 사진을 Google Photos에서 가져옵니다.';
    $('cRemove').className = remove > 0 ? 'warn' : '';
    $('cRemove').textContent = remove > 0 ? '기간 밖의 가져온 사진 ' + remove.toLocaleString() + '장은 Immich 휴지통으로 옮깁니다(복구 가능, Google Photos는 그대로).' : 'Immich에서 옮길 사진은 없습니다.';
    const dialog = $('confirm');
    const done = (answer) => { dialog.close(); resolve(answer); };
    $('cOk').onclick = () => done(true);
    $('cCancel').onclick = () => done(false);
    dialog.oncancel = () => resolve(false);
    dialog.showModal();
    $('cCancel').focus();
  });
  $('range').addEventListener('submit', async (e) => {
    e.preventDefault();
    const range = { from: $('from').value, to: $('to').value || undefined };
    $('sync').disabled = true;
    try {
      const { remove } = await post('preview', range);
      if (await ask(longDay(range.from) + ' ~ ' + (range.to ? longDay(range.to) : '오늘'), remove)) {
        await post('sync', range);
      }
    } catch (err) {
      $('error').hidden = false;
      $('error').textContent = '실행 실패: ' + err.message;
    }
    await refresh();
  });
</script>
</body>
</html>
`;
