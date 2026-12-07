import { squarify } from './treemap.ts';

export const webPage = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Google Photos 연동</title>
<style>
  :root { color-scheme: light dark; --bg: #fff; --fg: #1f2328; --muted: #6b7280; --line: #d1d5db; --accent: #4250af; --ok: #15803d; --warn: #b45309; --in: #c7d2fe; --out: #e5e7eb; }
  @media (prefers-color-scheme: dark) { :root { --bg: #111318; --fg: #e5e7eb; --muted: #9ca3af; --line: #374151; --accent: #adcbfa; --ok: #4ade80; --warn: #fbbf24; --in: #3730a3; --out: #262a33; } }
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
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  button[aria-pressed=true] { background: var(--fg); border-color: var(--fg); color: var(--bg); }
  #map { position: relative; width: 100%; }
  .cell { position: absolute; box-sizing: border-box; overflow: hidden; padding: 4px 6px; border: 0; border-radius: 4px; text-align: left; font: 12px/1.3 system-ui, -apple-system, sans-serif; color: var(--fg); display: flex; flex-direction: column; align-items: flex-start; justify-content: flex-start; }
  button.cell { cursor: pointer; }
  button.cell:hover { filter: brightness(.95); }
  .cell b, .cell span { white-space: nowrap; }
  .cell b { font-size: 14px; }
  .cell span { color: var(--fg); opacity: .75; font-variant-numeric: tabular-nums; }
  .legend { display: flex; flex-wrap: wrap; gap: 12px; font-size: 13px; color: var(--muted); }
  .legend i { display: inline-block; width: 12px; height: 12px; border-radius: 3px; vertical-align: -1px; margin-right: 4px; }
</style>
</head>
<body>
<main>
  <h1>Google Photos 연동</h1>
  <p id="status">상태 확인 중…</p>
  <div class="row">
    <button id="check">연동 확인</button>
  </div>
  <h2 style="font-size:16px;margin:8px 0 0">기간별 사진</h2>
  <div class="bar">
    <button id="byBytes" aria-pressed="true">용량</button>
    <button id="byCount" aria-pressed="false">장수</button>
    <button id="up" hidden>전체 보기</button>
    <span id="total" class="note"></span>
  </div>
  <div id="map" role="group" aria-label="기간별 사진 트리맵"><p class="note">불러오는 중…</p></div>
  <div class="legend"><span><i style="background:var(--in)"></i>아래 동기화 기간 안</span><span><i style="background:var(--out)"></i>기간 밖</span><span>칸을 누르면 그 해만 크게 봅니다</span></div>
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
    <li>여기서 "연동 확인" → 기간을 고르고 "이 기간으로 동기화"</li>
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
      drawMap();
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
  ${squarify.toString()}
  const size = (b) => (b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.round(b / 1e6) + ' MB');
  let stats = [];
  let metric = 'bytes';
  let year = null;
  const sum = (months, key) => months.reduce((total, m) => total + m[key], 0);
  const inRange = (m) => {
    const from = $('from').value.slice(0, 7);
    return !!from && m.month >= from && m.month <= ($('to').value || '9999-12').slice(0, 7);
  };
  // Nested treemap: one block per year, its months tiled inside; month granularity for the range shading.
  const drawMap = () => {
    const map = $('map');
    if (!stats.length) {
      return;
    }
    const years = [...new Set(stats.map((m) => m.month.slice(0, 4)))].filter((y) => !year || y === year);
    const zoomed = years.length === 1;
    const width = map.clientWidth;
    const height = Math.max(280, Math.round(width * 0.6));
    map.style.height = height + 'px';
    const yearRects = squarify(years.map((y) => sum(stats.filter((m) => m.month.startsWith(y)), metric)), 0, 0, width, height);
    const cells = years.flatMap((y, i) => {
      const box = yearRects[i];
      const months = stats.filter((m) => m.month.startsWith(y));
      const gap = zoomed ? 0 : 3;
      const rects = squarify(months.map((m) => m[metric]), box.x + gap, box.y + gap, Math.max(0, box.w - 2 * gap), Math.max(0, box.h - 2 * gap));
      return months.map((m, j) => {
        const r = rects[j];
        const cell = document.createElement(zoomed ? 'div' : 'button');
        cell.className = 'cell';
        Object.assign(cell.style, { left: r.x + 1 + 'px', top: r.y + 1 + 'px', width: Math.max(0, r.w - 2) + 'px', height: Math.max(0, r.h - 2) + 'px' });
        cell.style.background = inRange(m) ? 'var(--in)' : 'var(--out)';
        const name = y + '년 ' + Number(m.month.slice(5)) + '월';
        const detail = m.count.toLocaleString() + '장 · ' + size(m.bytes);
        cell.title = name + ': ' + detail + ' (Google에서 가져온 사진 ' + m.google.toLocaleString() + '장)';
        cell.setAttribute('aria-label', cell.title);
        if (r.w > 40 && r.h > 22) {
          const label = zoomed ? Number(m.month.slice(5)) + '월' : y.slice(2) + '년 ' + Number(m.month.slice(5)) + '월';
          cell.innerHTML = '<b>' + label + '</b>' + (r.w > 84 && r.h > 40 ? '<span>' + detail + '</span>' : '');
        }
        if (!zoomed) {
          cell.addEventListener('click', () => { year = y; drawMap(); $('up').hidden = false; $('up').focus(); });
        }
        return cell;
      });
    });
    map.replaceChildren(...cells);
    for (const label of map.querySelectorAll('.cell b')) {
      if (label.scrollWidth > label.parentElement.clientWidth - 12) {
        label.textContent = label.textContent.split(' ').pop();
      }
    }
    const shown = stats.filter((m) => years.includes(m.month.slice(0, 4)));
    $('total').textContent = (year ? year + '년 ' : '전체 ') + sum(shown, 'count').toLocaleString() + '장 · ' + size(sum(shown, 'bytes'));
  };
  const setMetric = (next) => {
    metric = next;
    $('byBytes').setAttribute('aria-pressed', String(next === 'bytes'));
    $('byCount').setAttribute('aria-pressed', String(next === 'count'));
    drawMap();
  };
  $('byBytes').addEventListener('click', () => setMetric('bytes'));
  $('byCount').addEventListener('click', () => setMetric('count'));
  $('up').addEventListener('click', () => { year = null; $('up').hidden = true; drawMap(); });
  $('from').addEventListener('input', drawMap);
  $('to').addEventListener('input', drawMap);
  addEventListener('resize', drawMap);
  fetch(base + 'stats').then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).then((data) => {
    stats = data;
    if (!stats.length) { $('map').innerHTML = '<p class="note">Immich에 사진이 없습니다.</p>'; }
    drawMap();
  }).catch((err) => { $('map').innerHTML = '<p class="note">통계를 불러오지 못했습니다: ' + err.message + '</p>'; });
</script>
</body>
</html>
`;
