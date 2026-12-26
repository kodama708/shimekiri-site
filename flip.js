// 紙をめくる動き。カレンダー（次の月・前の月）と「今日」（次の予定・前の予定）の両方で使う
// 下から上へなぞると次、上から下へなぞると前。中身は app.js の関数で作る
{
const calm = matchMedia('(prefers-reduced-motion:reduce)'), N = 12, clamp = x => Math.max(0, Math.min(1, x)); // N は紙の曲がりを作る横長の帯の数
// grab: なぞる場所　stage: 紙を置く場所　cls: 紙の見た目　page(t): t の紙の中身　here(): 今の t　near(k): 次(1)・前(-1)の t、無ければ undefined　show(t): t に替えて描き直す
function makeFlip({ grab, stage, cls, page, here, near, show }) {
  // turn: めくっている途中の紙。k は 1 が次・-1 が前、p は 0（下りている）から 1（めくり終わり）
  let turn = null, g = null, ate = false;
  const div = (c, h) => { const d = document.createElement('div'); d.className = c; if (h != null) d.innerHTML = h; return d; };

  function build(k, to) {
    const H = stage.clientHeight, sh = H / N, flip = div('flip'), pg = div(cls, page(k > 0 ? here() : to));
    flip.inert = true; pg.style.height = H + 'px';
    const segs = []; let parent = flip, under = null;
    for (let i = 0; i < N; i++) {
      const s = div('strip'), a = div('face'), b = div('rear'), c = pg.cloneNode(true);
      s.style.top = (i ? sh : 0) + 'px'; s.style.height = sh + 'px'; c.style.top = -i * sh + 'px';
      a.append(c); s.append(a, b); parent.append(s); segs.push(s); parent = s;
    }
    if (k > 0) { under = div(cls + ' under', page(to)); under.inert = true; stage.append(under); }
    stage.append(flip);
    turn = { k, to, p: 0, segs, under, flip, raf: 0, goal: null };
    pose(k > 0 ? 0 : 1);
  }
  function pose(p) {
    turn.p = p;
    const ang = i => { const x = clamp(p * 1.5 - .5 * (1 - i / (N - 1))); return 172 * x * x * (3 - 2 * x); }; // 下の端から先に持ち上がる
    const dark = i => (.18 * Math.sin((ang(Math.max(0, i - 1)) + ang(Math.min(N - 1, i))) / 2 * Math.PI / 180)).toFixed(3);
    let prev = 0;
    turn.segs.forEach((s, i) => {
      const a = ang(i);
      s.style.transform = `rotateX(${a - prev}deg)`; prev = a;
      s.style.setProperty('--s', dark(i)); s.style.setProperty('--e', dark(i + 1));
      s.children[0].style.visibility = a > 100 ? 'hidden' : ''; s.children[1].style.visibility = a < 80 ? 'hidden' : '';
    });
    turn.flip.style.setProperty('--o', p > .85 ? (1 - p) / .15 : 1); // 親を薄くすると奥行きが消えるので、紙の面だけ薄くする
    if (turn.under) turn.under.style.setProperty('--sh', (.16 * (1 - p)).toFixed(3));
  }
  function end() { // 途中でも、行き先まで一気に終わらせる
    if (!turn) return;
    cancelAnimationFrame(turn.raf);
    const t = turn; turn = null;
    if (t.goal === (t.k > 0 ? 1 : 0)) show(t.to); else draw();
    t.flip.remove(); t.under?.remove();
  }
  function settle(goal, ms) {
    const t = turn, from = t.p, t0 = performance.now(); t.goal = goal;
    if (calm.matches || from === goal) return end();
    const step = n => {
      if (turn !== t) return;
      const x = clamp((n - t0) / ms), e = ms > 500 ? (x < .5 ? 2 * x * x : 1 - 2 * (1 - x) ** 2) : 1 - (1 - x) ** 2;
      pose(from + (goal - from) * e);
      if (x < 1) t.raf = requestAnimationFrame(step); else end();
    };
    t.raf = requestAnimationFrame(step);
  }
  // ボタンや一覧から。to は、めくり終わりを待たずに続けて押せるよう、前の動きを終わらせてから決める
  function go(k, to) {
    if (g?.on) return;
    end(); to ??= near(k); if (to === undefined) return;
    if (calm.matches) return show(to);
    build(k, to); settle(k > 0 ? 1 : 0, 650);
  }

  // 指（パソコンではマウス）でなぞる
  grab.addEventListener('pointerdown', e => {
    if (g || e.button) return;
    end(); ate = false;
    g = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false, log: [[e.timeStamp, e.clientY]] };
  });
  addEventListener('pointermove', e => {
    if (!g || e.pointerId !== g.id) return;
    if (!g.on) {
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (Math.hypot(dx, dy) < 8) return;
      ate = true;
      const k = dy < 0 ? 1 : -1, to = Math.abs(dx) > Math.abs(dy) ? undefined : near(k); // 横なぞりは何もしない
      if (to === undefined) { g = null; return; }
      g.on = true; g.y = e.clientY; build(k, to);
      grab.classList.add('drag'); try { grab.setPointerCapture(e.pointerId); } catch (x) {}
      return;
    }
    if (!turn) return;
    g.log.push([e.timeStamp, e.clientY]); if (g.log.length > 6) g.log.shift();
    const q = (e.clientY - g.y) / (stage.clientHeight * .85);
    pose(clamp(turn.k > 0 ? -q : 1 - q));
  });
  const up = e => {
    if (!g || e.pointerId !== g.id) return;
    const s = g; g = null; grab.classList.remove('drag');
    if (!s.on || !turn) return;
    const [t0, y0] = s.log[0], dt = e.timeStamp - t0;
    const v = dt > 0 ? (s.log.at(-1)[1] - y0) / dt * -turn.k : 0; // めくる向きへの速さ（px/ミリ秒）
    const amt = turn.k > 0 ? turn.p : 1 - turn.p;
    const ok = e.type !== 'pointercancel' && (v > .35 || amt > .3 && v > -.35), goal = ok === turn.k > 0 ? 1 : 0;
    settle(goal, 180 + 300 * Math.abs(goal - turn.p));
  };
  addEventListener('pointerup', up); addEventListener('pointercancel', up);
  grab.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
  grab.addEventListener('dragstart', e => e.preventDefault());
  grab.addEventListener('click', e => { if (ate && e.detail) { e.stopPropagation(); e.preventDefault(); } ate = false; }, true); // なぞった直後は、押したことにしない
  addEventListener('resize', end);
  return { busy: () => !!turn, go };
}

// カレンダー
const month = k => { const d = new Date(ym[0], ym[1] + k, 1); return [d.getFullYear(), d.getMonth()]; };
const cal = makeFlip({
  grab: $('wall'), stage: $('stage'), cls: 'page', here: () => ym, near: month, show: t => { ym = t; draw(); },
  page: ([y, m]) => `<header><button>‹</button><h2>${monthTitle(y, m)}</h2><button>›</button></header><div class="g" style="grid-template-rows:${monthRows(y, m)}">${monthCells(y, m)}</div>`
});
$('prev').onclick = () => cal.go(-1); $('nxt').onclick = () => cal.go(1);

// 今日。t は予定の id。最後の次は1件目に戻り、1件目より前にはめくれない
const place = id => queue().job.findIndex(x => x.id === id);
const pad = makeFlip({
  grab: $('pad'), stage: $('desk'), cls: 'page leaf', here: () => cur?.id, show: showJob,
  near: k => { const l = queue().job, i = place(cur?.id); return l.length < 2 || k < 0 && i < 1 ? undefined : l[(i + k) % l.length].id; },
  page: id => { const l = queue().job, i = place(id); return sheet(l[i], i, l.length); }
});
paper = { cal: cal.busy, day: pad.busy, next: () => pad.go(1), to: id => { if (id !== cur?.id) pad.go(place(id) > place(cur?.id) ? 1 : -1, id); } };
}
