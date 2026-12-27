// 日付の読み取りと、2か所の変更の合わせ方（画面に触らない計算だけ）
const W = '日月火水木金土';
const P = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + P(d.getMonth() + 1) + '-' + P(d.getDate());
const day = s => { const [a, b, c] = s.split('-').map(Number); return new Date(a, b - 1, c); };
const plus = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

// 「二十日」「三時」のような漢数字を、日付や時刻の前だけ数字にする
function kanjiNum(s) {
  const D = '〇一二三四五六七八九';
  return s.replace(/[一二三四五六七八九十]+(?=月|日(?!本|曜)|時(?!間)|週間後)/g, k => {
    if (!k.includes('十')) return [...k].map(c => D.indexOf(c)).join('');
    const [a, b] = k.split('十');
    return (a ? D.indexOf(a) : 1) * 10 + (b ? D.indexOf(b) : 0);
  });
}

// 書いた言葉から、内容・日付・時刻・種類（締切 due／予定 event）を読み取る
// 「場所は4号館」があれば、場所として分ける
function parse(raw, now = new Date()) {
  const r = raw.match(/[、。\s]*場所[はが:：]\s*(.+)$/);
  if (!r) return { ...parseWhen(raw, now), place: null };
  let head = raw.slice(0, r.index), place = r[1];
  if (!head.trim()) { const q = place.match(/^([^、。\s]+)[、。\s]*(.*)$/); place = q ? q[1] : place; head = q ? q[2] : ''; }
  return { ...parseWhen(head, now), place: place.replace(/(です)?[。、\s]*$/, '') || null };
}
function parseWhen(raw, now) {
  const M = '\u0001';
  let s = kanjiNum(raw.normalize('NFKC').trim()), date = null, time = null, end = null;
  const t0 = plus(now, 0), y = t0.getFullYear(), m = t0.getMonth();
  const mk = (a, b, c) => { const d = new Date(a, b, c); return d.getMonth() === ((b % 12) + 12) % 12 && d.getDate() === c ? d : null; };
  const mon = plus(t0, -((t0.getDay() + 6) % 7)); // 週は月曜はじまり
  const rules = [
    [/(\d{4})[年\/\-](\d{1,2})[月\/\-](\d{1,2})日?/, r => mk(+r[1], r[2] - 1, +r[3])],
    [/(\d{1,2})(?:月|\/)(\d{1,2})日?(?!\d)/, r => { const d = r[1] >= 1 && r[1] <= 12 ? mk(y, r[1] - 1, +r[2]) : null; return d && d < t0 ? mk(y + 1, r[1] - 1, +r[2]) : d; }],
    [/明々後日|しあさって/, () => plus(t0, 3)], [/明後日|あさって/, () => plus(t0, 2)], [/明日|あした/, () => plus(t0, 1)], [/今日|きょう|本日/, () => t0],
    [/(\d+)日後/, r => plus(t0, +r[1])], [/(\d+)週間後/, r => plus(t0, r[1] * 7)],
    [/来月末/, () => new Date(y, m + 2, 0)], [/(?:今)?月末/, () => new Date(y, m + 1, 0)],
    [/(再来月|来月|今月)の?(\d{1,2})日/, r => mk(y, m + { 再来月: 2, 来月: 1, 今月: 0 }[r[1]], +r[2])],
    [/(再来週|来週|今週)の?([月火水木金土日])(?:曜日?)?/, r => plus(mon, { 再来週: 14, 来週: 7, 今週: 0 }[r[1]] + (W.indexOf(r[2]) + 6) % 7)],
    [/([月火水木金土日])曜日?/, r => plus(t0, (W.indexOf(r[1]) - t0.getDay() + 7) % 7)],
    [/(\d{1,2})日(?!間|中|目)/, r => { let d = mk(y, m, +r[1]); if (!d || d < t0) d = mk(y, m + 1, +r[1]); return d; }]
  ];
  for (const [re, f] of rules) {
    const r = s.match(re); if (!r) continue;
    const d = f(r);
    if (d) { date = iso(d); s = s.replace(r[0], M); break; }
  }
  const clock = (h, a, b, half) => P(+h) + ':' + P(+(a || b || (half ? 30 : 0)));
  const r = s.match(/(午前|午後|朝|昼|夕方|夜)?の?(\d{1,2})(?::(\d{2})|時(?!間)(?:(\d{1,2})分|(半))?)(?:(?:から|~|〜|-)(\d{1,2})(?::(\d{2})|時(?!間)(?:(\d{1,2})分|(半))?)(?:まで)?)?/);
  if (r) {
    const pm = /午後|夕方|夜/.test(r[1] || '');
    const h = +r[2] + (pm && r[2] < 12 ? 12 : 0), n = +(r[3] || r[4] || (r[5] ? 30 : 0));
    if (h < 24 && n < 60) {
      time = P(h) + ':' + P(n);
      if (r[6]) { const e = +r[6] + (pm && r[6] < 12 ? 12 : 0); if (e < 24) end = clock(e, r[7], r[8], r[9]); }
      s = s.replace(r[0], M);
    }
  }
  const due = /まで|締め?切|〆切|提出/.test(s);
  if (!date && !time) return { title: raw.trim(), date, time, end, kind: 'due' };
  s = s.replace(/(が|は|の)?(締め?切り?|〆切)/g, ' ').replace(/[（(][月火水木金土日][)）]/, '')
    .replace(/(\s)[はがを]?\u0001/g, '$1' + M).replace(/\u0001\s*(?=\u0001)/g, '')
    .replace(/\u0001(までに|までの|まで|から|に|の|は|が|、|,)*/g, ' ')
    .replace(/\s+/g, ' ').trim().replace(/[、。]$/, '');
  return { title: s, date, time, end, kind: end || time && !due ? 'event' : 'due' };
}

// 予定の種類。名前、場所の順に言葉を見て決める。上にあるものほど先に当てはめ、どれにも無ければ「その他」
const CATS = [
  ['race', '競馬', /競馬|馬券|(?<![A-Za-z0-9])\d{1,2}R(?![A-Za-z0-9])|未勝利|新馬戦|ステークス|記念(?!日|写真|撮影)|ダービー|オークス|天皇賞|桜花賞|皐月賞|菊花賞|ジャパンカップ|WINS|ウインズ/i],
  ['errand', '用事', /病院|歯医者|歯科|眼科|皮膚科|耳鼻科|内科|整形外科|クリニック|通院|健診|検診|健康診断|予防接種|ワクチン|美容院|美容室|散髪|床屋|役所|郵便局|銀行|免許|手続き|受け取り|受取|荷物|宅配|配達|修理|引っ?越し|クリーニング/],
  ['play', 'おでかけ・遊び', /遊|旅行|デート|ごはん|ご飯|ランチ|ディナー|食事|飲み会|飲みに|焼肉|寿司|カフェ|映画|ライブ|コンサート|カラオケ|ボウリング|温泉|水族館|動物園|美術館|博物館|ディズニー|祭り|花火|初詣|忘年会|新年会|誕生日|買い物/],
  ['univ', '大学・研究室', /大学|研究|ゼミ|授業|講義|実験|レポート|課題|試験|テスト|発表|輪講|勉強会|教授|先生|履修|学会|院試|補講|添削|打ち合わせ|ミーティング|号館/],
  ['other', 'その他', /^/]
];
const guess = (title, place) => { for (const t of [title, place]) if (t) for (const [k, , re] of CATS) if (k !== 'other' && re.test(t.normalize('NFKC'))) return k; return 'other'; };
const catOf = x => CATS.some(c => c[0] === x.cat) ? x.cat : guess(x.title, x.place); // 自分で選んだもの（cat）があれば、それを使う
const catName = k => CATS.find(c => c[0] === k)[1];

// 前に合わせた時点（base）と比べて、自分（mine）と相手（theirs）の変えた所だけを合わせる。
// 同じ項目を両方で変えたときは自分のほう。片方が消し、もう片方が直していたら残す。
const FIELDS = ['title', 'date', 'time', 'end', 'place', 'memo', 'kind', 'cat', 'done'];
const same = (a, b) => FIELDS.every(k => (a[k] ?? null) === (b[k] ?? null));
function merge(base, mine, theirs) {
  const map = l => new Map(l.map(x => [x.id, x])), B = map(base), A = map(mine), T = map(theirs), out = [];
  for (const id of new Set([...T.keys(), ...A.keys()])) {
    const b = B.get(id), a = A.get(id), t = T.get(id);
    if (a && t) {
      const x = { ...t };
      for (const k of FIELDS) if (!b || (a[k] ?? null) !== (b[k] ?? null)) x[k] = a[k] ?? null;
      out.push(x);
    } else {
      const only = a || t;
      if (!b || !same(only, b)) out.push({ ...only });
    }
  }
  return out;
}
const sameList = (a, b) => { const m = new Map(b.map(x => [x.id, x])); return a.length === b.length && a.every(x => m.has(x.id) && same(x, m.get(x.id))); };
if (typeof module !== 'undefined') module.exports = { parse, merge, sameList, iso, guess };
