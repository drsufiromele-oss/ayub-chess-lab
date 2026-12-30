/* Ayub Chess Lab — Fasa 1
   Pembukaan (SRS) · Teka-teki · Endgame · Kemajuan
   Semua data kekal dalam peranti (localStorage). */
'use strict';

var PIECE = {
  wK: 'pieces/wK.svg', wQ: 'pieces/wQ.svg', wR: 'pieces/wR.svg',
  wB: 'pieces/wB.svg', wN: 'pieces/wN.svg', wP: 'pieces/wP.svg',
  bK: 'pieces/bK.svg', bQ: 'pieces/bQ.svg', bR: 'pieces/bR.svg',
  bB: 'pieces/bB.svg', bN: 'pieces/bN.svg', bP: 'pieces/bP.svg'
};
var FILES = 'abcdefgh';
var KEY = 'ayubchess_v1';
var BOXDAYS = [0, 1, 2, 4, 7, 15, 30, 60];
var DAYMS = 86400000;

/* ---------- simpanan ---------- */
var DEFPREFS = { size: 'm', sound: true, coords: true, gate: true };
var S = (function () {
  try {
    var o = JSON.parse(localStorage.getItem(KEY));
    if (o && o.srs && o.stats) {
      if (!o.prefs) o.prefs = { size: 'm', sound: true, coords: true };
      return o;
    }
  } catch (e) {}
  return { srs: {}, stats: { c: 0, w: 0, days: {} }, prefs: { size: 'm', sound: true, coords: true }, v: 2 };
})();
function pref(k) { return (S.prefs && S.prefs[k] != null) ? S.prefs[k] : DEFPREFS[k]; }
function setPref(k, v) { S.prefs[k] = v; save(); applyPrefs(); }
function applyPrefs() {
  try {
    document.documentElement.setAttribute('data-size', pref('size'));
    document.documentElement.setAttribute('data-coords', pref('coords') ? '1' : '0');
  } catch (e) {}
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }


/* ---------- ENJIN: Stockfish (asm.js) dalam Worker ---------- */
var Eng = (function () {
  var w = null, ready = false, waiting = [], cur = null;
  function src() {
    var el = document.getElementById('sf-src');
    if (el) {
      var b = new Blob([el.textContent], { type: 'application/javascript' });
      return URL.createObjectURL(b);
    }
    return 'vendor/sf/stockfish.asm.js';
  }
  function init(cb) {
    if (ready) { if (cb) cb(); return; }
    if (cb) waiting.push(cb);
    if (w) return;
    try {
      w = new Worker(src());
    } catch (e) { w = null; return; }
    w.onmessage = function (e) {
      var l = String(e.data || '');
      if (l === 'uciok') {
        w.postMessage('setoption name Hash value 16');
        w.postMessage('isready');
        return;
      }
      if (l === 'readyok') {
        ready = true;
        var a = waiting; waiting = [];
        for (var i = 0; i < a.length; i++) if (a[i]) a[i]();
        return;
      }
      if (cur) cur(l);
    };
    w.postMessage('uci');
  }
  function parse(l) {
    var d = / depth (\d+)/.exec(l);
    var m = / score (cp|mate) (-?\d+)/.exec(l);
    var pv = / pv ([a-h1-8nbrqk ]+)/.exec(l);
    if (!m) return null;
    return {
      depth: d ? +d[1] : 0,
      mate: m[1] === 'mate' ? +m[2] : null,
      cp: m[1] === 'cp' ? +m[2] : 0,
      pv: pv ? pv[1].trim().split(' ') : []
    };
  }
  function analyse(fen, opts, onInfo, onDone) {
    init(function () {
      if (cur) { try { w.postMessage('stop'); } catch (e) {} }
      var turn = fen.split(' ')[1];
      cur = function (l) {
        if (l.indexOf('info ') === 0 && l.indexOf(' pv ') > 0) {
          var r = parse(l);
          if (r) {
            if (turn === 'b') { if (r.mate !== null) r.mate = -r.mate; else r.cp = -r.cp; }
            r.fen = fen;
            onInfo(r);
          }
        } else if (l.indexOf('bestmove') === 0) {
          cur = null;
          onDone && onDone(l.split(' ')[1]);
        }
      };
      w.postMessage('position fen ' + fen);
      w.postMessage('go depth ' + (opts.depth || 10) + ' movetime ' + (opts.movetime || 1800));
    });
  }
  function pvSan(fen, pv, n) {
    var g = new Chess(fen), out = [];
    for (var i = 0; i < pv.length && i < (n || 7); i++) {
      var u = pv[i], mv = null;
      try {
        mv = g.move(u.length > 4 ? { from: u.slice(0, 2), to: u.slice(2, 4), promotion: u.slice(4, 5) } : { from: u.slice(0, 2), to: u.slice(2, 4) });
      } catch (e) { mv = null; }
      if (!mv) break;
      out.push(mv.san);
    }
    return out.join(' ');
  }
  return { analyse: analyse, pvSan: pvSan };
})();

function evalText(info) {
  if (info.mate !== null) return (info.mate >= 0 ? 'M' : '-M') + Math.abs(info.mate);
  var s = info.cp / 100;
  return (s > 0 ? '+' : '') + s.toFixed(2);
}
function drawEng(box, info) {
  var whitePct;
  if (info.mate !== null) whitePct = info.mate > 0 ? 100 : 0;
  else whitePct = 50 + 50 * Math.tanh(info.cp / 400);
  var line = Eng.pvSan(info.fen, info.pv, 7);
  box.innerHTML =
    '<div class="ebar"><i style="width:' + whitePct.toFixed(1) + '%"></i></div>' +
    '<div class="erow"><b>' + evalText(info) + '</b><span class="muted"> · kedalaman ' + info.depth + '</span></div>' +
    (line ? '<div class="erow muted">' + esc(line) + '</div>' : '');
}

/* ---------- SRS ---------- */
function srs(k) { return S.srs[k] || { box: 0, due: 0, ok: 0, bad: 0 }; }
function isDue(k) { return srs(k).due <= Date.now(); }
function good(k) {
  var e = srs(k); e.box = Math.min((e.box || 0) + 1, 6); e.ok = (e.ok || 0) + 1;
  e.due = Date.now() + BOXDAYS[e.box] * DAYMS; S.srs[k] = e; save();
}
function bad(k) {
  var e = srs(k); e.box = Math.max(0, (e.box || 0) - 1); e.bad = (e.bad || 0) + 1;
  e.due = Date.now() + 3 * 3600000; S.srs[k] = e; save();
}
function dueText(k) {
  var d = Math.round((srs(k).due - Date.now()) / DAYMS);
  if (d <= 0) return 'sekarang';
  if (d === 1) return 'esok';
  return 'dalam ' + d + ' hari';
}
function todayKey() {
  var d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function dayStr(offset) {
  var d = new Date(Date.now() + offset * DAYMS);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function streak() {
  var n = 0, i = 0;
  if (!(S.stats.days[todayKey()] && S.stats.days[todayKey()].done)) i = -1;
  while (true) {
    var d = S.stats.days[dayStr(i)];
    if (d && d.done) { n++; i--; } else break;
  }
  return n;
}
function stat(c, w) { S.stats.c += c; S.stats.w += w; save(); }
function statCat(cat, c, w) {
  if (!S.cat) S.cat = {};
  var e = S.cat[cat] || { c: 0, w: 0 };
  e.c += c; e.w += w; S.cat[cat] = e; save();
}
function markDoneToday() {
  var k = todayKey();
  if (!S.stats.days[k]) S.stats.days[k] = { c: 0, w: 0, done: false };
  S.stats.days[k].done = true; save();
}

/* ---------- papan ---------- */
function renderBoard(el, st) {
  el.className = 'board';
  el.setAttribute('data-fen', st.fen);
  var g = new Chess(st.fen);
  var ranks = st.flip ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
  var files = st.flip ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  var html = '';
  for (var i = 0; i < 8; i++) {
    for (var j = 0; j < 8; j++) {
      var f = files[j], r = ranks[i], sq = FILES[f] + r;
      var light = ((f + r) % 2 === 0);
      var pc = g.get(sq);
      var cls = 'sq ' + (light ? 'l' : 'd');
      if (st.sel === sq) cls += ' sel';
      if (st.targets && st.targets.indexOf(sq) >= 0) cls += ' tgt' + (pc ? ' has' : '');
      if (st.last && st.last.indexOf(sq) >= 0) cls += ' last';
      if (st.good === sq) cls += ' good';
      var inner = '';
      if (pc) inner += '<img class="pc" alt="' + pc.color + pc.type + '" src="' + PIECE[pc.color + pc.type.toUpperCase()] + '">';
      if (pref('coords')) {
        if (i === 7) inner += '<span class="coord f">' + FILES[f] + '</span>';
        if (j === 0) inner += '<span class="coord r">' + r + '</span>';
      }
      html += '<div class="' + cls + '" data-sq="' + sq + '">' + inner + '</div>';
    }
  }
  el.innerHTML = html;
}
function bindBoard(el, handler) {
  el.onclick = function (ev) {
    var t = ev.target.closest ? ev.target.closest('.sq') : null;
    if (t) handler(t.getAttribute('data-sq'));
  };
}

/* ---------- bunyi & getar ---------- */
var AC = null;
function beep(kind) {
  if (S.prefs && S.prefs.sound === false) return;
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    if (AC.state === 'suspended') AC.resume();
    var t0 = AC.currentTime;
    var seq = kind === 'ok' ? [[660, 0], [880, 0.09]]
      : kind === 'bad' ? [[220, 0], [180, 0.08]]
      : kind === 'done' ? [[523, 0], [659, 0.1], [784, 0.2]]
      : [[440, 0]];
    seq.forEach(function (a) {
      var o = AC.createOscillator(), g = AC.createGain();
      o.type = kind === 'bad' ? 'square' : 'sine';
      o.frequency.value = a[0];
      g.gain.setValueAtTime(0.0001, t0 + a[1]);
      g.gain.exponentialRampToValueAtTime(kind === 'bad' ? 0.05 : 0.08, t0 + a[1] + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + a[1] + 0.13);
      o.connect(g); g.connect(AC.destination);
      o.start(t0 + a[1]); o.stop(t0 + a[1] + 0.16);
    });
  } catch (e) {}
  try { if (navigator.vibrate) navigator.vibrate(kind === 'bad' ? 30 : 15); } catch (e) {}
}

/* ---------- util ---------- */
function mvUci(m) { return m.from + m.to + (m.promotion || ''); }
function shake(el) {
  if (!el) return;
  el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
  setTimeout(function () { el.classList.remove('shake'); }, 400);
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }
function hint(san) {
  var names = { K: 'Raja', Q: 'Ratu', R: 'Roke', B: 'Gajah', N: 'Kuda' };
  var ch = san[0];
  if (names[ch]) {
    var cap = san.indexOf('x') >= 0;
    return 'Petunjuk: ' + names[ch] + (cap ? ' menangkap' : ' bergerak') + '.';
  }
  return 'Petunjuk: bidak.';
}
var view = document.getElementById('view');
function header() {
  var s = streak();
  var el = document.getElementById('streakBox');
  if (el) el.textContent = '🔥 ' + s;
  var g = document.getElementById('gear');
  if (g && !g.onclick) g.onclick = openSettings;
}

/* ---------- tetapan ---------- */
function openSettings() {
  var box = document.getElementById('sheetbox');
  var names = { s: 'Kecil', m: 'Sedang', l: 'Besar' };
  var seg = '';
  ['s', 'm', 'l'].forEach(function (k) {
    seg += '<button data-k="' + k + '" class="' + (pref('size') === k ? 'on' : '') + '">' + names[k] + '</button>';
  });
  box.innerHTML = '<h3>Tetapan</h3>' +
    '<div class="srow"><div>Saiz papan</div><div class="seg" id="segSize">' + seg + '</div></div>' +
    '<div class="srow"><div>Koordinat papan</div><button class="switch ' + (pref('coords') ? 'on' : '') + '" id="swCoords"></button></div>' +
    '<div class="srow"><div>Bunyi</div><button class="switch ' + (pref('sound') ? 'on' : '') + '" id="swSound"></button></div>' +
    '<div class="srow"><div>Rutin 3 soalan sebelum langkah</div><button class="switch ' + (pref('gate') ? 'on' : '') + '" id="swGate"></button></div>' +
    '<button class="btn" style="margin-top:14px" id="closeSheet">Tutup</button>' +
    '<button class="btn ghost" style="margin-top:8px" id="exportAll">⬇ Eksport kemajuan (JSON)</button>' +
    '<button class="btn ghost" style="margin-top:8px" id="importAll">⬆ Import kemajuan</button>' +
    '<input type="file" id="importFile" accept=".json,application/json" style="display:none">' +
    '<button class="btn ghost" style="margin-top:8px" id="showGuide">Lihat panduan lagi</button>' +
    '<button class="btn ghost" style="margin-top:8px" id="resetAll">Set semula kemajuan</button>' +
    '<p class="tiny" style="text-align:center;margin-top:10px">Ayub Chess Lab · versi 2 · data dalam peranti ini sahaja</p>';
  document.getElementById('sheet').classList.add('open');
  Array.prototype.forEach.call(box.querySelectorAll('#segSize button'), function (b) {
    b.onclick = function () {
      Array.prototype.forEach.call(box.querySelectorAll('#segSize button'), function (x) { x.classList.remove('on'); });
      b.classList.add('on'); setPref('size', b.getAttribute('data-k'));
    };
  });
  document.getElementById('swCoords').onclick = function () {
    setPref('coords', !pref('coords')); this.classList.toggle('on', pref('coords'));
  };
  document.getElementById('swSound').onclick = function () {
    setPref('sound', !pref('sound')); this.classList.toggle('on', pref('sound')); if (pref('sound')) beep('ok');
  };
  document.getElementById('swGate').onclick = function () {
    setPref('gate', !pref('gate')); this.classList.toggle('on', pref('gate'));
  };
  document.getElementById('exportAll').onclick = exportBackup;
  document.getElementById('importAll').onclick = function () { document.getElementById('importFile').click(); };
  document.getElementById('importFile').onchange = function (e) {
    if (e.target.files && e.target.files[0]) importBackup(e.target.files[0]);
    e.target.value = '';
  };
  document.getElementById('closeSheet').onclick = closeSheet;
  document.getElementById('showGuide').onclick = function () { closeSheet(); onboarding(); };
  document.getElementById('resetAll').onclick = function () {
    closeSheet();
    if (confirm('Padam semua kemajuan latihan?')) {
      if (confirm('Pasti? Kemajuan tidak boleh dikembalikan.')) {
        S.srs = {}; S.stats = { c: 0, w: 0, days: {} }; save(); setTab('home');
      }
    }
  };
}
function closeSheet() { document.getElementById('sheet').classList.remove('open'); }
document.getElementById('sheet').addEventListener('click', function (e) {
  if (e.target && e.target.id === 'sheet') closeSheet();
});

function onboarding() {
  var el = document.getElementById('onb');
  el.innerHTML =
    '<div class="kicker" style="color:#c9a227">AYUB CHESS LAB</div>' +
    '<h1>Hai Ayub! ♞</h1>' +
    '<p>Tiga cara untuk jadi lebih kuat:</p>' +
    '<div class="card"><b>📖 Pembukaan</b><br><span>Hafal 6 repertoir — main langkah yang betul sampai habis.</span></div>' +
    '<div class="card"><b>🧩 Teka-teki</b><br><span>Kedudukan daripada permainan Ayub sendiri. Cari langkah terbaik.</span></div>' +
    '<div class="card"><b>♔ Endgame</b><br><span>Cara menang dan cara seri — dari kedudukan sebenar.</span></div>' +
    '<p>10–15 minit sehari cukup. Setiap item disusun semula supaya tidak lupa.</p>' +
    '<button class="btn gold big-cta" id="onbGo">Mula latihan</button>';
  el.classList.add('open');
  document.getElementById('onbGo').onclick = function () {
    el.classList.remove('open'); S.onboarded = true; save();
  };
}

/* ---------- bar sesi ---------- */
function sessionBar() {
  var el = document.getElementById('sbar');
  if (!el) return;
  var cur = session || queue;
  if (!cur) {
    el.classList.remove('on'); el.innerHTML = '';
    if (sbTimer) { clearInterval(sbTimer); sbTimer = null; }
    return;
  }
  var n = cur.items.length, i = cur.i, segs = '';
  for (var k = 0; k < n; k++) segs += '<div class="seg-i ' + (k < i ? 'done' : (k === i ? 'on' : '')) + '"></div>';
  var nama = cur.spiral ? ('🌀 Spiral ' + cur.r + ' · <span id="sbclock">' + fmtT(Date.now() - cur.t0) + '</span>')
    : (cur.cat ? ('Latihan ' + CATNAME[cur.cat]) : 'Sesi hari ini');
  el.innerHTML = '<div class="sbarlabel"><span>' + nama + '</span><span>' + Math.min(i + 1, n) + ' / ' + n +
    '</span></div><div class="segments">' + segs + '</div>';
  el.classList.add('on');
  if (cur.spiral && !sbTimer) sbTimer = setInterval(tickSb, 500);
  if (!cur.spiral && sbTimer) { clearInterval(sbTimer); sbTimer = null; }
}
var sbTimer = null;
function tickSb() {
  var cur = session || queue, el = document.getElementById('sbclock');
  if (el && cur && cur.spiral) el.textContent = fmtT(Date.now() - cur.t0);
}

/* ---------- router ---------- */

/* ---------- FOKUS (kelemahan & teknik) ---------- */
var FOCUS = [
  { n: 1, t: 'Teknik menang bila memimpin', st: 'bad', stt: 'Lubang',
    d: 'Bila seimbang Ayub cemerlang (5.2% blunder). Bila sudah +1 hingga +3, blunder naik ke 14.3%.',
    k: ['Guna rutin 3 soalan sebelum setiap langkah', 'Bila memimpin: tukar bidak, kurangkan risiko', 'Jangan memaksa — satu kelemahan cukup untuk menang'],
    go: 'cat:jaga', gl: 'Latihan: Jaga kemenangan' },
  { n: 2, t: 'Kira balasan lawan', st: 'bad', stt: 'Lubang',
    d: 'Dalam kedudukan tajam: 15.6% blunder (5.1% bila tenang), ACPL 110.',
    k: ['Senaraikan 2–3 langkah calon', 'Untuk setiap calon: lawan jawab apa?', 'Kira urutan paksa: sekak, tangkapan, ancaman'],
    go: 'cat:taktik', gl: 'Latihan: Taktik' },
  { n: 3, t: 'Pencegahan (profilaksis)', st: 'bad', stt: 'Lubang',
    d: '38% blunder dihukum serta-merta dengan tangkapan; 9.7% langkah meninggalkan bidak tergantung.',
    k: ['Tanya: apa ancaman lawan sekarang?', 'Lindungi bidak tergantung sebelum menyerang', 'Langkah kecil selamat: h6, a6, Re8, Kh8'],
    go: 'cat:pertahanan', gl: 'Latihan: Pertahanan' },
  { n: 4, t: 'Sekak berdisiplin', st: 'mid', stt: 'Separuh',
    d: 'Langkah sekak paling lemah: ACPL 90–103.',
    k: ['Sekak mesti ada tujuan: mat, tangkap, atau menang tempo', 'Kira balasan lawan untuk setiap sekak', 'Jangan sekak hanya kerana nampak cantik'],
    go: 'cat:mat', gl: 'Latihan: Mat dalam 1' },
  { n: 5, t: 'Endgame menara', st: 'mid', stt: 'Separuh',
    d: 'ACPL 34.4, blunder 7.4%. Lucena dan Philidor masih belum automatik.',
    k: ['Menara aktif — letak di fail terbuka', 'Potong raja lawan', 'Lucena: bina jambatan; Philidor: bertahan'],
    go: 'cat:endgame', gl: 'Latihan: Endgame' },
  { n: 6, t: 'Endgame ratu', st: 'bad', stt: 'Lubang',
    d: 'ACPL 81.5 — paling lemah; endgame ratu keseluruhan ACPL 138.',
    k: ['Jaga raja — jangan bagi sekak berterusan', 'Letak ratu jauh, bukan dekat', 'Bila memimpin: tukar ratu'],
    go: 'cat:endgame', gl: 'Latihan: Endgame' },
  { n: 7, t: 'Endgame bidak + minor', st: 'bad', stt: 'Lubang',
    d: 'ACPL 38.6, blunder 11.9%.',
    k: ['Raja mesti aktif dahulu', 'Faham gajah warna salah (seri)', 'Oposisi dan kunci bidak'],
    go: 'cat:endgame', gl: 'Latihan: Endgame' },
  { n: 8, t: 'Jangan tergesa dalam endgame', st: 'bad', stt: 'Lubang',
    d: 'Median 2 saat per langkah; 52% langkah endgame dijawab dalam 2 saat.',
    k: ['Minimum 3 saat setiap langkah endgame', 'Bila menang: perlahan, jangan tergesa', 'Guna jam: main 15+10 atau lebih lama'],
    go: '', gl: 'Di luar app: main 15+10' },
  { n: 9, t: 'Pembukaan: sempit & dalam', st: 'bad', stt: 'Lubang',
    d: '50+ variasi ECO dimainkan. ACPL selepas langkah 12 naik 15.7 → 44.8 (13–18) → 54.1 (19–24).',
    k: ['2 pembukaan putih + 2 hitam sahaja', 'Faham idea, bukan hafal 20 langkah', 'Ulang 22 baris dalam app ini setiap hari'],
    go: 'open', gl: 'Latihan: Pembukaan' },
  { n: 13, t: 'Blunder Lab — kesilapan saya sendiri', st: 'bad', stt: 'Baru',
    d: '24 kedudukan di mana Ayub sendiri tersalah, dengan "awak main X, terbaik Y" dan nilai eval.',
    k: ['Selalu tanya "apa yang saya main dulu?"', 'Kenal corak: 51% ialah buah terdedah', 'Ulang sehingga box ≥ 1'],
    go: 'blunder', gl: 'Buka Blunder Lab' },
  { n: 14, t: 'Peta Corak Kesilapan', st: 'mid', stt: 'Baru',
    d: 'Carta penuh daripada 872 blunder: 172 buah diserang, 128 dihukum tangkapan segera.',
    k: ['Tengok bar terpanjang dahulu', 'Uji diri dengan kuiz kecil', 'Bawa satu corak ke sesi latihan seterusnya'],
    go: 'peta', gl: 'Buka Peta Corak' },
  { n: 15, t: 'Jurang ke 1800', st: 'good', stt: 'Baru',
    d: 'Apa yang sudah setara 1800 dan apa yang belum: endgame 78.8, blunder +1..+3 14.3%.',
    k: ['Ukur setiap 2 minggu', 'Fokus 70% ke endgame, conversion, profilaksis', 'Tutup 4 jurang = +100 mata'],
    go: 'jurang', gl: 'Buka Jurang ke 1800' },
  { n: 11, t: 'Improving Spiral (Woodpecker)', st: 'good', stt: 'Mod',
    d: '30 teka-teki teras diulang 5 pusingan — set yang sama, makin cepat. Corak jadi automatik.',
    k: ['1 pusingan sehari, bukan semua sekali', 'Sasaran: ~15% lebih cepat setiap pusingan', 'Kenal corak dulu — jangan hafal jawapan'],
    go: 'spiral', gl: 'Mula Improving Spiral' },
  { n: 12, t: 'Decomposition (struktur bidak)', st: 'good', stt: 'Mod',
    d: 'Kaedah Gobet: buang semua buah daripada pembukaan Ayub — tinggal raja & bidak. Latih pelan struktur.',
    k: ['Sebut pelan 2 ayat sebelum tunjuk jawapan', '8 struktur daripada 4 repertoir Ayub', 'Kaitkan dengan idea pembukaan asal'],
    go: 'dec', gl: 'Buka Decomposition' },
  { n: 10, t: 'Keselamatan raja & perisai pion', st: 'mid', stt: 'Separuh',
    d: 'Perisai pion ≤1: ACPL 55.7; ≥2: 37.7. 12.6% langkah Ayub ialah langkah raja.',
    k: ['Roke cepat', 'Jangan gerak raja awal tanpa sebab', 'Jaga perisai pion di depan raja'],
    go: 'open', gl: 'Latihan: Pembukaan' }
];

function fokusGo(a) {
  if (!a) return;
  if (a.indexOf('cat:') === 0) { startCategory(a.slice(4)); return; }
  if (a === 'open') setTab('open');
  if (a === 'spiral') { renderSpiral(); window.scrollTo(0, 0); }
  if (a === 'dec') { renderDec(); window.scrollTo(0, 0); }
  if (a === 'blunder') { renderBlunder(); window.scrollTo(0, 0); }
  if (a === 'peta') { renderPeta(); window.scrollTo(0, 0); }
  if (a === 'jurang') { renderJurang(); window.scrollTo(0, 0); }
  if (a === 'minggu') { renderMinggu(); window.scrollTo(0, 0); }
}

function renderFokus() {
  var html = '<h1>Fokus Ayub 🎯</h1>';
  html += '<p class="muted">Daripada 487 permainan dan analisis enjin — inilah yang paling banyak menaikkan rating.</p>';
  html += '<div class="card navy"><b>Rutin wajib: 3 soalan sebelum setiap langkah</b>' +
    '<ol style="margin:8px 0 0 18px;padding:0;line-height:1.5">' +
    '<li>Lawan baru buat apa?</li>' +
    '<li>Ada sekak, tangkapan atau ancaman untuk saya?</li>' +
    '<li>Selepas saya langkah, apa ancaman paling bahaya?</li></ol>' +
    '<div class="muted" style="margin-top:8px">Sebut dengan kuat semasa latihan. Bila sudah mahir, cukup fikir.</div></div>';

  FOCUS.forEach(function (f) {
    html += '<div class="card"><div class="fx"><div class="num">' + f.n + '</div><div class="body">' +
      '<div style="display:flex;gap:8px;align-items:flex-start"><h3 style="flex:1">' + esc(f.t) + '</h3>' +
      '<span class="badge ' + f.st + '">' + f.stt + '</span></div>' +
      '<div class="muted" style="font-size:13px">' + esc(f.d) + '</div>' +
      '<ul>' + f.k.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
      (f.go ? '<button class="fxgo" onclick="fokusGo(\'' + f.go + '\')">' + esc(f.gl) + ' →</button>'
            : '<div class="muted" style="margin-top:8px;font-size:12.5px">' + esc(f.gl) + '</div>') +
      '</div></div></div>';
  });

  html += '<h2>Kekuatan yang perlu dikekalkan</h2><div class="card"><ul style="margin:0 0 0 16px;padding:0;line-height:1.45">' +
    '<li><b>Taktik elit</b> — puzzle rating 2813, 17,436 teka-teki lichess</li>' +
    '<li><b>Pembukaan kemas</b> — ACPL 25, hanya 3% blunder</li>' +
    '<li><b>Semangat juang</b> — 38% selamat daripada −2</li>' +
    '<li><b>Menghukum yang lemah</b> — 68% lwn 1400–1600</li>' +
    '<li><b>Umur 8, FIDE 1706</b> — antara terbaik U8/U9 Malaysia</li></ul></div>';

  html += '<h2>Sasaran</h2><div class="card"><div class="kv">' +
    '<div>FIDE standard</div><div class="n">1706 → 1800 → 1900+</div>' +
    '<div>Blunder bila +1..+3</div><div class="n">14.3% → <10% → <7%</div>' +
    '<div>ACPL endgame</div><div class="n">84 → 60 → 50</div>' +
    '<div>ACPL keseluruhan</div><div class="n">48 → <40 → <35</div>' +
    '</div><div class="muted" style="margin-top:8px;font-size:12.5px">Sasaran 6 bulan → 12 bulan. Kunci: konsisten, bukan tergesa.</div></div>';

  view.innerHTML = html;
}


/* ---------- IMPROVING SPIRAL (Woodpecker) ---------- */
var SPIRAL_Q = [['jaga', 8], ['pertahanan', 7], ['taktik', 6], ['seimbang', 4], ['endgame', 3], ['mat', 2]];
function spiralCore() {
  var ids = [];
  SPIRAL_Q.forEach(function (q) {
    DATA.puzzles.filter(function (p) { return p.cat === q[0] && p.type === 'move'; })
      .slice(0, q[1]).forEach(function (p) { ids.push(p.id); });
  });
  return ids;
}
function spiralState() {
  if (!S.spiral) S.spiral = { r: 0, times: [], acc: [] };
  if (!S.spiral.times) S.spiral.times = [];
  if (!S.spiral.acc) S.spiral.acc = [];
  return S.spiral;
}
function fmtT(ms) {
  var s2 = Math.max(0, Math.round(ms / 1000));
  return Math.floor(s2 / 60) + ':' + ('0' + (s2 % 60)).slice(-2);
}
function spiralNextTarget() {
  var sp = spiralState();
  if (!sp.times.length) return 0;
  return Math.round(sp.times[sp.times.length - 1] * 0.85);
}
function renderSpiral() {
  var sp = spiralState(), n = spiralCore().length;
  var html = '<button class="back" onclick="setTab(\'fokus\')">‹ Fokus</button>';
  html += '<h1>🌀 Improving Spiral</h1>';
  html += '<p class="muted">' + n + ' teka-teki teras (kelemahan Ayub) diulang <b>5 pusingan</b>. Set yang sama, makin cepat — corak jadi automatik.</p>';
  html += '<div class="card"><h3 style="margin:0 0 8px">Pusingan</h3>';
  for (var r = 0; r < 5; r++) {
    var done = r < sp.r, cur = r === sp.r;
    html += '<div class="list-item">' +
      '<div class="txt"><b>Pusingan ' + (r + 1) + '</b><span>' +
      (done ? (fmtT(sp.times[r]) + ' · ' + sp.acc[r] + '/' + n + ' betul')
            : (cur ? ('Sasaran: ' + (r ? '≤ ' + fmtT(spiralNextTarget()) : 'masa anda sendiri')) : 'Belum')) +
      '</span></div>' +
      (done ? '<span class="badge ok">✔</span>'
            : (cur ? '<button class="btn small gold" onclick="startSpiralRound()">Mula</button>' : '')) +
      '</div>';
  }
  html += '</div>';
  if (sp.r >= 5) {
    html += '<div class="card navy"><b>Selesai 5 pusingan! 🎉</b><div class="muted">Pusingan 1: ' + fmtT(sp.times[0]) +
      ' → Pusingan 5: ' + fmtT(sp.times[4]) + '</div>' +
      '<button class="btn gold" style="margin-top:10px" onclick="spiralReset()">Ulang Spiral (set sama)</button></div>';
  } else {
    html += '<button class="btn gold cta big-cta" onclick="startSpiralRound()">▶ Mula Pusingan ' + (sp.r + 1) + '</button>' +
      '<button class="btn ghost small" style="margin-top:10px" onclick="spiralReset()">Set semula spiral</button>';
  }
  html += '<p class="footer-text">Sumber: Axel Smith &amp; Hans Tikkanen — “The Woodpecker Method”. 1 pusingan sehari, bukan semua sekali gus.</p>';
  view.innerHTML = html;
}
function spiralReset() {
  if (!confirm('Set semula Improving Spiral (5 pusingan)?')) return;
  S.spiral = { r: 0, times: [], acc: [] }; save(); renderSpiral();
}
function startSpiralRound() {
  var sp = spiralState();
  if (sp.r >= 5) return;
  var core = spiralCore().map(findPuzzle).filter(function (p) { return p && p.type === 'move'; });
  if (!core.length) { alert('Tiada teka-teki teras.'); return; }
  armBack('fokus');
  queue = { items: core.map(function (p) { return { t: 'puz', p: p }; }), i: 0, c: 0, w: 0,
            cat: 'spiral', spiral: true, r: sp.r + 1, t0: Date.now() };
  runQueue();
}
function finishSpiralRound(q) {
  var sp = spiralState();
  var ms = Date.now() - q.t0, n = q.items.length;
  sp.times.push(ms); sp.acc.push(q.c); sp.r = Math.min(5, sp.r + 1);
  if (!sp.hist) sp.hist = [];
  sp.hist.push({ d: todayKey(), ms: ms, c: q.c, r: q.r });
  save();
  var prev = sp.times.length > 1 ? sp.times[sp.times.length - 2] : 0;
  var diff = prev ? Math.round(100 * (prev - ms) / prev) : 0;
  var html = '<div class="card navy" style="text-align:center;padding:22px 16px">' +
    '<div style="font-size:38px">🌀</div><h1 style="color:#fff">Pusingan ' + q.r + ' siap</h1>' +
    '<div style="font-size:30px;font-weight:800;color:#fff">' + fmtT(ms) + '</div>' +
    '<p class="muted">' + q.c + ' / ' + n + ' betul' +
    (prev ? (' · ' + (diff >= 0 ? (diff + '% lebih cepat') : (Math.abs(diff) + '% lebih lambat'))) : '') + '</p></div>';
  if (q.r < 5) {
    html += '<div class="card"><b>Sasaran Pusingan ' + (q.r + 1) + ':</b> ≤ ' + fmtT(Math.round(ms * 0.85)) +
      '<div class="muted" style="margin-top:6px">Set yang sama. Jangan hafal jawapan — kenali <i>corak</i> dahulu.</div></div>' +
      '<button class="btn gold cta" onclick="startSpiralRound()">▶ Pusingan ' + (q.r + 1) + '</button>';
  } else {
    html += '<div class="card"><b>5 pusingan selesai! 🎉</b><div class="muted">Pusingan 1 ' + fmtT(sp.times[0]) +
      ' → Pusingan 5 ' + fmtT(ms) + '. Ulang semula hujung bulan ini.</div></div>';
  }
  html += '<button class="btn" style="margin-top:10px" onclick="renderSpiral()">Balik ke Spiral</button>';
  view.innerHTML = html;
  beep('done');
}

/* ---------- DECOMPOSITION (struktur bidak daripada repertoir) ---------- */
function decList() { return DATA.puzzles.filter(function (p) { return p.dec; }); }
function renderDec() {
  var arr = decList();
  var done = arr.filter(function (p) { return srs('pz:' + p.id).box >= 1; }).length;
  var html = '<button class="back" onclick="setTab(\'fokus\')">‹ Fokus</button>';
  html += '<h1>🧱 Decomposition</h1>';
  html += '<p class="muted">Kaedah Gobet: ambil kedudukan pembukaan Ayub, buang <b>semua buah</b> — tinggal raja &amp; bidak. Latih pelan struktur.</p>';
  html += '<p class="muted">' + done + '/' + arr.length + ' struktur dikuasai.</p>';
  arr.forEach(function (p) {
    var e = srs('pz:' + p.id);
    html += '<div class="card"><div class="row"><div style="flex:1"><b style="font-size:14px">' + esc(p.nama || '') + '</b>' +
      '<div class="muted" style="font-size:12.5px">' + (e.box >= 1 ? 'dikuasai' : 'belum') + ' · ' + esc(p.kinds || '') + '</div></div>' +
      '<button class="btn small ' + (e.box >= 1 ? 'ghost' : 'gold') + '" onclick="openDec(\'' + p.id + '\')">Buka</button></div></div>';
  });
  html += '<button class="btn gold cta big-cta" onclick="startDec()">▶ Lalui semua ' + arr.length + '</button>';
  view.innerHTML = html;
}
function openDec(id) {
  var p = decList().filter(function (x) { return x.id === id; })[0];
  if (p) playPuzzle(p, null, 'Decomposition');
}
function startDec() {
  var arr = decList();
  if (!arr.length) return;
  armBack('fokus');
  queue = { items: arr.map(function (p) { return { t: 'puz', p: p }; }), i: 0, c: 0, w: 0, cat: 'dec' };
  runQueue();
}

var TABS = { home: renderHome, open: renderOpenings, puz: renderPuzzles, fokus: renderFokus, prog: renderProgress };
function setTab(t) {
  Array.prototype.forEach.call(document.querySelectorAll('#nav button'), function (b) {
    b.classList.toggle('on', b.getAttribute('data-tab') === t);
  });
  TABS[t]();
  window.scrollTo(0, 0);
}
Array.prototype.forEach.call(document.querySelectorAll('#nav button'), function (b) {
  b.onclick = function () { session = null; queue = null; sessionBar(); setTab(b.getAttribute('data-tab')); };
});

/* ---------- HARI INI ---------- */
var session = null;
var queue = null;

function dueCounts() {
  var lines = 0, pz = 0, eg = 0;
  DATA.openings.forEach(function (o) { o.lines.forEach(function (l) { if (isDue('ol:' + l.id)) lines++; }); });
  DATA.puzzles.forEach(function (p) {
    if (isDue('pz:' + p.id)) { if (p.cat === 'endgame') eg++; else pz++; }
  });
  return { lines: lines, pz: pz, eg: eg };
}

function dots7() {
  var nama = ['A', 'I', 'S', 'R', 'K', 'J', 'S'];
  var out = '';
  for (var i = -6; i <= 0; i++) {
    var d = new Date(Date.now() + i * DAYMS);
    var k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    var done = S.stats.days[k] && S.stats.days[k].done;
    out += '<div class="dot ' + (done ? 'on' : '') + (i === 0 ? ' today' : '') + '">' + nama[d.getDay()] + '</div>';
  }
  return out;
}

function renderHome() {
  var d = dueCounts();
  var done = S.stats.days[todayKey()] && S.stats.days[todayKey()].done;
  var total = d.lines + d.pz + d.eg;
  var acc = (S.stats.c + S.stats.w) ? Math.round(100 * S.stats.c / (S.stats.c + S.stats.w)) : 0;

  var html = '';
  html += '<h1>Assalamualaikum, Ayub 👋</h1>';
  html += '<p class="muted">Latihan 10–15 minit sehari — pembukaan, taktik, endgame.</p>';

  if (session) {
    html += '<div class="card navy"><div class="row"><div><b>Sesi sedang berjalan</b><div class="muted">' +
      (session.i) + ' / ' + session.items.length + ' selesai</div></div><div class="spacer"></div>' +
      '<button class="btn gold small" onclick="resumeSession()">Teruskan</button></div></div>';
  } else if (done) {
    html += '<div class="card navy"><div class="row"><div><b>Sesi hari ini sudah siap ✔</b>' +
      '<div class="muted">Siri ' + streak() + ' hari · ketepatan ' + acc + '%</div></div></div></div>';
  }

  html += '<div class="card">';
  html += '<h2 style="margin-top:0">Sesi hari ini</h2>';
  html += '<div class="kv">';
  html += '<div>📖 Pembukaan (baris)</div><div class="n">' + Math.min(d.lines, 2) + '</div>';
  html += '<div>🧩 Teka-teki</div><div class="n">' + Math.min(d.pz, 4) + '</div>';
  html += '<div>♔ Endgame</div><div class="n">' + Math.min(d.eg, 1) + '</div>';
  html += '</div>';
  html += '<button class="btn gold cta big-cta" style="margin-top:10px" onclick="startSession()">' +
    (total ? '▶ Mula sesi harian' : '↻ Ulang latihan') + '</button>';
  html += '<p class="muted" style="margin-top:8px;margin-bottom:0">Kandungan dalam giliran: <b>' + total + '</b> · sesi hari ini ambil <b>7</b> sahaja.</p>';
  html += '</div>';

  html += '<h2>Fokus</h2><div class="card"><div class="row"><div><b>🎯 15 kelemahan, teknik & mod</b>' +
    '<div class="muted" style="font-size:13px">Sasaran: FIDE 1706 → 1800</div></div><div class="spacer"></div>' +
    '<button class="btn ghost small" onclick="setTab(\'fokus\')">Lihat</button></div></div>';
  var sp = spiralState();
  html += '<div class="card"><div class="row"><div><b>🌀 Improving Spiral</b>' +
    '<div class="muted" style="font-size:13px">' + (sp.r >= 5 ? '5 pusingan siap ✔' : 'Pusingan ' + (sp.r + 1) + '/5') + '</div></div><div class="spacer"></div>' +
    '<button class="btn ghost small" onclick="renderSpiral()">Buka</button></div></div>';

  html += '<h2>7 hari terakhir</h2><div class="card"><div class="dots">' + dots7() + '</div></div>';

  html += '<h2>Kemajuan ringkas</h2>';
  html += '<div class="card"><div class="kv">';
  html += '<div>🔥 Siri hari</div><div class="n">' + streak() + '</div>';
  html += '<div>✅ Betul</div><div class="n">' + S.stats.c + '</div>';
  html += '<div>❌ Salah</div><div class="n">' + S.stats.w + '</div>';
  html += '<div>🎯 Ketepatan</div><div class="n">' + acc + '%</div>';
  html += '</div></div>';

  html += '<p class="footer-text">Ayub Chess Lab · v2 · data kekal dalam peranti ini sahaja</p>';
  view.innerHTML = html;
  header();
}

function pickLineForSession() {
  var arr = [];
  DATA.openings.forEach(function (o) {
    o.lines.forEach(function (l) { arr.push({ o: o, l: l, k: 'ol:' + l.id, e: srs('ol:' + l.id) }); });
  });
  arr.sort(function (a, b) {
    return (isDue(a.k) ? 0 : 1) - (isDue(b.k) ? 0 : 1) || a.e.box - b.e.box;
  });
  return arr.slice(0, 2);
}
function pickPuzzleForSession(fn, n) {
  var arr = DATA.puzzles.filter(fn).map(function (p) { return { p: p, k: 'pz:' + p.id, e: srs('pz:' + p.id) }; });
  arr.sort(function (a, b) {
    return (isDue(a.k) ? 0 : 1) - (isDue(b.k) ? 0 : 1) || a.e.box - b.e.box;
  });
  return arr.slice(0, n);
}

function startSession() {
  var items = [];
  pickLineForSession().forEach(function (x) { items.push({ t: 'line', o: x.o, l: x.l }); });
  pickPuzzleForSession(function (p) { return p.cat !== 'endgame'; }, 4).forEach(function (x) { items.push({ t: 'puz', p: x.p }); });
  pickPuzzleForSession(function (p) { return p.cat === 'endgame'; }, 1).forEach(function (x) { items.push({ t: 'puz', p: x.p }); });
  session = { items: items, i: 0, c: 0, w: 0 };
  runSessionItem();
}
function resumeSession() { runSessionItem(); }

function runSessionItem() {
  if (!session) { setTab('home'); return; }
  if (session.i >= session.items.length) return finishSession();
  sessionBar();
  var it = session.items[session.i];
  var label = 'Sesi ' + (session.i + 1) + '/' + session.items.length;
  if (it.t === 'line') drillLine(it.o, it.l, function (ok) { session.i++; if (ok) session.c++; else session.w++; resumeSession(); }, label);
  else playPuzzle(it.p, function (ok) { session.i++; if (ok) session.c++; else session.w++; resumeSession(); }, label);
}

function finishSession() {
  markDoneToday();
  beep('done');
  var c = session.c, w = session.w, n = session.items.length;
  session = null; sessionBar();
  renderJournal(c, w, n);
}

/* ---------- PEMBUKAAN ---------- */
function openProgress(o) {
  var done = 0;
  o.lines.forEach(function (l) { if (srs('ol:' + l.id).box >= 1) done++; });
  return done + '/' + o.lines.length;
}

function renderOpenings() {
  var html = '<h1>Pembukaan</h1><p class="muted">6 repertoir Ayub — latih sehingga hafal baris dan faham idea.</p>';
  DATA.openings.forEach(function (o) {
    var done = 0;
    o.lines.forEach(function (l) { if (srs('ol:' + l.id).box >= 1) done++; });
    var pct = Math.round(100 * done / o.lines.length);
    html += '<div class="card">';
    html += '<div class="row"><b style="font-size:15px">' + esc(o.nama) + '</b><div class="spacer"></div><span class="badge ' + (done === o.lines.length ? 'ok' : '') + '">' + done + '/' + o.lines.length + '</span></div>';
    html += '<div class="muted" style="margin:4px 0 8px">' + esc(o.tag) + '</div>';
    html += '<div class="progbar"><span style="width:' + pct + '%"></span></div>';
    html += '<p class="muted" style="margin:8px 0 10px">' + esc(o.idea) + '</p>';
    o.lines.forEach(function (l) {
      var e = srs('ol:' + l.id);
      var st = e.box >= 1 ? 'ok' : (isDue('ol:' + l.id) ? 'gold' : '');
      html += '<div class="list-item"><div class="txt"><b>' + esc(l.nama) + '</b><span>' + l.moves.length + ' langkah · kotak ' + e.box + '/6' + (e.ok ? ' · hafal ' + e.ok + '×' : '') + '</span></div>' +
        '<button class="btn small ' + (e.box >= 1 ? 'ghost' : '') + '" onclick="openLine(\'' + o.id + '\',\'' + l.id + '\')">Latih</button></div>';
    });
    html += '</div>';
  });
  view.innerHTML = html;
}
function findLine(oid, lid) {
  var o = DATA.openings.filter(function (x) { return x.id === oid; })[0];
  var l = o.lines.filter(function (x) { return x.id === lid; })[0];
  return { o: o, l: l };
}
function openLine(oid, lid) {
  var f = findLine(oid, lid);
  drillLine(f.o, f.l, null, 'Latih sendirian');
}

function drillLine(op, line, onFinish, label) {
  window.scrollTo(0, 0);
  if (!session) armBack('open');
  var key = 'ol:' + line.id;
  var moves = line.moves;
  var idx = 0, wrong = 0, sel = null, targets = [], last = null, busy = false, finished = false;
  var game = new Chess();
  var flip = op.warna === 'b';
  var who = op.warna === 'w' ? 'Putih' : 'Hitam';

  view.innerHTML =
    '<button class="back" id="bk">‹ Kembali</button>' +
    '<div class="row"><h1 style="margin:0">' + esc(op.nama) + '</h1></div>' +
    '<div class="row wrap" style="margin:6px 0 4px">' +
    '<span class="badge gold">' + esc(line.nama) + '</span>' +
    '<span class="badge">Ayub: ' + (op.warna === 'w' ? 'PUTIH' : 'HITAM') + '</span>' +
    '<span class="badge" id="lbl">' + esc(label || '') + '</span>' +
    '<div class="spacer"></div><button class="btn ghost small" id="ideaBtn" aria-label="Tunjuk idea" style="padding:6px 10px">💡</button></div>' +
    '<div id="msg" class="msg info">Main <b>' + who + '</b> — langkah yang betul.</div>' +
    '<div class="boardwrap"><div id="bd"></div></div>' +
    '<div class="row" style="margin-top:2px"><div id="moves" class="muted" style="flex:1;min-height:18px"></div>' +
    '<button class="btn ghost small" id="restartBtn" aria-label="Mula semula" style="padding:6px 10px">↻</button></div>' +
    '<div id="after" style="margin-top:10px"></div>';

  if (session) sessionBar();
  document.getElementById('bk').onclick = function () {
    var inS = !!session;
    if (inS && !confirm('Keluar dari sesi? Kemajuan sesi hari ini akan hilang.')) return;
    if (inS) { session = null; sessionBar(); }
    setTab(inS ? 'home' : 'open');
  };
  document.getElementById('restartBtn').onclick = function () { drillLine(op, line, onFinish, label); };
  document.getElementById('ideaBtn').onclick = function () { msg('info', 'Idea: ' + line.nota); };

  var bd = document.getElementById('bd');
  bindBoard(bd, click);
  draw();
  auto();

  function draw() {
    renderBoard(bd, { fen: game.fen(), flip: flip, sel: sel, targets: targets, last: last });
    var mv = moves.slice(0, idx).map(function (m) { return m.san; });
    var t = '';
    for (var i = 0; i < mv.length; i += 2) {
      t += (i / 2 + 1) + '. ' + mv[i] + ' ' + (mv[i + 1] || '') + ' ';
    }
    document.getElementById('moves').textContent = t;
  }
  function msg(kind, txt) {
    var el = document.getElementById('msg');
    if (el) { el.className = 'msg ' + kind; el.innerHTML = txt; }
  }
  function legal(sq) {
    return game.moves({ square: sq, verbose: true }).map(function (m) { return m.to; });
  }
  function click(sq) {
    if (busy || finished) return;
    var pc = game.get(sq);
    if (sel) {
      if (targets.indexOf(sq) >= 0) { tryMove(sel, sq); return; }
      if (pc && pc.color === game.turn()) { sel = sq; targets = legal(sq); draw(); return; }
      sel = null; targets = []; draw(); return;
    }
    if (pc && pc.color === game.turn()) { sel = sq; targets = legal(sq); draw(); } else if (pc) {
      msg('bad', 'Sekarang <b>' + who + '</b> yang gerak.');
    }
  }
  function tryMove(from, to) {
    var mv;
    try { mv = game.move({ from: from, to: to, promotion: 'q' }); } catch (e) { return; }
    var exp = moves[idx];
    if (mvUci(mv) === exp.uci) {
      idx++; last = [from, to]; sel = null; targets = []; wrong = 0;
      beep('ok');
      msg('ok', '✔ ' + exp.san);
      draw();
      auto();
    } else {
      game.undo(); wrong++; stat(0, 1); beep('bad'); shake(bd);
      sel = null; targets = [];
      msg('bad', 'Bukan — cuba lagi. ' + (wrong >= 2 ? hint(exp.san) : ''));
      draw();
    }
  }
  function auto() {
    if (idx >= moves.length) { finish(); return; }
    var m = moves[idx];
    if (m.side !== op.warna) {
      busy = true;
      setTimeout(function () {
        game.move(m.san); idx++; last = [m.uci.slice(0, 2), m.uci.slice(2, 4)];
        draw(); busy = false;
        if (idx >= moves.length) { finish(); return; }
        msg('info', 'Main <b>' + who + '</b>.');
        auto();
      }, 450);
    } else if (idx === 0) {
      msg('info', 'Main <b>' + who + '</b> — langkah pertama.');
    } else {
      msg('info', 'Giliran <b>' + who + '</b> — main langkah seterusnya.');
    }
  }
  function finish() {
    finished = true;
    good(key);
    stat(1, 0); statCat('open', 1, 0);
    beep('ok');
    msg('ok', '<b>Siap!</b> Garis ini dihafal ✔<br><span class="muted">' + esc(line.nota) + '</span><br><span class="muted">Ulang kaji: ' + dueText(key) + '.</span>');
    document.getElementById('after').innerHTML = onFinish
      ? '<button class="btn gold" id="nxt">Seterusnya ›</button>'
      : '<button class="btn gold" onclick="drillLineBy(\'' + op.id + '\',\'' + line.id + '\')">Latih semula</button>' +
        ' <button class="btn ghost" style="margin-top:8px" onclick="setTab(\'open\')">Balik ke senarai</button>';
    if (onFinish) { document.getElementById('nxt').onclick = function () { onFinish(true); }; }
    setTimeout(function () { try { document.getElementById('after').scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {} }, 80);
  }
}
function drillLineBy(oid, lid) { var f = findLine(oid, lid); drillLine(f.o, f.l, null, 'Latih semula'); }

/* ---------- TEKA-TEKI ---------- */
var CATNAME = { mat: 'Mat dalam 1', taktik: 'Taktik', pertahanan: 'Pertahanan', jaga: 'Jaga kemenangan', seimbang: 'Kedudukan seimbang', endgame: 'Endgame', spiral: 'Spiral', dec: 'Decomposition', blunder: 'Blunder Lab' };
var CATS = ['mat', 'taktik', 'pertahanan', 'jaga', 'seimbang', 'endgame'];

var CATICON = { mat: '#', taktik: '♞', pertahanan: '🛡', jaga: '🏆', seimbang: '⚖', endgame: '♔' };

function renderPuzzles() {
  var total = DATA.puzzles.length;
  var doneAll = DATA.puzzles.filter(function (p) { return srs('pz:' + p.id).box >= 1; }).length;
  var sp = spiralState();
  var html = '<h1>Teka-teki</h1>' +
    '<p class="muted">' + total + ' kedudukan — ' + doneAll + ' sudah dikuasai.</p>';
  html += '<div class="card"><div class="row"><div><b>🌀 Improving Spiral</b>' +
    '<div class="muted" style="font-size:13px">30 teka-teki teras · 5 pusingan' + (sp.r ? ' · pusingan ' + Math.min(sp.r, 5) + '/5' : '') + '</div></div>' +
    '<div class="spacer"></div><button class="btn small gold" onclick="renderSpiral()">Buka</button></div></div>';
  html += '<div class="card"><div class="row"><div><b>🧱 Decomposition</b>' +
    '<div class="muted" style="font-size:13px">Struktur bidak daripada repertoir Ayub (raja & bidak sahaja)</div></div>' +
    '<div class="spacer"></div><button class="btn small gold" onclick="renderDec()">Buka</button></div></div>';
  html += '<div class="card"><div class="row"><div><b>🧠 Blunder Lab</b>' +
    '<div class="muted" style="font-size:13px">24 kesilapan sebenar Ayub — "apa yang saya main?"</div></div>' +
    '<div class="spacer"></div><button class="btn small gold" onclick="renderBlunder()">Buka</button></div></div>';
  html += '<div class="card"><div class="row"><div><b>📊 Peta Corak Kesilapan</b>' +
    '<div class="muted" style="font-size:13px">Apa yang paling kerap awak tersalah</div></div>' +
    '<div class="spacer"></div><button class="btn small gold" onclick="renderPeta()">Buka</button></div></div>';
  CATS.forEach(function (cat) {
    var arr = DATA.puzzles.filter(function (p) { return p.cat === cat; });
    var done = arr.filter(function (p) { return srs('pz:' + p.id).box >= 1; }).length;
    var due = arr.filter(function (p) { return isDue('pz:' + p.id); }).length;
    var pct = Math.round(100 * done / arr.length);
    html += '<div class="card">';
    html += '<div class="cathead"><div class="catic">' + CATICON[cat] + '</div>' +
      '<div style="flex:1"><b>' + CATNAME[cat] + '</b><div class="muted">' + done + '/' + arr.length + ' dikuasai' +
      (due ? ' · ' + due + ' menunggu' : '') + '</div></div>' +
      '<button class="btn small gold" onclick="startCategory(\'' + cat + '\')">Mula</button></div>';
    html += '<div class="progbar" style="margin-top:8px"><span style="width:' + pct + '%"></span></div>';
    html += '<details style="margin-top:8px"><summary class="tiny" style="cursor:pointer">Lihat semua nombor</summary><div class="tiles">';
    arr.forEach(function (p) {
      var e = srs('pz:' + p.id);
      var cls = e.box >= 1 ? 'done' : (isDue('pz:' + p.id) ? 'due' : '');
      if (e.bad > e.ok) cls = 'bad';
      html += '<div class="tile ' + cls + '" onclick="openPuzzle(\'' + p.id + '\')">' + p.id.toUpperCase() + '</div>';
    });
    html += '</div></details></div>';
  });
  html += '<p class="footer-text">Kedudukan disahkan dengan Stockfish 16 &amp; tablebase Lichess.</p>';
  view.innerHTML = html;
}

function startCategory(cat) {
  var arr = DATA.puzzles.filter(function (p) { return p.cat === cat; });
  arr.sort(function (a, b) {
    return (isDue('pz:' + b.id) ? 0 : 1) - (isDue('pz:' + a.id) ? 0 : 1) ||
      srs('pz:' + a.id).box - srs('pz:' + b.id).box;
  });
  if (!arr.length) return;
  armBack('puz');
  queue = { items: arr.map(function (p) { return { t: 'puz', p: p }; }), i: 0, c: 0, w: 0, cat: cat };
  runQueue();
}
function runQueue() {
  if (!queue) return;
  if (queue.i >= queue.items.length) {
    var q = queue; queue = null;
    sessionBar();
    if (q.spiral) return finishSpiralRound(q);
    var html = '<div class="card navy" style="text-align:center;padding:24px 16px">' +
      '<div style="font-size:40px">✅</div><h1 style="color:#fff">' + CATNAME[q.cat] + ' siap!</h1>' +
      '<p class="muted">' + q.c + ' betul · ' + q.w + ' perlu ulang</p></div>' +
      '<button class="btn" onclick="setTab(\'puz\')">Balik ke Teka-teki</button>';
    view.innerHTML = html;
    return;
  }
  sessionBar();
  var it = queue.items[queue.i];
  var lab = queue.spiral ? ('Pusingan ' + queue.r + ' · ' + (queue.i + 1) + '/' + queue.items.length)
                         : ('Latihan ' + CATNAME[queue.cat] + ' ' + (queue.i + 1) + '/' + queue.items.length);
  var cb = function (ok) {
    if (!queue) return;
    queue.i++; if (ok) queue.c++; else queue.w++;
    runQueue();
  };
  if (it.t === 'bl') playBlunder(it.p, cb, lab); else playPuzzle(it.p, cb, lab);
}

function findPuzzle(id) { return DATA.puzzles.filter(function (p) { return p.id === id; })[0]; }
function openPuzzle(id) { playPuzzle(findPuzzle(id), null, 'Latihan bebas'); }

function playPuzzle(pz, onFinish, label) {
  window.scrollTo(0, 0);
  if (!session && !queue) armBack('puz');
  var key = 'pz:' + pz.id;
  var flip = pz.side === 'b';
  var who = pz.side === 'w' ? 'Putih' : 'Hitam';
  var sel = null, targets = [], last = null, wrong = 0, busy = false, solved = false, hinted = 0;
  var gated = !pref('gate');
  var game = new Chess(pz.fen);

  view.innerHTML =
    '<button class="back" id="bk">‹ Kembali</button>' +
    '<div class="row wrap" style="margin:4px 0">' +
    '<span class="badge gold">' + esc(CATNAME[pz.cat]) + '</span>' +
    '<span class="badge" style="max-width:52%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(pz.kinds || '') + '</span>' +
    (label ? '<span class="badge">' + esc(label) + '</span>' : '') +
    '<div class="spacer"></div>' +
    '<button class="btn ghost small" id="engBtn" aria-label="Analisis enjin" style="padding:6px 10px;margin-right:4px">🔍</button>' +
    (pz.type === 'konsep' ? '' : '<button class="btn ghost small" id="hintBtn" aria-label="Petunjuk" style="padding:6px 10px">💡</button>') +
    '</div>' +
    '<div id="msg" class="msg info"></div>' +
    (pz.type === 'konsep' ? '' : '<div id="gate" class="gate"></div>') +
    '<div class="boardwrap"><div id="bd"></div></div>' +
    '<div id="eng" class="eng" style="display:none"></div>' +
    '<div id="after" style="margin-top:2px"></div>';

  if (session || queue) sessionBar();
  document.getElementById('bk').onclick = function () {
    var inS = !!(session || queue);
    if (inS && !confirm('Keluar dari sesi? Kemajuan sesi ini akan hilang.')) return;
    if (inS) { session = null; queue = null; sessionBar(); }
    setTab(inS ? 'home' : 'puz');
  };

  var bd = document.getElementById('bd');
  bindBoard(bd, click);
  function msg(kind, txt) { var el = document.getElementById('msg'); if (el) { el.className = 'msg ' + kind; el.innerHTML = txt; } }
  if (pz.type !== 'konsep') gateBar('gate', function () { gated = true; });
  function next(ok) {
    if (onFinish) { onFinish(ok); return; }
    if (session) { nextFromItem(ok); return; }
    setTab('puz');
  }

  if (pz.type === 'konsep') {
    renderBoard(bd, { fen: pz.fen, flip: flip });
    msg('info', '<b>' + esc(pz.q || (who + ' gerak.')) + '</b><br><span class="muted">Kad konsep — fikir dahulu, kemudian buka jawapan.</span>');
    document.getElementById('after').innerHTML =
      '<button class="btn" id="shw">Tunjuk jawapan</button><div id="ans"></div>';
    document.getElementById('shw').onclick = function () {
      document.getElementById('ans').innerHTML =
        '<div class="msg info" style="margin-top:8px"><b>' + esc(pz.jawapan) + '</b><br>' + esc(pz.nota) + '</div>' +
        '<button class="btn gold" id="fhm" style="margin-top:8px">Faham ✔</button>' +
        '<button class="btn ghost" id="blm" style="margin-top:8px">Belum ✘</button>';
      document.getElementById('fhm').onclick = function () { good(key); stat(1, 0); statCat(pz.cat, 1, 0); beep('ok'); afterDone(true, 'Bagus! Kad ini dijadualkan semula.', next); };
      document.getElementById('blm').onclick = function () { bad(key); stat(0, 1); statCat(pz.cat, 0, 1); afterDone(false, 'Tak apa — kad ini akan datang lagi.', next); };
    };
    return;
  }

  draw();
  msg('info', 'Ayub main <b>' + who + '</b> — cari langkah terbaik.');
  var hb = document.getElementById('hintBtn');
  if (hb) hb.onclick = function () {
    hinted++;
    if (hinted === 1) msg('info', hint(pz.san) + '<br><span class="muted">Fikir dulu — anda masih boleh cuba.</span>');
    else msg('info', 'Petunjuk: lihat lawan yang boleh ditangkap atau sekak yang ada.');
  };
  var engOn = false, eb = document.getElementById('engBtn');
  if (eb) eb.onclick = function () {
    var box = document.getElementById('eng');
    if (!box) return;
    engOn = !engOn;
    box.style.display = engOn ? 'block' : 'none';
    eb.classList.toggle('gold', engOn);
    if (!engOn) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="erow muted">Enjin sedang berfikir…</div>';
    setTimeout(function () { try { box.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {} }, 80);
    var f = game.fen();
    var lastAt = 0;
    Eng.analyse(f, { depth: 11, movetime: 2200 }, function (info) {
      var now = Date.now();
      if (now - lastAt < 220) return;
      lastAt = now;
      if (engOn) drawEng(box, info);
    }, function () {
      if (box && !box.innerHTML.length) box.innerHTML = '<div class="erow muted">Enjin selesai.</div>';
    });
  };

  function draw() {
    renderBoard(bd, { fen: game.fen(), flip: flip, sel: sel, targets: targets, last: last });
  }
  function legal(sq) { return game.moves({ square: sq, verbose: true }).map(function (m) { return m.to; }); }
  function click(sq) {
    if (busy || solved) return;
    if (!gated) { msg('info', '<b>Tick 3 soalan dulu ✅</b> — kemudian cari langkahnya.'); return; }
    var pc = game.get(sq);
    if (sel) {
      if (targets.indexOf(sq) >= 0) { tryMove(sel, sq); return; }
      if (pc && pc.color === game.turn()) { sel = sq; targets = legal(sq); draw(); return; }
      sel = null; targets = []; draw(); return;
    }
    if (pc && pc.color === game.turn()) { sel = sq; targets = legal(sq); draw(); }
  }
  function tryMove(from, to) {
    var mv;
    try { mv = game.move({ from: from, to: to, promotion: 'q' }); } catch (e) { return; }
    if (mvUci(mv) === pz.uci) {
      solved = true; sel = null; targets = []; last = [from, to]; busy = true;
      stat(1, 0); statCat(pz.cat, 1, 0); good(key); beep('ok');
      var rnote = 'Ulang kaji: ' + dueText(key) + '.';
      draw();
      var nm = pz.nota ? '<br>' + esc(pz.nota) : '';
      var src = pz.url ? '<br><span class="muted">Permainan asal Ayub: ' + esc((pz.date || '').replace(/\./g, '-')) + '</span>' : '';
      msg('ok', '<b>Betul! ' + esc(pz.san) + '</b>' + nm + src + '<br><span class="muted">' + rnote + '</span>');
      var hb2 = document.getElementById('hintBtn'); if (hb2) hb2.style.display = 'none';
      afterDone(true, '', next);
    } else {
      game.undo(); wrong++; stat(0, 1); statCat(pz.cat, 0, 1); beep('bad'); shake(bd);
      sel = null; targets = [];
      msg('bad', 'Bukan langkah itu — cuba lagi. ' + (wrong >= 2 ? hint(pz.san) : ''));
      draw();
    }
  }
}

function afterDone(ok, note, then) {
  var html = '';
  if (note) html += '<div class="msg info" style="margin-bottom:8px">' + esc(note) + '</div>';
  if (then) {
    html += '<button class="btn gold" id="nextBtn">Seterusnya ›</button>';
  } else {
    html += '<button class="btn" onclick="setTab(\'puz\')">Balik ke Teka-teki</button>';
  }
  var el = document.getElementById('after');
  if (el) {
    el.innerHTML = el.innerHTML + html;
    var nb = document.getElementById('nextBtn');
    if (nb) nb.onclick = function () { then(ok); };
    if (then) setTimeout(function () { try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {} }, 80);
  }
}

/* sesi: selepas item selesai */
function nextFromItem(ok) {
  if (!session) { setTab('home'); return; }
  if (ok) session.c++; else session.w++;
  session.i++;
  resumeSession();
}


/* ==================== FASA 3: kefahaman kelemahan ==================== */

/* ---------- Gerbang 3 soalan ---------- */
var GATEQ = ['Lawan baru buat apa?', 'Ada sekak / tangkapan / ancaman untuk saya?', 'Lepas saya langkah, apa ancaman paling bahaya?'];
function gateBar(id, onDone) {
  var box = document.getElementById(id);
  if (!box) { onDone(); return; }
  if (!pref('gate')) { box.style.display = 'none'; onDone(); return; }
  var n = 0;
  box.innerHTML = '<div class="gtitle">✅ Sebelum langkah — tick 3 soalan</div>' +
    GATEQ.map(function (q, i) { return '<button class="gchip" data-i="' + i + '">' + (i + 1) + '. ' + esc(q) + '</button>'; }).join('');
  Array.prototype.forEach.call(box.querySelectorAll('.gchip'), function (b) {
    b.onclick = function () {
      if (b.classList.contains('on')) return;
      b.classList.add('on'); n++; beep('ok');
      if (n >= GATEQ.length) setTimeout(function () { box.style.display = 'none'; onDone(); }, 280);
    };
  });
}

/* ---------- Blunder Lab ---------- */
function blList() { return DATA.blunder || []; }
function blFind(id) { return blList().filter(function (x) { return x.id === id; })[0]; }

function renderBlunder() {
  var arr = blList();
  var done = arr.filter(function (p) { return srs('bl:' + p.id).box >= 1; }).length;
  var ph = { opening: 'Pembukaan', middlegame: 'Pertengahan', endgame: 'Endgame' };
  var html = '<button class="back" onclick="setTab(\'puz\')">‹ Teka-teki</button>';
  html += '<h1>🧠 Blunder Lab</h1>';
  html += '<p class="muted">24 kedudukan di mana <b>Ayub sendiri pernah tersalah</b> (yang paling besar dulu). Cuba cari langkah betul, kemudian lihat apa yang awak main.</p>';
  html += '<p class="muted">' + done + '/' + arr.length + ' sudah diteliti.</p>';
  arr.forEach(function (p, i) {
    var e = srs('bl:' + p.id);
    html += '<div class="card"><div class="row"><div style="flex:1;min-width:0">' +
      '<b style="font-size:14px">#' + (i + 1) + ' · ' + esc(p.his) + '?? · −' + (p.gap / 100).toFixed(1) + '</b>' +
      '<div class="muted" style="font-size:12.5px">' + esc(ph[p.phase] || p.phase) + ' · ' + esc(p.eco || '') +
      ' · lawan ' + esc(p.opp || '') + (p.opp_rating ? ' (' + esc(p.opp_rating) + ')' : '') +
      (e.box >= 1 ? ' · ✔' : '') + '</div></div>' +
      '<button class="btn small ' + (e.box >= 1 ? 'ghost' : 'gold') + '" onclick="openBlunder(\'' + p.id + '\')">Buka</button></div></div>';
  });
  html += '<button class="btn gold cta big-cta" onclick="startBlunder()">▶ Lalui semua ' + arr.length + '</button>';
  view.innerHTML = html;
}
function openBlunder(id) { var p = blFind(id); if (p) playBlunder(p, null, 'Blunder Lab'); }
function startBlunder() {
  var arr = blList();
  if (!arr.length) return;
  armBack('puz');
  queue = { items: arr.map(function (p) { return { t: 'bl', p: p }; }), i: 0, c: 0, w: 0, cat: 'blunder' };
  runQueue();
}

function playBlunder(pz, onFinish, label) {
  window.scrollTo(0, 0);
  if (!session && !queue) armBack('puz');
  var key = 'bl:' + pz.id;
  var side = pz.fen.split(' ')[1] === 'b' ? 'b' : 'w';
  var flip = side === 'b';
  var who = side === 'w' ? 'Putih' : 'Hitam';
  var sel = null, targets = [], last = null, wrong = 0, busy = false, solved = false;
  var gated = !pref('gate');
  var game = new Chess(pz.fen);
  var phn = { opening: 'Pembukaan', middlegame: 'Pertengahan', endgame: 'Endgame' }[pz.phase] || (pz.phase || '');
  var loss = (pz.gap / 100).toFixed(1);
  view.innerHTML =
    '<button class="back" id="bk">‹ Kembali</button>' +
    '<div class="row wrap" style="margin:4px 0">' +
    '<span class="badge bad">Blunder Lab</span>' +
    '<span class="badge">' + esc(phn) + '</span>' +
    '<span class="badge" style="max-width:47%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(pz.opening || pz.eco || '') + '</span>' +
    (label ? '<span class="badge">' + esc(label) + '</span>' : '') +
    '</div>' +
    '<div id="msg" class="msg info"></div>' +
    '<div id="gate" class="gate"></div>' +
    '<div class="boardwrap"><div id="bd"></div></div>' +
    '<div id="after" style="margin-top:2px"></div>';
  if (session || queue) sessionBar();
  var bd = document.getElementById('bd');
  bindBoard(bd, click);
  document.getElementById('bk').onclick = function () {
    var inS = !!(session || queue);
    if (inS && !confirm('Keluar dari sesi? Kemajuan sesi ini akan hilang.')) return;
    if (inS) { session = null; queue = null; sessionBar(); }
    setTab(inS ? 'home' : 'puz');
  };
  function msg(kind, txt) { var el = document.getElementById('msg'); if (el) { el.className = 'msg ' + kind; el.innerHTML = txt; } }
  function next(ok) { if (onFinish) { onFinish(ok); return; } setTab('puz'); }
  function draw() { renderBoard(bd, { fen: game.fen(), flip: flip, sel: sel, targets: targets, last: last }); }
  function legal(sq) { return game.moves({ square: sq, verbose: true }).map(function (m) { return m.to; }); }
  gateBar('gate', function () { gated = true; });
  draw();
  msg('info', 'Ayub main <b>' + who + '</b>. Ini kedudukan yang awak pernah main — cari langkah terbaik.');
  document.getElementById('after').innerHTML = '<button class="btn ghost small" id="hisBtn">Apa yang saya main?</button>';
  document.getElementById('hisBtn').onclick = function () {
    if (solved) return;
    msg('bad', '<b>Awak main ' + esc(pz.his) + '</b> — eval jatuh <b>' + loss + '</b> mata.<br><span class="muted">Sekarang cuba cari langkah yang lebih baik.</span>');
    bad(key); stat(0, 1); statCat('blunder', 0, 1); beep('bad'); shake(bd);
  };
  function click(sq) {
    if (busy || solved) return;
    if (!gated) { msg('info', '<b>Tick 3 soalan dulu ✅</b> — kemudian cari langkahnya.'); return; }
    var pc = game.get(sq);
    if (sel) {
      if (targets.indexOf(sq) >= 0) { tryMove(sel, sq); return; }
      if (pc && pc.color === game.turn()) { sel = sq; targets = legal(sq); draw(); return; }
      sel = null; targets = []; draw(); return;
    }
    if (pc && pc.color === game.turn()) { sel = sq; targets = legal(sq); draw(); }
  }
  function tryMove(from, to) {
    var mv;
    try { mv = game.move({ from: from, to: to, promotion: 'q' }); } catch (e) { return; }
    var u = mvUci(mv);
    if (u === pz.uci) {
      solved = true; sel = null; targets = []; last = [from, to]; busy = true;
      stat(1, 0); statCat('blunder', 1, 0); good(key); beep('ok');
      draw();
      msg('ok', '<b>Betul! ' + esc(pz.san) + '</b><br>Awak dulu main <b>' + esc(pz.his) + '</b> — eval jatuh ' + loss + ' mata.' +
        (pz.pv && pz.pv.length ? '<br><span class="muted">Garis enjin: ' + esc(pz.pv.slice(0, 3).join(' ')) + '</span>' : '') +
        '<br><span class="muted">Ulang kaji: ' + dueText(key) + '.</span>');
      var hb = document.getElementById('hisBtn'); if (hb) hb.style.display = 'none';
      afterDone(true, '', next);
    } else {
      game.undo(); wrong++; sel = null; targets = []; beep('bad'); shake(bd);
      if (u === pz.his_uci) {
        msg('bad', 'Itulah langkah yang awak main dulu — <b>' + esc(pz.his) + '</b> (−' + loss + ' mata). Cuba yang lebih baik.');
        bad(key); stat(0, 1); statCat('blunder', 0, 1);
      } else {
        msg('bad', 'Bukan ini — cuba lagi.' + (wrong >= 2 ? ('<br><span class="muted">' + esc(hint(pz.san)) + '</span>') : ''));
      }
      draw();
    }
  }
}

/* ---------- Peta corak kesilapan ---------- */
function renderPeta() {
  var m = DATA.motif || {};
  var bentuk = m.bentuk || {}, hukum = m.hukum || {};
  var B = [['kuda/gajah/benteng/ratu', 'Buah diserang / tergantung', 'red'],
           ['tangkapan', 'Tangkapan terlepas', 'red'],
           ['pion', 'Bidak', 'gold'],
           ['raja', 'Raja', 'gold'],
           ['roke', 'Roke', 'gold']];
  var H = [['tangkapan segera', 'Dihukum tangkapan serta-merta', 'red'],
           ['lain', 'Lain-lain', 'gold'],
           ['langkah pion', 'Langkah bidak', 'gold'],
           ['sekak', 'Dihukum sekak', 'gold']];
  function bars(list, data, total) {
    var max = 1;
    list.forEach(function (x) { if ((data[x[0]] || 0) > max) max = data[x[0]] || 0; });
    var h = '';
    list.forEach(function (x) {
      var v = data[x[0]] || 0;
      if (!v) return;
      h += '<div class="gaprow"><b>' + esc(x[1]) + '</b> <span class="muted">' + v + ' kes' +
        (total ? ' · ' + Math.round(100 * v / total) + '%' : '') + '</span>' +
        '<div class="bar ' + x[2] + '"><span style="width:' + Math.round(100 * v / max) + '%"></span></div></div>';
    });
    return h;
  }
  var sumB = 0, sumH = 0;
  Object.keys(bentuk).forEach(function (k) { sumB += bentuk[k]; });
  Object.keys(hukum).forEach(function (k) { sumH += hukum[k]; });
  var html = '<button class="back" onclick="setTab(\'puz\')">‹ Teka-teki</button>';
  html += '<h1>📊 Peta Corak Kesilapan</h1>';
  html += '<p class="muted">Daripada 872 blunder Ayub dalam 487 permainan (Stockfish 16). Ini "cap jari" kesalahan awak.</p>';
  html += '<div class="card"><h3 style="margin:0 0 4px">Apa yang diserang / diabaikan</h3>' +
    '<div class="muted" style="font-size:12.5px">' + sumB + ' blunder diklasifikasi ikut bentuk</div>' + bars(B, bentuk, sumB) + '</div>';
  html += '<div class="card"><h3 style="margin:0 0 4px">Bagaimana ia dihukum</h3>' +
    '<div class="muted" style="font-size:12.5px">' + sumH + ' blunder diklasifikasi ikut punca</div>' + bars(H, hukum, sumH) + '</div>';
  html += '<div class="card"><h3 style="margin:0 0 6px">Uji diri</h3>' +
    '<div style="font-size:13.5px">Dalam senarai di atas, corak mana paling kerap berlaku pada awak?</div>' +
    ['Buah diserang / tergantung', 'Bidak', 'Raja', 'Dihukum sekak'].map(function (o) {
      return '<button class="gchip" onclick="petaJawab(this,' + (o === 'Buah diserang / tergantung' ? '1' : '0') + ')">' + esc(o) + '</button>';
    }).join('') + '<div id="petaAns" style="margin-top:6px"></div></div>';
  html += '<button class="btn gold cta" onclick="startBlunder()">🧠 Cuba di Blunder Lab (' + blList().length + ')</button>';
  view.innerHTML = html;
}
function petaJawab(el, ok) {
  var box = document.getElementById('petaAns');
  if (!box) return;
  if (ok === '1' || ok === 1) {
    el.classList.add('on');
    box.innerHTML = '<div class="msg ok">Betul — <b>172 daripada 335</b> kes (51%): buah terdedah/tergantung.</div>';
  } else {
    box.innerHTML = '<div class="msg bad">Cuba lagi — tengok bar terpanjang.</div>';
  }
}

/* ---------- Jurang ke 1800 ---------- */
var JURANG = [
  { m: 'ACPL pembukaan', now: 24.9, tgt: 25, txt: '24.9 (penanda 2200+ = 23) — sudah kelas 2200' },
  { m: 'ACPL endgame', now: 78.8, tgt: 60, txt: '78.8 vs penanda 2200 = 41 (2× lebih teruk)' },
  { m: 'Blunder bila +1..+3', now: 14.3, tgt: 10, txt: '14.3% vs sasaran <10%' },
  { m: 'Menukar +2 jadi menang', now: 84, tgt: 89, txt: '84% vs sasaran 89% (GM 95%+)' },
  { m: 'ACPL keseluruhan', now: 48, tgt: 40, txt: '48 vs penanda 1800 lichess = 53.6 (belum cukup untuk OTB 1800)' }
];
function renderJurang() {
  var html = '<button class="back" onclick="setTab(\'prog\')">‹ Kemajuan</button>';
  html += '<h1>⚖️ Jurang ke 1800</h1>';
  html += '<p class="muted">FIDE standard sekarang <b>1706</b>. Sasaran <b>1800</b> dalam 6 bulan. Ini di mana awak sudah cukup dan di mana belum.</p>';
  html += '<div class="card"><h3 style="margin:0 0 4px;color:#166534">✅ Sudah setara / lebih baik</h3><ul style="margin:4px 0 0 16px;padding:0;line-height:1.45;font-size:13.5px">' +
    '<li>Pembukaan ACPL <b>24.9</b> (penanda 2200+ = 23)</li>' +
    '<li>Taktik: puzzle <b>2813</b>, 17,436 teka-teki</li>' +
    '<li>Menghukum lawan lemah: <b>68%</b> lwn 1400–1600</li>' +
    '<li>ACPL keseluruhan <b>48</b> — lebih baik daripada penanda lichess 1800 (53.6)</li>' +
    '<li>Kemenangan <b>89.6%</b> bila +3</li></ul></div>';
  html += '<div class="card"><h3 style="margin:0 0 4px;color:#b91c1c">❌ Belum cukup untuk 1800</h3><ul style="margin:4px 0 0 16px;padding:0;line-height:1.45;font-size:13.5px">' +
    '<li>Endgame ACPL <b>78.8</b> (penanda 2200 = 41)</li>' +
    '<li>Blunder bila +1…+3: <b>14.3%</b> (perlu <10%)</li>' +
    '<li>Menukar +2 jadi menang: <b>84%</b> (perlu 89%)</li>' +
    '<li>Skor lwn 1800+: <b>0/6</b> (sasaran 2+/10)</li>' +
    '<li>Game standard FIDE: <b>~25</b> (perlu 50+)</li>' +
    '<li>Blunder/game <b>2.4</b> (pemain 2400+ = 1.85)</li></ul></div>';
  html += '<div class="card"><h3 style="margin:0 0 6px">Kiraan menuju 1800</h3>';
  JURANG.forEach(function (j) {
    var pct = Math.min(100, Math.round(100 * ((j.now - 0) / (j.tgt || 1))));
    html += '<div class="gaprow"><b>' + esc(j.m) + '</b> <span class="muted">' + esc(j.txt) + '</span>' +
      '<div class="bar ' + (j.now > j.tgt ? 'red' : 'green') + '"><span style="width:' + Math.min(100, pct) + '%"></span></div></div>';
  });
  html += '</div>';
  html += '<div class="card navy"><b>Tutup 4 jurang ini = +100 mata</b><div class="muted">Fokus 70% latihan: endgame, blunder bila memimpin, profilaksis, conversion. Kunci: ukur setiap 2 minggu.</div></div>';
  html += '<button class="btn gold cta" onclick="setTab(\'prog\')">OK — balik ke Kemajuan</button>';
  view.innerHTML = html;
}

/* ---------- Laporan mingguan ---------- */
function renderMinggu() {
  var days = [], c = 0, w = 0, active = 0, i;
  for (i = -6; i <= 0; i++) days.push(dayStr(i));
  days.forEach(function (k) {
    var d = S.stats.days[k];
    if (d) { c += d.c || 0; w += d.w || 0; if (d.done) active++; }
  });
  var acc = (c + w) ? Math.round(100 * c / (c + w)) : 0;
  var cats = [];
  if (S.cat) Object.keys(S.cat).forEach(function (k) {
    var e = S.cat[k]; if (e.c + e.w >= 3) cats.push({ k: k, acc: Math.round(100 * e.c / (e.c + e.w)), n: e.c + e.w });
  });
  cats.sort(function (a, b) { return a.acc - b.acc; });
  var sp = spiralState();
  var lastSp = (sp.hist && sp.hist.length) ? sp.hist[sp.hist.length - 1] : null;
  var jt = {};
  (S.journal || []).forEach(function (j) { if (days.indexOf(j.d) >= 0) jt[j.tag] = (jt[j.tag] || 0) + 1; });
  var jtop = Object.keys(jt).sort(function (a, b) { return jt[b] - jt[a]; })[0];
  var html = '<button class="back" onclick="setTab(\'prog\')">‹ Kemajuan</button>';
  html += '<h1>📈 Laporan Mingguan</h1>';
  html += '<p class="muted">7 hari terakhir · ' + active + ' hari aktif · siri ' + streak() + ' hari</p>';
  html += '<div class="card navy"><div class="row" style="justify-content:space-around;text-align:center">' +
    '<div><div style="font-size:26px;font-weight:800">' + acc + '%</div><div class="muted">ketepatan</div></div>' +
    '<div><div style="font-size:26px;font-weight:800">' + (c + w) + '</div><div class="muted">jawapan</div></div>' +
    '<div><div style="font-size:26px;font-weight:800">' + active + '/7</div><div class="muted">hari aktif</div></div>' +
    '</div></div>';
  html += '<h2>Ketepatan ikut kategori</h2><div class="card">';
  if (!cats.length) html += '<div class="muted">Belum cukup data — siapkan beberapa sesi dahulu.</div>';
  cats.forEach(function (x) {
    var nm = x.k === 'open' ? 'Pembukaan' : (CATNAME[x.k] || x.k);
    html += '<div class="gaprow"><b>' + esc(nm) + '</b> <span class="muted">' + x.acc + '% · ' + x.n + ' jawapan</span>' +
      '<div class="bar ' + (x.acc >= 80 ? 'green' : (x.acc >= 60 ? 'gold' : 'red')) + '"><span style="width:' + x.acc + '%"></span></div></div>';
  });
  html += '</div>';
  html += '<h2>Kelemahan terbesar minggu ini</h2><div class="card">';
  if (cats.length) html += '<b>' + esc(cats[0].k === 'open' ? 'Pembukaan' : (CATNAME[cats[0].k] || cats[0].k)) + '</b> — ketepatan ' + cats[0].acc + '%. Beri tumpuan 2× lebih minggu depan.';
  else html += '<span class="muted">Belum cukup data.</span>';
  html += '</div>';
  html += '<h2>Improving Spiral</h2><div class="card">' +
    (lastSp ? '<b>Terbaik (terakhir): ' + fmtT(lastSp.ms) + '</b> · ' + lastSp.c + '/30 betul' +
      (lastSp.d ? ' · ' + lastSp.d : '') : '<span class="muted">Belum ada rekod pusingan.</span>') + '</div>';
  html += '<h2>Jurnal refleksi</h2><div class="card">' +
    (jtop ? 'Paling kerap: <b>' + esc(jtop) + '</b> (' + jt[jtop] + '×)' : '<span class="muted">Belum ada catatan minggu ini.</span>') +
    '<div class="muted" style="margin-top:6px;font-size:12.5px">Catatan membantu Ayub nampak corak kesalahan sendiri.</div></div>';
  html += '<button class="btn ghost" onclick="setTab(\'prog\')">Balik</button>';
  view.innerHTML = html;
}

/* ---------- Jurnal refleksi (selepas sesi) ---------- */
var JTAGS = ['Bidak tergantung', 'Tergesa (masa)', 'Tak kira balasan lawan', 'Sekak tak perlu', 'Endgame lemah', 'Pembukaan lupa'];
function journalState() { if (!S.journal) S.journal = []; return S.journal; }
function renderJournal(c, w, n) {
  var sel = '';
  view.innerHTML =
    '<div class="card navy" style="text-align:center;padding:18px 16px"><div style="font-size:34px">📝</div>' +
    '<h2 style="color:#fff;margin:4px 0">Refleksi hari ini</h2>' +
    '<div class="muted">Hari ini saya tersalah kerana…</div></div>' +
    '<div class="card">' + JTAGS.map(function (t) { return '<button class="gchip jtag" data-t="' + esc(t) + '">' + esc(t) + '</button>'; }).join('') + '</div>' +
    '<div class="card"><textarea id="jnote" rows="2" placeholder="Satu ayat (pilihan)" style="width:100%;font:inherit;border:1px solid #dbe3ee;border-radius:10px;padding:8px"></textarea></div>' +
    '<button class="btn gold cta" id="jsave">Simpan & lihat keputusan</button>' +
    '<button class="btn ghost" id="jskip" style="margin-top:8px">Langkau</button>';
  Array.prototype.forEach.call(document.querySelectorAll('.jtag'), function (b) {
    b.onclick = function () {
      Array.prototype.forEach.call(document.querySelectorAll('.jtag'), function (x) { x.classList.remove('on'); });
      b.classList.add('on'); sel = b.getAttribute('data-t');
    };
  });
  function done() { showSessionDone(c, w, n); }
  document.getElementById('jsave').onclick = function () {
    var note = (document.getElementById('jnote').value || '').trim().slice(0, 160);
    if (sel || note) { journalState().push({ d: todayKey(), tag: sel || 'Lain-lain', note: note }); save(); }
    done();
  };
  document.getElementById('jskip').onclick = done;
}
function showSessionDone(c, w, n) {
  var html = '<div class="card navy" style="text-align:center;padding:26px 16px">' +
    '<div style="font-size:44px">🏆</div><h1 style="color:#fff">Sesi siap!</h1>' +
    '<p class="muted">Siri ' + streak() + ' hari 🔥</p>' +
    '<div class="row" style="justify-content:center;gap:18px;margin-top:10px">' +
    '<div><div style="font-size:26px;font-weight:800">' + Math.min(c, n) + '</div><div class="muted">betul</div></div>' +
    '<div><div style="font-size:26px;font-weight:800">' + w + '</div><div class="muted">perlu ulang</div></div>' +
    '</div></div>' +
    '<button class="btn" onclick="setTab(\'home\')">Balik ke Hari Ini</button>';
  view.innerHTML = html;
  header();
}

/* ---------- Sandaran: eksport / import ---------- */
function exportBackup() {
  try {
    var blob = new Blob([JSON.stringify({ app: 'ayub-chess-lab', v: 2, date: todayKey(), data: S })], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'ayub-chess-lab-kemajuan-' + todayKey() + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 3000);
  } catch (e) { alert('Gagal eksport: ' + e.message); }
}
function importBackup(file) {
  var r = new FileReader();
  r.onload = function () {
    try {
      var o = JSON.parse(r.result);
      var d = o.data || o;
      if (!d || !d.srs || !d.stats) { alert('Fail tidak sah.'); return; }
      if (!confirm('Gantikan kemajuan sekarang dengan sandaran ini?')) return;
      S = d; save(); alert('Kemajuan dipulihkan. Halaman akan dimuat semula.');
      location.reload();
    } catch (e) { alert('Fail tidak sah.'); }
  };
  r.readAsText(file);
}

/* ---------- KEMAJUAN ---------- */
function renderProgress() {
  var all = DATA.puzzles, mastered = 0, ok = 0;
  all.forEach(function (p) { var e = srs('pz:' + p.id); if (e.box >= 1) mastered++; if (e.box >= 3) ok++; });
  var linesTotal = 0, linesDone = 0;
  DATA.openings.forEach(function (o) { o.lines.forEach(function (l) { linesTotal++; if (srs('ol:' + l.id).box >= 1) linesDone++; }); });
  var acc = (S.stats.c + S.stats.w) ? Math.round(100 * S.stats.c / (S.stats.c + S.stats.w)) : 0;
  var days = Object.keys(S.stats.days).filter(function (k) { return S.stats.days[k].done; }).length;

  var html = '<h1>Kemajuan</h1>';
  html += '<h2 style="margin-top:2px">7 hari terakhir</h2><div class="card"><div class="dots">' + dots7() + '</div></div>';
  html += '<div class="card navy"><div class="row" style="justify-content:space-around;text-align:center">' +
    '<div><div style="font-size:26px;font-weight:800">' + streak() + '</div><div class="muted">siri hari</div></div>' +
    '<div><div style="font-size:26px;font-weight:800">' + days + '</div><div class="muted">hari latihan</div></div>' +
    '<div><div style="font-size:26px;font-weight:800">' + acc + '%</div><div class="muted">ketepatan</div></div>' +
    '</div></div>';

  html += '<div class="card"><div class="row"><div><b>📈 Laporan mingguan</b><div class="muted" style="font-size:13px">Ketepatan ikut kategori, spiral, jurnal</div></div>' +
    '<div class="spacer"></div><button class="btn small gold" onclick="renderMinggu()">Buka</button></div></div>';
  html += '<div class="card"><div class="row"><div><b>⚖️ Jurang ke 1800</b><div class="muted" style="font-size:13px">Apa sudah cukup, apa belum</div></div>' +
    '<div class="spacer"></div><button class="btn small gold" onclick="renderJurang()">Buka</button></div></div>';
  html += '<div class="card"><div class="row"><div><b>🧠 Blunder Lab</b><div class="muted" style="font-size:13px">' +
    blList().filter(function (p) { return srs('bl:' + p.id).box >= 1; }).length + '/' + blList().length + ' diteliti</div></div>' +
    '<div class="spacer"></div><button class="btn small gold" onclick="renderBlunder()">Buka</button></div></div>';

  html += '<h2>Pembukaan</h2><div class="card">';
  html += '<div class="kv"><div>Baris dilatih</div><div class="n">' + linesDone + '/' + linesTotal + '</div></div>';
  html += '<div class="progbar" style="margin-top:8px"><span style="width:' + (linesTotal ? 100 * linesDone / linesTotal : 0) + '%"></span></div>';
  DATA.openings.forEach(function (o) {
    var d = 0; o.lines.forEach(function (l) { if (srs('ol:' + l.id).box >= 1) d++; });
    html += '<div class="kv" style="margin-top:8px"><div>' + esc(o.nama) + '</div><div class="n">' + d + '/' + o.lines.length + '</div></div>';
  });
  html += '</div>';

  html += '<h2>Teka-teki</h2><div class="card">';
  html += '<div class="kv"><div>Teka-teki dikuasai</div><div class="n">' + mastered + '/' + all.length + '</div></div>';
  CATS.forEach(function (cat) {
    var arr = DATA.puzzles.filter(function (p) { return p.cat === cat; });
    var d = arr.filter(function (p) { return srs('pz:' + p.id).box >= 1; }).length;
    html += '<div class="kv" style="margin-top:6px"><div>' + CATNAME[cat] + '</div><div class="n">' + d + '/' + arr.length + '</div></div>';
  });
  html += '</div>';

  html += '<h2>Lain-lain</h2><div class="card">';
  html += '<div class="kv"><div>✅ Jawapan betul</div><div class="n">' + S.stats.c + '</div>' +
    '<div>❌ Salah</div><div class="n">' + S.stats.w + '</div>';
  html += '</div>';
  html += '<p class="footer-text">Data kekal dalam peranti ini sahaja. Tiada akaun, tiada iklan.<br>Set semula kemajuan: ⚙ di penjuru atas.</p>';
  view.innerHTML = html;
}

/* ---------- mula ---------- */
window.addEventListener('load', function () {
  applyPrefs();
  header();
  setTab('home');
  if (!S.onboarded) onboarding();
  try {
    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
  } catch (e) {}
});

/* butang kembali Android / pelayar */
var backTab = 'home';
function armBack(tab) {
  backTab = tab;
  try { history.pushState({ s: 1 }, ''); } catch (e) {}
}
window.addEventListener('popstate', function () {
  var inS = !!session, inQ = !!queue;
  session = null; queue = null; sessionBar();
  setTab(inS ? 'home' : (inQ ? 'puz' : (backTab || 'home')));
});
