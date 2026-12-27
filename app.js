// 画面・端末への保存・箱（GitHub）とのやりとり
const API = 'https://api.github.com/repos/kodama708/shimekiri-data', FILE = 'shimekiri.json';
const LS = 'shimekiri-v1', LK = 'shimekiri-key';
const $ = i => document.getElementById(i);
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt() + ';');
const T = () => iso(new Date()), left = d => Math.round((day(d) - day(T())) / 864e5);
const md = d => { const x = day(d); return x.getMonth() + 1 + '/' + x.getDate() + '（' + W[x.getDay()] + '）'; };
const rest = n => n < 0 ? -n + '日すぎています' : n === 0 ? '今日' : n === 1 ? '明日' : 'あと' + n + '日';
const cmp = (a, b) => ((a.date || '9') + (a.time || '99')).localeCompare((b.date || '9') + (b.time || '99'));
const over = x => !!(x.time && x.end && x.end <= x.time);   // 日をまたぐ予定
const hm = x => x.end ? (x.time || '') + '〜' + (over(x) ? '翌' : '') + x.end : x.time || '';
const newId = () => Date.now().toString(36) + '-' + [...crypto.getRandomValues(new Uint8Array(4))].map(n => n.toString(36)).join('');

/* ---------- 端末への保存 ---------- */
let items = [], base = [], broken = false;          // base＝前に箱と合わせた時点の中身
function load() {
  let raw;
  try { raw = localStorage.getItem(LS); } catch (e) { broken = true; return; }
  if (!raw) return;
  try { const d = JSON.parse(raw); if (!Array.isArray(d.items) || !Array.isArray(d.base)) throw 0; items = d.items; base = d.base; }
  catch (e) { broken = true; }                       // 読めないときは「0件」とみなして上書きしない
}
function store() {
  if (broken) return false;
  try { localStorage.setItem(LS, JSON.stringify({ items, base })); return true; }
  catch (e) { toast('端末に保存できませんでした'); return false; }
}
const getKey = () => { try { return localStorage.getItem(LK) || ''; } catch (e) { return ''; } };
const pending = () => { const m = new Map(base.map(x => [x.id, x])); return items.filter(x => !m.has(x.id) || !same(x, m.get(x.id))).length + base.filter(b => !items.some(x => x.id === b.id)).length; };
function changed() { store(); draw(); syncSoon(400); }

/* ---------- 箱とのやりとり ---------- */
class Stop extends Error {}
const b64 = s => { let o = ''; for (const c of new TextEncoder().encode(s)) o += String.fromCharCode(c); return btoa(o); };
const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt()));
async function api(path, key, opt = {}) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 20000);
  try { return await fetch(API + path, { cache: 'no-store', signal: c.signal, ...opt, headers: { Authorization: 'Bearer ' + key, Accept: 'application/vnd.github+json' } }); }
  finally { clearTimeout(t); }
}
function refuse(r) {
  if (r.status === 401) throw new Stop('鍵が違うか、期限が切れています');
  if (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0') throw new Error('混み合っています');
  if (r.status === 403 || r.status === 404) throw new Stop('この鍵では箱を開けないか、書き込めません');
  throw new Error('GitHub の返事がおかしいです（' + r.status + '）');
}
async function checkKey(key) { const r = await api('', key); if (!r.ok) refuse(r); }
async function pull(key) {
  const r = await api('/contents/' + FILE, key);
  if (r.status === 404) { await checkKey(key); return { sha: null, list: null }; } // 箱は開ける＝ファイルがまだない
  if (!r.ok) refuse(r);
  const j = await r.json(); let text;
  if (j.encoding === 'base64' && j.content) text = unb64(j.content);
  else { const q = await api('/git/blobs/' + j.sha, key); if (!q.ok) refuse(q); text = unb64((await q.json()).content); } // 1MB を超えたとき
  let d; try { d = JSON.parse(text); } catch (e) {}
  if (!d || !Array.isArray(d.items) || d.items.some(x => !x || !x.id)) throw new Stop('箱の中身が読めません。上書きしないよう止めています');
  return { sha: j.sha, list: d.items };
}
let state = 'idle', why = '', busy = null, timer = null;
function syncSoon(ms) { clearTimeout(timer); timer = setTimeout(sync, ms); }
function sync() { return busy = busy ? busy.then(run) : run().finally(() => { busy = null; }); }
async function run() {
  const key = getKey(); if (!key || broken) { showState(); return; }
  if (!navigator.onLine) { state = 'off'; showState(); return; }
  state = 'busy'; showState();
  try {
    for (let i = 0; ; i++) {
      const { sha, list } = await pull(key), snap = items.map(x => ({ ...x }));
      const now = merge(base, snap, list || base);   // ファイルが消えていても、全部消したとはみなさない
      if (!list || !sameList(now, list)) {
        const r = await api('/contents/' + FILE, key, { method: 'PUT', body: JSON.stringify({ message: '予定を書く', content: b64(JSON.stringify({ version: 1, items: now }, null, 1) + '\n'), ...(sha ? { sha } : {}) }) });
        if ((r.status === 409 || r.status === 422) && i < 4) { await new Promise(f => setTimeout(f, 300 + Math.random() * 700)); continue; } // 同時に書いた→読み直す
        if (!r.ok) refuse(r);
      }
      items = merge(snap, items, now); base = now;    // 送っている間に書いた分も残す
      store(); break;
    }
    state = 'ok';
  } catch (e) { state = e instanceof Stop ? 'stop' : 'off'; why = e instanceof Stop ? e.message : ''; }
  draw(); if (state === 'ok' && pending()) syncSoon(500);
}
function showState() {
  const n = pending(), k = getKey(), u = n ? '未送信 ' + n + '件' : '';
  const m = broken ? '端末の記録が読めません' : !k ? 'この端末の中だけに保存中' : state === 'stop' ? '止まっています' + (u && '・' + u) : u ? u : state === 'busy' ? '確認中' : state === 'off' ? 'つながっていません' : '保存OK';
  $('st').textContent = m; $('st').className = broken || state === 'stop' ? 'bad' : '';
  $('kst').textContent = broken ? '端末の中の記録が読めないため、上書きしないよう保存を止めています。この画面を Claude に見せてください。' : !k ? 'まだ箱につながっていません。鍵を入れると、スマホとパソコンで同じ予定が見られます。' : state === 'stop' ? why + '。書いたものは端末の中に残っています。' : n ? 'まだ箱に届いていないものが ' + n + '件あります。つながったら自動で送ります。' : '箱につながっています。';
  $('cut').hidden = $('now').hidden = !k;
}

/* ---------- 画面 ---------- */
let tab = 't', ym = [new Date().getFullYear(), new Date().getMonth()], sel = T(), skip = 0, cur = null, shown = T(), leafNow = null;
// 終わりが空の予定は、同じ日の次の予定が始まったら引っ込める（カレンダーには残る）
const passed = (x, h) => !!x.time && items.some(y => y.kind === 'event' && y.date === x.date && y.time > x.time && y.time <= h);
function queue() {
  const t = T(), n = new Date(), h = P(n.getHours()) + ':' + P(n.getMinutes());
  const live = items.filter(x => !x.done && x.date && (x.kind === 'due' || x.date > t || x.date === t && (x.end ? over(x) || x.end >= h : !passed(x, h)))).sort(cmp);
  return { live, job: live.filter(x => x.kind === 'due' || x.date === t) };
}
function sheet(x, i, n1) { // x＝大きく出すもの、n1 件中の i 番め（0 から）
  const n = new Date(), w = n.getDay(), c = 'd' + w, none = !items.length;
  return `<div class="top"><span>${n.getFullYear()}年${n.getMonth() + 1}月</span>${n1 > 1 ? `<span class="cnt" aria-label="${n1}件中の${i + 1}件目">${i + 1} / ${n1}</span>` : ''}</div><div class="big num ${c}">${n.getDate()}</div><div class="wd ${c}">${W[w]}曜日</div>
<div class="job">${x ? `<h1>${esc(x.title)}</h1><b>${rest(left(x.date))}</b><span>${md(x.date)}${hm(x) ? ' ' + hm(x) : ''}${x.kind === 'due' ? ' まで' : ''}</span>${x.place ? `<span class="pl">場所：${esc(x.place)}</span>` : ''}${x.memo ? `<span class="me">${esc(x.memo)}</span>` : ''}` : none ? '<h1>まだ何もありません</h1><span>「記録する」から、最初の1つをどうぞ</span>' : '<h1>今やることはありません</h1><span>ゆっくりしてください</span>'}</div>
<div class="act">${x ? (n1 > 1 ? '<button data-a="skip">ほかを見る</button>' : '') + '<button class="ok" data-a="done">終わった</button>' : ''}</div>`;
}
const tag = x => x.kind === 'due' ? '<u class="due"></u>締切' : `<u class="${catOf(x)}"></u>${catName(catOf(x))}`;
// カレンダーの印。スマホは同じ種類を1つにまとめ（.dup）、パソコンは名前を3件まで出す（.x）
function dots(it) {
  const seen = {}, k = x => x.kind === 'due' ? 'due' : catOf(x);
  for (const x of it) if (!seen[k(x)] || seen[k(x)].done && !x.done) seen[k(x)] = x;
  return it.map((x, i) => `<i class="${k(x)}${x.done ? ' done' : ''}${seen[k(x)] === x ? '' : ' dup'}${i > 2 ? ' x' : ''}" data-t="${esc(x.title)}"></i>`).join('');
}
const row = x => `<button class="row ${x.done ? 'done' : ''}" data-id="${esc(x.id)}"><time>${x.date ? tag(x) : '日付なし'}</time><span>${esc(x.title)}${x.place ? `<em>${esc(x.place)}</em>` : ''}</span><small>${x.done ? '済み' : hm(x) || (x.kind === 'due' ? (x.date ? rest(left(x.date)) : '') : '予定')}</small></button>`;
// 「今日」の下の欄の締切1行。押すと、上の紙がその締切までめくれる
const dueRow = x => { const n = left(x.date); return `<button class="row" data-due="${esc(x.id)}" aria-current="${x === cur}"><b class="${n <= 7 ? 'soon' : ''}">${n < 0 ? -n + '日すぎ' : rest(n)}</b><span>${esc(x.title)}</span><small>${md(x.date)}${x.time ? ' ' + x.time : ''}</small></button>`; };
// 紙をめくる動き（flip.js が入れ替える。無くても、めくらずに切り替わる）。cal・day はめくっている途中かどうか
function showJob(id) { skip = Math.max(0, queue().job.findIndex(x => x.id === id)); draw(); }
let paper = { cal: () => false, day: () => false, next: () => { skip++; draw(); }, to: showJob };
// 月の紙の中身（めくる途中の紙にも使う）。どの月も紙の大きさは同じで、週の数で1マスの高さを割る
const monthTitle = (y, m) => `${y}年<span class="num">${m + 1}</span>月`;
const monthRows = (y, m) => `20px repeat(${Math.ceil((new Date(y, m, 1).getDay() + new Date(y, m + 1, 0).getDate()) / 7)},minmax(0,1fr))`;
function monthCells(y, m) {
  const f = new Date(y, m, 1).getDay(), N = new Date(y, m + 1, 0).getDate();
  let h = [...W].map((c, i) => `<span class="d${i}">${c}</span>`).join('');
  for (let d = 1; d <= N; d++) {
    const k = iso(new Date(y, m, d)), it = items.filter(x => x.date === k).sort(cmp);
    h += `<button data-d="${k}" ${d === 1 ? `style="grid-column:${f + 1}"` : ''} class="${k === T() ? 'now ' : ''}${k === sel ? 'sel' : ''}" aria-label="${m + 1}月${d}日 ${it.length}件"><span class="num d${(f + d - 1) % 7}">${d}</span><span class="m">${dots(it)}</span></button>`;
  }
  return h;
}
function draw() {
  const q = queue(); skip = q.job.length ? skip % q.job.length : 0; cur = q.job[skip] || null;
  const h0 = sheet(cur, skip, q.job.length);           // めくる途中は触らず、終わりに描き直す
  if (!paper.day() && leafNow !== h0) $('leaf').innerHTML = leafNow = h0;
  const un = items.filter(x => !x.done && !x.date);
  const due = q.live.filter(x => x.kind === 'due'), y0 = $('dues').scrollTop; // 締切は近い順に全部
  $('duen').textContent = due.length + '件';
  $('dues').innerHTML = (due.map(dueRow).join('') || '<p>締切はありません</p>') + (un.length ? `<button class="row" data-un><time>日付なし</time><span>${un.length}件あります</span><small>見る</small></button>` : ''); $('dues').scrollTop = y0;
  $('unl').innerHTML = un.map(row).join('') || '<p>ありません</p>';
  if (!paper.cal()) { $('mon').innerHTML = monthTitle(...ym); $('grid').style.gridTemplateRows = monthRows(...ym); $('grid').innerHTML = monthCells(...ym); } // めくる途中は触らず、終わりに描き直す
  $('dayname').textContent = md(sel);
  $('list').innerHTML = items.filter(x => x.date === sel).sort(cmp).map(row).join('') || '<p>この日は何もありません</p>';
  $('app').className = tab; $('tabT').setAttribute('aria-pressed', tab === 't'); $('tabC').setAttribute('aria-pressed', tab === 'c');
  if ($('view').open) fillView();
  showState();
}
let undoFn, tid;
function toast(m, fn) { $('tm').textContent = m; undoFn = fn; $('undo').hidden = !fn; $('toast').hidden = false; clearTimeout(tid); tid = setTimeout(() => $('toast').hidden = true, 6000); }
const find = id => items.find(x => x.id === id);
function setDone(id, v) { const x = find(id); if (x) x.done = v; changed(); }
function finish(id) {
  const o = $('leaf').cloneNode(true); o.removeAttribute('id'); o.classList.add('off'); o.inert = true;
  setDone(id, true); $('desk').append(o); setTimeout(() => o.remove(), 700);
  toast('終わりました', () => setDone(id, false));
}

/* ---------- 予定を見る ---------- */
let vid = null;
function fillView() {
  const x = find(vid); if (!x) { $('view').close(); return; }
  const line = (k, v) => v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : '';
  $('vt').textContent = x.title;
  $('vr').textContent = x.done ? '済み' : x.date ? (x.kind === 'due' ? '締切・' : '') + rest(left(x.date)) : '日付なし';
  $('vl').innerHTML = line('日付', x.date && day(x.date).getFullYear() + '年 ' + md(x.date)) + line(x.kind === 'due' ? '何時まで' : '時刻', hm(x)) + (line('場所', x.place) || '<dt>場所</dt><dd><button type="button" id="vp">＋ 場所を入れる</button></dd>') + line('メモ', x.memo) + (x.kind === 'due' ? '' : `<dt>種類</dt><dd class="tag">${tag(x)}</dd>`);
  $('vd').textContent = x.done ? 'まだにする' : '終わった';
}
function openView(x) { vid = x.id; fillView(); $('und').close(); $('view').showModal(); $('vt').focus(); }
$('vc').onclick = () => $('view').close();
$('vl').onclick = e => { if (e.target.id !== 'vp') return; const x = find(vid); $('view').close(); if (x) { openForm(x); $('more').open = true; $('fp').focus({ preventScroll: true }); $('fp').scrollIntoView({ block: 'center' }); } };
$('ve').onclick = () => { const x = find(vid); $('view').close(); if (x) openForm(x); };
$('vd').onclick = () => { const x = find(vid), id = vid; $('view').close(); if (!x) return; const v = !x.done; setDone(id, v); toast(v ? '終わりました' : 'まだに戻しました', () => setDone(id, !v)); };

/* ---------- 記録する ---------- */
let ed = null, kind = 'due', cat = null, touched = {}; // cat＝自分で選んだ種類。null なら言葉から自動
            // ed＝開いた時点の写し
const title = () => ed ? $('txt').value.trim() : parse($('txt').value).title;
const form = () => ({ time: $('ft').value || null, end: kind === 'event' ? $('fe').value || null : null, place: $('fp').value.trim() || null, memo: $('fm').value.trim() || null, cat: kind === 'event' ? cat : null });
function slip() {
  const t = title(), d = $('fd').value, h = hm(form());
  $('slip').innerHTML = !$('txt').value.trim() ? 'ここに、読み取った日付と内容が出ます' : `<b>${esc(t || '（内容がまだありません）')}</b>${d ? md(d) + (h ? ' ' + h : '') + (kind === 'due' ? ' まで' : '') + '・' + rest(left(d)) + (form().place ? '<br>場所：' + esc(form().place) : '') : '日付が読み取れません。このまま「日付なし」でも残せます'}`;
  const c = cat || guess(t, form().place);
  $('ct').hidden = kind === 'due' || !$('txt').value.trim(); if ($('ct').hidden) $('cs').hidden = true;
  $('ct').innerHTML = `<span class="tag"><u class="${c}"></u>${catName(c)}</span><small>${cat ? '選んだ種類' : '自動'}・${$('cs').hidden ? '変える' : '閉じる'}</small>`; $('ct').setAttribute('aria-expanded', !$('cs').hidden);
  $('cs').innerHTML = ['univ', 'race', 'play', 'errand', 'other'].map(k => [k, catName(k)]).map(([k, n]) => `<button type="button" data-c="${k}" aria-pressed="${k === c}"><u class="${k}"></u>${n}</button>`).join('');
  $('kd').setAttribute('aria-pressed', kind === 'due'); $('ke').setAttribute('aria-pressed', kind === 'event');
  $('tl').textContent = kind === 'due' ? '何時まで（空でOK）' : '始まり（空でOK）'; $('fix').className = 'fix ' + kind;
}
function read() { if (!ed) { const p = parse($('txt').value); if (!touched.d) $('fd').value = p.date || ''; if (!touched.t) { $('ft').value = p.time || ''; $('fe').value = p.end || ''; } if (!touched.p) $('fp').value = p.place || ''; if (!touched.k) kind = p.kind; } slip(); }
function openForm(x, d) {
  ed = x ? { ...x } : null; touched = d ? { d: 1 } : {}; kind = x ? x.kind : 'due'; cat = x && x.cat || null; $('cs').hidden = true;
  $('txt').value = x ? x.title : ''; $('fd').value = x ? x.date || '' : d || ''; $('ft').value = x && x.time || ''; $('fe').value = x && x.end || ''; $('fp').value = x && x.place || ''; $('fm').value = x && x.memo || ''; $('more').open = !!(x && (x.place || x.memo));
  $('dt').textContent = x ? '直す' : '記録する'; $('del').hidden = !x; $('back').hidden = !(x && x.done); $('save').textContent = x ? '直して保存' : '保存する'; $('ms').textContent = '';
  slip(); $('und').close(); $('dlg').showModal();
  if (!x && matchMedia('(hover:hover)').matches) $('txt').focus(); else $('dt').focus();
}
$('f').onsubmit = e => {
  e.preventDefault(); stopMic();
  const t = title(); if (!t) { $('slip').textContent = '何をするかを書いてください'; $('txt').focus(); return; }
  const v = { title: t, date: $('fd').value || null, ...form(), kind };
  if (ed) {
    let x = find(ed.id); if (!x) { x = { ...ed }; items.push(x); }
    for (const k in v) if (v[k] !== (ed[k] ?? null)) x[k] = v[k];  // 変えた項目だけ
  } else items.push({ id: newId(), ...v, done: false });
  if (v.date) { sel = v.date; const d = day(v.date); ym = [d.getFullYear(), d.getMonth()]; }
  $('dlg').close(); changed(); toast(v.date ? md(v.date) + ' に入れました' : '日付なしで残しました');
};
$('del').onclick = () => { const x = find(ed.id) || ed; items = items.filter(i => i.id !== x.id); $('dlg').close(); changed(); toast('消しました', () => { if (!find(x.id)) items.push(x); changed(); }); };
$('back').onclick = () => { $('dlg').close(); setDone(ed.id, false); };
$('txt').oninput = read; $('fd').oninput = () => { touched.d = 1; slip(); }; $('ft').oninput = $('fe').oninput = () => { touched.t = 1; slip(); };
$('fp').oninput = () => { touched.p = 1; slip(); };
$('kd').onclick = () => { touched.k = 1; kind = 'due'; slip(); }; $('ke').onclick = () => { touched.k = 1; kind = 'event'; slip(); };
$('ct').onclick = () => { $('cs').hidden = !$('cs').hidden; slip(); if (!$('cs').hidden) $('cs').scrollIntoView({ block: 'center' }); }; $('cs').onclick = e => { const b = e.target.closest('[data-c]'); if (b) { cat = b.dataset.c; $('cs').hidden = true; slip(); $('ct').focus(); } };
$('no').onclick = () => $('dlg').close(); $('dlg').onclose = stopMic;

/* ---------- 話す ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition; let mic = null, mt;
const MW = { 'not-allowed': 'マイクが許可されていません', 'service-not-allowed': 'この開き方では使えません', 'no-speech': '声が聞こえませんでした', 'audio-capture': 'マイクが見つかりません', network: '電波がないと使えません' };
function micOff() { clearTimeout(mt); mic = null; $('mic').className = ''; $('mic').textContent = '話す'; }
function stopMic() { if (mic) { const x = mic; micOff(); try { x.abort(); } catch (e) {} } }
if (!SR) $('mic').hidden = true;
$('mic').onclick = () => {
  if (mic) { mic.stop(); return; }
  const x = mic = new SR(), before = ed ? $('txt').value.trim() : ''; let got = false;
  x.lang = 'ja-JP'; x.interimResults = true; $('ms').textContent = '';
  if (!ed) touched = touched.d && sel === $('fd').value ? { d: 1 } : {};
  x.onresult = e => { if (mic !== x) return; got = true; $('txt').value = (before ? before + ' ' : '') + [...e.results].map(a => a[0].transcript).join('').replace(/。$/, ''); read(); };
  x.onerror = e => { if (mic === x && e.error !== 'aborted') $('ms').textContent = (MW[e.error] || 'うまく聞き取れませんでした') + '。キーボードのマイクでも話せます'; };
  x.onend = () => { if (mic === x) { micOff(); if (!got && !$('ms').textContent) $('ms').textContent = '何も聞き取れませんでした'; } };
  $('mic').className = 'on'; $('mic').textContent = '聞いています（押すと終わり）';
  try { x.start(); } catch (e) { micOff(); $('ms').textContent = '始められませんでした。キーボードのマイクでも話せます'; return; }
  mt = setTimeout(() => { if (mic === x) stopMic(); }, 30000);
};

/* ---------- ボタン ---------- */
const pick = e => { const b = e.target.closest('[data-id]'), x = b && find(b.dataset.id); if (x) openView(x); };
$('pad').onclick = e => { const a = e.target.dataset.a; if (cur && e.target.closest('.job')) return openView(cur); if (a === 'done' && cur) finish(cur.id); if (a === 'skip') paper.next(); };
$('dues').onclick = e => { const b = e.target.closest('[data-due]'); if (b) paper.to(b.dataset.due); else if (e.target.closest('[data-un]')) $('und').showModal(); };
$('list').onclick = $('unl').onclick = pick;
for (const i of ['und', 'menu', 'view']) $(i).onclick = e => { if (e.target === $(i)) $(i).close(); };
$('grid').onclick = e => { const b = e.target.closest('[data-d]'); if (b) { sel = b.dataset.d; draw(); } };
const mv = k => { const d = new Date(ym[0], ym[1] + k, 1); ym = [d.getFullYear(), d.getMonth()]; draw(); }; $('prev').onclick = () => mv(-1); $('nxt').onclick = () => mv(1); // flip.js があれば、めくる動きに替わる
$('addday').onclick = () => openForm(null, sel); $('add').onclick = () => openForm();
$('tabT').onclick = () => { tab = 't'; draw(); }; $('tabC').onclick = () => { tab = 'c'; draw(); };
$('undo').onclick = () => { $('toast').hidden = true; const f = undoFn; undoFn = null; if (f) f(); };
$('ham').onclick = $('st').onclick = () => { showState(); $('km').textContent = $('pm').textContent = ''; showPush(); $('menu').showModal(); };
$('mc').onclick = () => $('menu').close(); $('now').onclick = () => { state = 'busy'; sync(); };
$('cut').onclick = () => { const n = pending(); if (n && $('cut').dataset.sure !== '1') { $('cut').dataset.sure = '1'; $('km').textContent = '未送信が ' + n + '件あります。外しても端末には残ります。もう一度押すと外します'; return; } $('cut').dataset.sure = ''; try { localStorage.removeItem(LK); } catch (e) {} state = 'idle'; showState(); $('km').textContent = '鍵を外しました'; };
$('kf').onsubmit = async e => {
  e.preventDefault(); const k = $('key').value.trim().replace(/^Bearer\s+/i, ''); if (!k) return;
  if (!/^[\x21-\x7e]+$/.test(k)) { $('km').textContent = '鍵ではない文字が混ざっています'; return; }
  $('km').textContent = '確かめています'; $('kb').disabled = true;
  try { await checkKey(k); localStorage.setItem(LK, k); $('key').value = ''; $('km').textContent = ''; await sync(); $('km').textContent = state === 'ok' ? 'つながりました' : ''; }
  catch (x) { $('km').textContent = x instanceof Stop ? x.message : 'つながりません。電波を確かめてください'; }
  $('kb').disabled = false;
};

/* ---------- 通知 ---------- */
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromU = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt());
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
async function pushFile(key) {
  const r = await api('/contents/push.json', key);
  if (r.status === 404) { await checkKey(key); return { sha: null, d: null }; }
  if (!r.ok) refuse(r);
  const j = await r.json(); let d; try { d = JSON.parse(unb64(j.content)); } catch (e) {}
  if (!d || !d.vapid || !Array.isArray(d.subs)) throw new Stop('通知の設定が読めません');
  return { sha: j.sha, d };
}
async function showPush() {
  let on = false;
  try { on = canPush && Notification.permission === 'granted' && !!(await (await navigator.serviceWorker.ready).pushManager.getSubscription()); } catch (e) {}
  $('pt').textContent = !canPush ? 'この開き方では通知を使えません。iPhoneでは、ホーム画面のアイコンから開いてください。' : Notification.permission === 'denied' ? '通知が止められています。端末の設定で「日めくり」の通知を許可してください。' : on ? 'この端末に、予定の1週間前と前日の朝に知らせます。' : '予定の1週間前と前日の朝に、この端末へ知らせます。';
  $('pb').textContent = on ? '試しの通知を送る' : '通知をオンにする'; $('pb').disabled = !canPush;
}
$('pb').onclick = async () => {
  const say = m => $('pm').textContent = m, key = getKey();
  if (!key) return say('先に、上の鍵をつないでください');
  let step = Notification.requestPermission();         // 押した直後に呼ばないと、iPhone で断られる
  $('pb').disabled = true; say('設定しています');
  try {
    if (await step !== 'granted') throw new Stop('通知が許可されませんでした');
    const reg = await navigator.serviceWorker.ready;
    for (let i = 0; ; i++) {
      let { sha, d } = await pushFile(key);
      if (!d) { // 通知を送るための鍵の組。自分の端末に知らせるためだけのもので、非公開の箱に置く
        const p = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
        d = { vapid: { pub: b64u(await crypto.subtle.exportKey('raw', p.publicKey)), priv: (await crypto.subtle.exportKey('jwk', p.privateKey)).d }, subs: [] };
      }
      let s = await reg.pushManager.getSubscription();
      if (s && s.options.applicationServerKey && b64u(s.options.applicationServerKey) !== d.vapid.pub) { await s.unsubscribe(); s = null; }
      if (!s) s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromU(d.vapid.pub) });
      const sub = s.toJSON();
      d.subs = [...d.subs.filter(x => x.sub.endpoint !== sub.endpoint), { name: /iPhone/.test(navigator.userAgent) ? 'iPhone' : 'パソコン', at: new Date().toISOString(), sub }];
      const r = await api('/contents/push.json', key, { method: 'PUT', body: JSON.stringify({ message: '通知をオンにする', content: b64(JSON.stringify(d, null, 1) + '\n'), ...(sha ? { sha } : {}) }) });
      if ((r.status === 409 || r.status === 422) && i < 4) { await new Promise(f => setTimeout(f, 500)); continue; }
      if (!r.ok) refuse(r); break;
    }
    say('設定しました。試しの通知が、数分以内に届きます');
  } catch (e) { say(e instanceof Stop ? e.message : 'うまくいきませんでした（' + (e.name || '') + '）'); }
  await showPush();
};

/* ---------- 始める ---------- */
load(); draw(); sync();
addEventListener('online', () => sync()); addEventListener('offline', () => { state = 'off'; showState(); });
addEventListener('storage', e => { if (e.key === LS) { load(); draw(); } });  // 同じ端末の別の窓
function wake() { if (document.hidden) return; if (shown !== T()) { shown = sel = T(); const n = new Date(); ym = [n.getFullYear(), n.getMonth()]; skip = 0; } draw(); sync(); }
document.addEventListener('visibilitychange', wake); setInterval(wake, 60000);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
