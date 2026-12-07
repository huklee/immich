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

  .timeline { position: relative; height: 150px; touch-action: none; user-select: none; cursor: crosshair; }
  .bars { position: absolute; inset: 0 0 22px; display: flex; align-items: flex-end; gap: 2px; }
  .bars > div { flex: 1 1 0; min-width: 0; height: 100%; display: flex; align-items: flex-end; }
  .bars i { display: block; width: 100%; border-radius: 3px 3px 0 0; background: var(--bar-out); min-height: 2px; transition: background-color .15s; }
  .bars .in i { background: var(--primary); }
  .axis { position: absolute; left: 0; right: 0; bottom: 0; height: 18px; font-size: 12px; color: var(--muted); }
  .axis span { position: absolute; transform: translateX(-50%); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .axis span.year { color: var(--text); font-weight: 500; transform: none; }
  .sel { position: absolute; top: 0; bottom: 22px; background: color-mix(in srgb, var(--primary) 10%, transparent); border-radius: 6px; pointer-events: none; }
  .handle { position: absolute; top: 0; bottom: 22px; width: 24px; margin-left: -12px; cursor: ew-resize; display: flex; align-items: center; justify-content: center; }
  .handle::before { content: ''; position: absolute; top: 0; bottom: 0; left: 11px; width: 2px; background: var(--primary); border-radius: 1px; }
  .handle::after { content: ''; position: relative; width: 14px; height: 30px; border-radius: 999px; background: var(--bg); border: 2px solid var(--primary); box-shadow: 0 1px 4px rgb(0 0 0 / .2); }
  .handle:focus-visible { outline: none; }
  .handle:focus-visible::after { background: var(--primary); }

  .summary { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: 16px; padding: 16px 18px; border-radius: 14px; background: var(--primary-soft); }
  .span { font-size: 22px; font-weight: 500; color: var(--strong); margin: 0; font-variant-numeric: tabular-nums; }
  .counts { margin: 4px 0 0; display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 14px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .counts b { color: var(--text); font-weight: 500; }
  .exact { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 14px; color: var(--muted); }
  .exact input { background: var(--field); border: 1px solid var(--field-line); border-radius: 10px; padding: 6px 10px; }
  .note { margin: 0; color: var(--muted); font-size: 13px; }

  #map { position: relative; width: 100%; }
  .cell { position: absolute; overflow: hidden; padding: 6px 8px; border: 0; border-radius: 8px; text-align: left; font-size: 12px; line-height: 1.3; color: var(--text); background: var(--cell-out); display: flex; flex-direction: column; align-items: flex-start; transition: background-color .15s; }
  .cell.in { background: var(--cell-in); }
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
      <div><h2 id="h-range">동기화 기간</h2><p>막대를 드래그하거나 양쪽 손잡이를 옮겨 기간을 고르세요</p></div>
      <div class="seg" role="group" aria-label="막대와 칸 크기 기준"><button id="byBytes" aria-pressed="true">용량</button><button id="byCount" aria-pressed="false">장수</button></div>
    </div>
    <div class="chips" id="presets">
      <button class="chip" data-months="3">최근 3개월</button>
      <button class="chip" data-months="6">6개월</button>
      <button class="chip" data-months="12">1년</button>
      <button class="chip" data-months="24">2년</button>
      <button class="chip" data-months="36">3년</button>
    </div>
    <div class="timeline" id="timeline">
      <div class="bars" id="bars"></div>
      <div class="sel" id="sel"></div>
      <div class="handle" id="hStart" role="slider" tabindex="0" aria-label="시작 월"></div>
      <div class="handle" id="hEnd" role="slider" tabindex="0" aria-label="끝 월"></div>
      <div class="axis" id="axis"></div>
    </div>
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
    <p class="note">막대는 지금 Immich에 있는 사진 기준입니다. 기간 밖이 되는, Google에서 가져온 사진은 Immich 휴지통으로 옮깁니다(복구 가능). Google Photos에서는 아무것도 지우지 않으며, 매일 자동 동기화도 이 기간을 따릅니다.</p>
  </section>

  <section class="card" aria-labelledby="h-map">
    <div class="card-head">
      <div><h2 id="h-map">기간별 사진</h2><p id="total">불러오는 중…</p></div>
      <button id="up" class="btn" hidden>전체 보기</button>
    </div>
    <div id="map" role="group" aria-label="기간별 사진 트리맵"></div>
    <div class="legend"><span><i style="background:var(--cell-in)"></i>선택한 기간</span><span><i style="background:var(--cell-out)"></i>기간 밖</span><span>칸을 누르면 그 해만 크게 봅니다</span></div>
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

  let stats = [];
  let byMonth = new Map();
  let months = [];
  let metric = 'bytes';
  let year = null;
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

  // ---- range model: the date inputs are the source of truth, the timeline edits them by month ----
  const monthIndex = (day) => months.indexOf(day.slice(0, 7));
  const buildMonths = () => {
    const back = new Date();
    back.setMonth(back.getMonth() - 35, 1);
    let first = [dayOf(back).slice(0, 7), stats[0] ? stats[0].month : thisMonth, ($('from').value || thisMonth).slice(0, 7)].sort()[0];
    months = [];
    for (let m = first; m <= thisMonth; ) {
      months.push(m);
      const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 1);
      m = dayOf(d).slice(0, 7);
    }
  };
  const selection = () => {
    const from = $('from').value;
    const to = $('to').value;
    return { start: from ? Math.max(0, monthIndex(from)) : 0, end: to ? monthIndex(to) : months.length - 1 };
  };
  const inRange = (month) => {
    const from = $('from').value.slice(0, 7);
    return !!from && month >= from && month <= ($('to').value || '9999-12').slice(0, 7);
  };
  const setMonths = (start, end) => {
    const a = Math.min(start, end);
    const b = Math.max(start, end);
    $('from').value = months[a] + '-01';
    if (b >= months.length - 1) {
      $('to').value = '';
    } else {
      const last = new Date(Number(months[b].slice(0, 4)), Number(months[b].slice(5, 7)), 0);
      $('to').value = dayOf(last);
    }
    update();
  };

  // ---- timeline ----
  const drawTimeline = () => {
    const max = Math.max(1, ...months.map((m) => (byMonth.get(m) || { [metric]: 0 })[metric]));
    $('bars').replaceChildren(...months.map((m) => {
      const stat = byMonth.get(m) || { count: 0, bytes: 0 };
      const col = document.createElement('div');
      col.className = inRange(m) ? 'in' : '';
      col.title = Number(m.slice(0, 4)) + '년 ' + Number(m.slice(5)) + '월: ' + stat.count.toLocaleString() + '장 · ' + size(stat.bytes);
      const bar = document.createElement('i');
      bar.style.height = Math.round((stat[metric] / max) * 100) + '%';
      col.append(bar);
      return col;
    }));
    const width = $('timeline').clientWidth;
    const step = width / months.length;
    const every = step >= 34 ? 1 : step >= 16 ? 3 : 6;
    $('axis').replaceChildren(...months.flatMap((m, i) => {
      const month = Number(m.slice(5));
      const isYear = month === 1 || i === 0;
      if (!isYear && (month - 1) % every !== 0) return [];
      const label = document.createElement('span');
      label.className = isYear ? 'year' : '';
      label.textContent = isYear ? m.slice(0, 4) : month + '월';
      label.style.left = (isYear ? i * step : (i + 0.5) * step) + 'px';
      return [label];
    }));
    // Drop month labels that would collide with a year label.
    const years = [...$('axis').querySelectorAll('.year')].map((el) => [el.offsetLeft, el.offsetLeft + el.offsetWidth]);
    for (const el of $('axis').querySelectorAll('span:not(.year)')) {
      const [left, right] = [el.offsetLeft, el.offsetLeft + el.offsetWidth];
      if (years.some(([a, b]) => left < b + 6 && right > a - 6)) el.remove();
    }
    const { start, end } = selection();
    const sel = $('sel');
    sel.style.left = start * step + 'px';
    sel.style.width = Math.max(0, (end - start + 1) * step) + 'px';
    $('hStart').style.left = start * step + 'px';
    $('hEnd').style.left = (end + 1) * step + 'px';
    const name = (i) => Number(months[i].slice(0, 4)) + '년 ' + Number(months[i].slice(5)) + '월';
    for (const [el, i] of [[$('hStart'), start], [$('hEnd'), end]]) {
      el.setAttribute('aria-valuemin', '0');
      el.setAttribute('aria-valuemax', String(months.length - 1));
      el.setAttribute('aria-valuenow', String(i));
      el.setAttribute('aria-valuetext', name(i));
    }
  };
  const indexAt = (clientX) => {
    const rect = $('timeline').getBoundingClientRect();
    return Math.max(0, Math.min(months.length - 1, Math.floor(((clientX - rect.left) / rect.width) * months.length)));
  };
  let drag = null;
  $('timeline').addEventListener('pointerdown', (e) => {
    const { start, end } = selection();
    const i = indexAt(e.clientX);
    drag = e.target === $('hStart') ? { fixed: end } : e.target === $('hEnd') ? { fixed: start } : { fixed: i };
    $('timeline').setPointerCapture(e.pointerId);
    setMonths(drag.fixed, i);
  });
  $('timeline').addEventListener('pointermove', (e) => { if (drag) setMonths(drag.fixed, indexAt(e.clientX)); });
  const stop = () => { drag = null; };
  $('timeline').addEventListener('pointerup', stop);
  $('timeline').addEventListener('pointercancel', stop);
  for (const [el, which] of [[$('hStart'), 'start'], [$('hEnd'), 'end']]) {
    el.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -12, PageUp: 12 }[e.key];
      if (!step) return;
      e.preventDefault();
      const { start, end } = selection();
      const move = (i) => Math.max(0, Math.min(months.length - 1, i + step));
      if (which === 'start') setMonths(Math.min(move(start), end), end);
      else setMonths(start, Math.max(move(end), start));
      el.focus();
    });
  }

  // ---- presets ----
  for (const chip of $('presets').querySelectorAll('.chip')) {
    chip.addEventListener('click', () => {
      const d = new Date();
      d.setMonth(d.getMonth() - Number(chip.dataset.months));
      $('from').value = dayOf(d);
      $('to').value = '';
      update();
    });
  }
  const presetFor = () => {
    if ($('to').value) return null;
    for (const chip of $('presets').querySelectorAll('.chip')) {
      const d = new Date();
      d.setMonth(d.getMonth() - Number(chip.dataset.months));
      if (dayOf(d) === $('from').value) return chip;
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
    const moving = sum(outside, 'google');
    $('counts').innerHTML = '<span>기간 안 <b>' + sum(inside, 'count').toLocaleString() + '장 · ' + size(sum(inside, 'bytes')) + '</b></span>' +
      '<span>휴지통으로 <b>' + (moving ? '약 ' + moving.toLocaleString() + '장' : '없음') + '</b></span>';
    const unchanged = saved && saved.from === from && (saved.to || '') === to;
    $('sync').textContent = unchanged ? '지금 동기화' : '이 기간으로 동기화';
    const active = presetFor();
    for (const chip of $('presets').querySelectorAll('.chip')) chip.setAttribute('aria-pressed', String(chip === active));
  };

  // ---- treemap ----
  const drawMap = () => {
    const map = $('map');
    if (!stats.length) return;
    const years = [...new Set(stats.map((m) => m.month.slice(0, 4)))].filter((y) => !year || y === year);
    const zoomed = years.length === 1;
    const width = map.clientWidth;
    const height = Math.max(260, Math.round(width * 0.5));
    map.style.height = height + 'px';
    const yearRects = squarify(years.map((y) => sum(stats.filter((m) => m.month.startsWith(y)), metric)), 0, 0, width, height);
    const cells = years.flatMap((y, i) => {
      const box = yearRects[i];
      const list = stats.filter((m) => m.month.startsWith(y));
      const gap = zoomed ? 0 : 3;
      const rects = squarify(list.map((m) => m[metric]), box.x + gap, box.y + gap, Math.max(0, box.w - 2 * gap), Math.max(0, box.h - 2 * gap));
      return list.map((m, j) => {
        const r = rects[j];
        const cell = document.createElement(zoomed ? 'div' : 'button');
        cell.className = 'cell' + (inRange(m.month) ? ' in' : '');
        Object.assign(cell.style, { left: r.x + 2 + 'px', top: r.y + 2 + 'px', width: Math.max(0, r.w - 4) + 'px', height: Math.max(0, r.h - 4) + 'px' });
        const detail = m.count.toLocaleString() + '장 · ' + size(m.bytes);
        cell.title = y + '년 ' + Number(m.month.slice(5)) + '월: ' + detail + ' (Google에서 가져온 사진 ' + m.google.toLocaleString() + '장)';
        cell.setAttribute('aria-label', cell.title);
        if (r.w > 40 && r.h > 24) {
          const label = zoomed ? Number(m.month.slice(5)) + '월' : y.slice(2) + '년 ' + Number(m.month.slice(5)) + '월';
          cell.innerHTML = '<b>' + label + '</b>' + (r.w > 84 && r.h > 44 ? '<span>' + detail + '</span>' : '');
        }
        if (!zoomed) cell.addEventListener('click', () => { year = y; $('up').hidden = false; drawMap(); $('up').focus(); });
        return cell;
      });
    });
    map.replaceChildren(...cells);
    for (const label of map.querySelectorAll('.cell b')) {
      if (label.scrollWidth > label.parentElement.clientWidth - 14) label.textContent = label.textContent.split(' ').pop();
    }
    const shown = stats.filter((m) => years.includes(m.month.slice(0, 4)));
    $('total').textContent = (year ? year + '년 ' : 'Immich 전체 ') + sum(shown, 'count').toLocaleString() + '장 · ' + size(sum(shown, 'bytes'));
  };
  $('up').addEventListener('click', () => { year = null; $('up').hidden = true; drawMap(); });

  const update = () => {
    if (months.length === 0 || ($('from').value && monthIndex($('from').value) < 0)) buildMonths();
    drawTimeline();
    drawSummary();
    drawMap();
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

  fetch(base + 'stats').then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).then((data) => {
    stats = data;
    byMonth = new Map(stats.map((m) => [m.month, m]));
    buildMonths();
    update();
    if (!stats.length) $('total').textContent = 'Immich에 사진이 없습니다.';
  }).catch((err) => { $('total').textContent = '통계를 불러오지 못했습니다: ' + err.message; });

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
