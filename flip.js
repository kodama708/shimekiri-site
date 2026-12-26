// カレンダーを紙のようにめくる（下から上へなぞると次の月、上から下へなぞると前の月）
// app.js の ym・draw・monthTitle・monthCells・monthRows を使う
flipping = (() => {
  const wall = $('wall'), stage = $('stage'), calm = matchMedia('(prefers-reduced-motion:reduce)');
  const N = 12, clamp = x => Math.max(0, Math.min(1, x)); // N は紙の曲がりを作る横長の帯の数
  const shift = k => { const d = new Date(ym[0], ym[1] + k, 1); return [d.getFullYear(), d.getMonth()]; };
  const html = ([y, m]) => `<header><button>‹</button><h2>${monthTitle(y, m)}</h2><button>›</button></header><div class="g" style="grid-template-rows:${monthRows(y, m)}">${monthCells(y, m)}</div>`;
  // turn: めくっている途中の紙。k は 1 が次の月・-1 が前の月、p は 0（下りている）から 1（めくり終わり）
  let turn = null, g = null, ate = false;

  function build(k) {
    const H = stage.clientHeight, sh = H / N, flip = document.createElement('div'), pg = document.createElement('div');
    flip.id = 'flip'; flip.inert = true;
    pg.className = 'page'; pg.innerHTML = html(k > 0 ? ym : shift(-1)); pg.style.height = H + 'px';
    const segs = []; let parent = flip, under = null;
    for (let i = 0; i < N; i++) {
      const s = document.createElement('div'), a = document.createElement('div'), b = document.createElement('div'), c = pg.cloneNode(true);
      s.className = 'strip'; s.style.top = (i ? sh : 0) + 'px'; s.style.height = sh + 'px';
      a.className = 'face'; b.className = 'rear'; c.style.top = -i * sh + 'px';
      a.append(c); s.append(a, b); parent.append(s); segs.push(s); parent = s;
    }
    if (k > 0) { under = document.createElement('div'); under.id = 'under'; under.className = 'page'; under.inert = true; under.innerHTML = html(shift(1)); stage.append(under); }
    stage.append(flip);
    turn = { k, p: 0, segs, under, flip, raf: 0, goal: null };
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
    if (t.goal === (t.k > 0 ? 1 : 0)) ym = shift(t.k);
    draw(); t.flip.remove(); t.under?.remove();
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
  const press = k => { if (g?.on) return; end(); if (calm.matches) { ym = shift(k); return draw(); } build(k); settle(k > 0 ? 1 : 0, 650); };
  $('prev').onclick = () => press(-1); $('nxt').onclick = () => press(1);

  // 指（パソコンではマウス）でなぞる
  wall.addEventListener('pointerdown', e => {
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
      if (Math.abs(dx) > Math.abs(dy)) { g = null; return; } // 横なぞりは何もしない
      g.on = true; g.y = e.clientY; build(dy < 0 ? 1 : -1);
      wall.classList.add('drag'); try { wall.setPointerCapture(e.pointerId); } catch (x) {}
      return;
    }
    if (!turn) return;
    g.log.push([e.timeStamp, e.clientY]); if (g.log.length > 6) g.log.shift();
    const q = (e.clientY - g.y) / (stage.clientHeight * .85);
    pose(clamp(turn.k > 0 ? -q : 1 - q));
  });
  const up = e => {
    if (!g || e.pointerId !== g.id) return;
    const s = g; g = null; wall.classList.remove('drag');
    if (!s.on || !turn) return;
    const [t0, y0] = s.log[0], dt = e.timeStamp - t0;
    const v = dt > 0 ? (s.log.at(-1)[1] - y0) / dt * -turn.k : 0; // めくる向きへの速さ（px/ミリ秒）
    const amt = turn.k > 0 ? turn.p : 1 - turn.p;
    const go = e.type !== 'pointercancel' && (v > .35 || amt > .3 && v > -.35), goal = go === turn.k > 0 ? 1 : 0;
    settle(goal, 180 + 300 * Math.abs(goal - turn.p));
  };
  addEventListener('pointerup', up); addEventListener('pointercancel', up);
  wall.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
  wall.addEventListener('dragstart', e => e.preventDefault());
  wall.addEventListener('click', e => { if (ate && e.detail) { e.stopPropagation(); e.preventDefault(); } ate = false; }, true); // なぞった直後は、日付を押したことにしない
  addEventListener('resize', end);
  return () => !!turn;
})();
