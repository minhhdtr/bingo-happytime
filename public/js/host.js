{
const $ = i => document.getElementById(i);
const mem = { get(k) { try { return sessionStorage.getItem(k) } catch { return null } }, set(k, v) { try { v ? sessionStorage.setItem(k, v) : sessionStorage.removeItem(k) } catch {} } };
let key = mem.get('bingo-host'), st = null, busy = false, timer = null, voice = true, shown = 0;
let per = 0;
const letter = n => 'BINGO'[Math.floor((n - 1) / per)];
const pause = ms => new Promise(r => setTimeout(r, ms));
async function call(path, body, signal) {
  const r = await fetch('/api/' + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(key ? { 'x-key': key } : {}) }, body: body && JSON.stringify(body), signal });
  const d = await r.json().catch(() => ({ error: 'Máy chủ chưa phản hồi.' }));
  if (!r.ok) throw Object.assign(new Error(d.error), { status: r.status });
  return d;
}
const err = t => { $('err').textContent = t || '' };

async function start() {
  if (key) { $('login').hidden = true; $('room').hidden = false; loop(); return; }
  $('room').hidden = true; $('login').hidden = false;
  try { const s = await call('host/status'); $('hint').textContent = s.hasPin ? 'Nhập mật khẩu để vào bàn quay số.' : 'Lần đầu mở: đặt mật khẩu của bạn, từ 6 ký tự.'; } catch (e) { $('hint').textContent = e.message; }
  $('pin').focus();
}
$('login').onsubmit = async e => {
  e.preventDefault(); $('lerr').textContent = '';
  try { key = (await call('host/login', { pin: $('pin').value })).key; mem.set('bingo-host', key); start(); }
  catch (er) { $('lerr').textContent = er.message; }
};

function board(k) {
  if (k === per) return; per = k;
  $('board').style.setProperty('--k', k);
  $('board').innerHTML = [0,1,2,3,4].map(r => `<div class="row"><b>${'BINGO'[r]}</b>${Array.from({ length: k }, (_, i) => `<span id="n${r * k + i + 1}">${r * k + i + 1}</span>`).join('')}</div>`).join('');
}
board(15);
$('link').textContent = location.host; $('hlink').textContent = location.host + '/huong-dan';
try { const q = qrcode(0, 'M'); q.addData(location.origin + '/'); q.make(); $('qr').innerHTML = q.createSvgTag({ cellSize: 6, margin: 0, scalable: true }); } catch {}

function ball(n) {
  $('ball').classList.toggle('wait', !n); $('let').textContent = n ? letter(n) : ''; $('num').textContent = n || 'Sẵn sàng'; shown = n || 0;
}
function paint(force) {
  if (!st) return;
  const d = st.drawn;
  board(st.per || 15);
  if (busy && !force) return paintSide();
  for (let i = 1; i <= per * 5; i++) $('n' + i).className = d[d.length - 1] === i ? 'last' : d.includes(i) ? 'on' : '';
  if (shown !== (d[d.length - 1] || 0)) ball(d[d.length - 1]);
  $('past').innerHTML = d.length > 1 ? '<span>Vừa gọi</span>' + d.slice(-7, -1).reverse().map(n => `<b>${letter(n)} ${n}</b>`).join('') : '';
  paintSide();
}
function paintSide() {
  const over = st.status === 'ended';
  if (over) stopAuto();
  const lobby = st.status === 'lobby', waiting = st.players.filter(p => p.f <= st.round).length;
  if (lobby) stopAuto();
  const given = (st.past || []).length + st.winners.length, total = st.total || 4;
  $('draw').disabled = busy || (lobby && !waiting); $('draw').textContent = over ? '▶ Ván tiếp theo' : lobby ? (waiting ? `Bắt đầu ván (${waiting} người)` : 'Chờ người vào...') : 'Quay số';
  $('draw').classList.toggle('start', lobby); $('draw').classList.toggle('next', over);
  $('nextb').disabled = busy || lobby; $('auto').disabled = lobby || over;
  $('wt').innerHTML = ''; $('wt').append(Object.assign(document.createElement('span'), { id: 'prize', textContent: over || given >= total ? `Đã trao ${given}/${total} giải` : `Giải ${Math.min(given + 1, total)}/${total}` }),
    `Ván này: ${st.winners.length}/${st.prizes} người thắng, ${st.pattern === 'full' ? 'kín cả vé' : 'kín 1 hàng'}, đã gọi ${st.drawn.length}/${per * 5} số`);
  const past = st.past || []; $('champs').hidden = !past.length;
  $('champList').replaceChildren(...past.map((w, i) => {
    const li = document.createElement('li'), b = document.createElement('b'), s = document.createElement('span'), m = document.createElement('small');
    b.textContent = i + 1; s.textContent = w.name; m.textContent = w.team; li.append(b, s, m); return li;
  }));
  $('winners').replaceChildren(...st.winners.map((w, i) => {
    const li = document.createElement('li'), b = document.createElement('b'), t = document.createElement('div'), s = document.createElement('strong'), m = document.createElement('small');
    const tie = st.winners.some((x, j) => j !== i && x.n === w.n);
    b.textContent = i + 1; s.textContent = w.name; m.textContent = `Vé ${String(w.no).padStart(2, '0')}, ${w.team}, sau ${w.n} số${tie ? ' (cùng lượt)' : ''}`; t.append(s, m); li.append(b, t); return li;
  }));
  $('pt').textContent = lobby ? `Phòng chờ: ${waiting} người` : `${st.players.length} người đã vào`;
  $('people').replaceChildren(...st.players.map(p => {
    const b = document.createElement('button'); b.type = 'button'; b.title = 'Bấm 2 lần để mời ra';
    b.textContent = `${String(p.no).padStart(2, '0')} ${p.name}${p.f > st.round ? ' (chờ ván sau)' : ''}`;
    twice(b, 'Mời ra?', () => act('kick', { no: p.no })); return b;
  }));
}
function twice(b, ask, fn) {
  let armed = 0, old = b.textContent;
  b.addEventListener('click', e => {
    e.preventDefault();
    if (armed) { clearTimeout(armed); armed = 0; b.textContent = old; fn(); return; }
    old = b.textContent; b.textContent = ask; armed = setTimeout(() => { armed = 0; b.textContent = old; }, 3000);
  });
}
async function act(a, body = {}) { err(''); try { return await call('host/' + a, body); } catch (e) { if (e.status === 401) return logout(); err(e.message || 'Mất mạng, thử lại nhé.'); } }
function logout() { key = null; mem.set('bingo-host', ''); stopAuto(); start(); }

function speak(n) {
  if (!voice || !window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(`Số ${n}`); u.lang = 'vi-VN';
  const v = speechSynthesis.getVoices().find(x => x.lang.replace('_', '-').startsWith('vi')); if (v) u.voice = v;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}
async function begin() {
  busy = true; $('draw').disabled = true;
  const r = await act('start');
  busy = false; if (r) st = { ...st, status: 'playing' }; paint(true);
}
async function nextRound() {
  if (busy) return; stopAuto(); busy = true; $('draw').disabled = true;
  await partyDone; const r = await act('next'); busy = false;
  if (r) { $('set').open = false; ball(0); } paint(true);
}
async function draw() {
  if (busy || !st) return;
  if (st.status === 'ended') return nextRound();
  if (st.status === 'lobby') return begin();
  busy = true; $('draw').disabled = true;
  await partyDone;
  const roll = setInterval(() => ball(1 + Math.floor(Math.random() * per * 5)), 70); $('ball').classList.add('roll');
  const [r] = await Promise.all([act('draw', { count: st.drawn.length }), pause(1300)]);
  clearInterval(roll); $('ball').classList.remove('roll'); busy = false; shown = -1;
  if (r) { if (!st.drawn.includes(r.n)) st.drawn = [...st.drawn, r.n]; paint(true); speak(r.n); } else { stopAuto(); paint(true); }
}
$('draw').onclick = draw;
// Phím Space chỉ quay số / bắt đầu ván, không tự sang ván mới (tránh lỡ tay lúc đang trao quà)
document.addEventListener('keydown', e => { if (e.code === 'Space' && key && st && st.status !== 'ended' && !/INPUT|SELECT|BUTTON|SUMMARY/.test(e.target.tagName)) { e.preventDefault(); draw(); } });
function stopAuto() { clearInterval(timer); timer = null; $('auto').setAttribute('aria-pressed', false); $('auto').textContent = 'Tự quay'; }
$('auto').onclick = () => {
  if (timer) return stopAuto();
  const s = Math.min(90, Math.max(4, +$('sec').value || 10)); $('sec').value = s;
  timer = setInterval(() => { if (st && st.status === 'playing') draw(); }, s * 1000); // tự quay không bao giờ tự sang ván $('auto').setAttribute('aria-pressed', true); $('auto').textContent = 'Dừng tự quay'; draw();
};
$('voice').onclick = () => { voice = !voice; $('voice').setAttribute('aria-pressed', voice); };
$('newf').onsubmit = e => e.preventDefault();
twice($('newb'), 'Bấm lần nữa để bắt đầu', async () => { stopAuto(); if (await act('new', { pattern: $('pat').value, prizes: $('prz').value, total: $('tot').value, per: $('per').value })) $('set').open = false; });
$('more').onclick = () => act('more');
twice($('nextb'), 'Bấm lần nữa: sang ván tiếp theo', nextRound);
twice($('clear'), 'Bấm lần nữa để xoá hết', () => act('clear'));

// ===== Màn ăn mừng: nháy sáng, pháo giấy, nhạc và giọng đọc, khoảng 5 giây =====
let seen = null, partyDone = Promise.resolve();
function cheer() {
  const w = st.winners;
  if (!seen || seen.round !== st.round || w.length < seen.n) { seen = { round: st.round, n: w.length }; return; } // mở trang hoặc ván mới: không ăn mừng lại người cũ
  if (w.length === seen.n) return;
  const fresh = w.slice(seen.n); seen.n = w.length;
  party(fresh);
}
// Mỗi đợt người thắng là 1 màn khoảng 5 giây; nhiều đợt thì lần lượt. Quay số chờ màn ăn mừng xong.
function party(list) { partyDone = partyDone.then(() => showParty(list)); }
function showParty(list) {
  return new Promise(done => {
    $('pnames').replaceChildren(...list.map(x => Object.assign(document.createElement('div'), { textContent: x.name })));
    const teams = [...new Set(list.map(x => x.team))].join(' · ');
    const ranks = list.map(x => st.winners.findIndex(y => y.no === x.no) + 1).filter(Boolean);
    $('pinfo').textContent = `${teams} · ${ranks.length > 1 ? 'giải ' + ranks.join(', ') : 'người thắng thứ ' + ranks[0]} · sau ${list[0].n} số`;
    $('party').hidden = false; $('party').style.animation = 'none'; void $('party').offsetWidth; $('party').style.animation = '';
    fanfare(); confetti(4600);
    if (voice && window.speechSynthesis) {
      const names = list.map(x => x.name);
      const u = new SpeechSynthesisUtterance('Chúc mừng ' + (names.length > 1 ? names.slice(0, -1).join(', ') + ' và ' + names.at(-1) : names[0]) + '!');
      u.lang = 'vi-VN'; u.rate = 1.05;
      const v = speechSynthesis.getVoices().find(x => x.lang.replace('_', '-').startsWith('vi')); if (v) u.voice = v;
      speechSynthesis.cancel(); setTimeout(() => speechSynthesis.speak(u), 600);
    }
    const finish = () => { clearTimeout(t); $('party').hidden = true; $('party').onclick = null; setTimeout(done, 300); };
    const t = setTimeout(finish, 5000); $('party').onclick = finish;
  });
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('party').hidden) $('party').click(); });
let audio = null;
function fanfare() { // vài nốt kèn vui bằng Web Audio, không cần file âm thanh
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume();
    const t0 = audio.currentTime + .05;
    [[523, 0, .12], [659, .12, .12], [784, .24, .12], [1047, .36, .5], [784, .62, .12], [1047, .74, .7]].forEach(([f, at, len]) => {
      for (const [type, vol] of [['square', .05], ['triangle', .09]]) {
        const o = audio.createOscillator(), g = audio.createGain(); o.type = type; o.frequency.value = f;
        g.gain.setValueAtTime(0, t0 + at); g.gain.linearRampToValueAtTime(vol, t0 + at + .02); g.gain.exponentialRampToValueAtTime(.0001, t0 + at + len);
        o.connect(g).connect(audio.destination); o.start(t0 + at); o.stop(t0 + at + len + .05);
      }
    });
  } catch {}
}
function confetti(ms) {
  const c = $('confetti'), x = c.getContext('2d'), W = c.width = innerWidth, H = c.height = innerHeight;
  const col = ['#f6bd3b', '#ffffff', '#17603f', '#49a874', '#ffd257', '#e8762a'];
  const ps = Array.from({ length: 260 }, (_, i) => ({ x: i % 2 ? -20 : W + 20, y: H * (.35 + Math.random() * .5), vx: (i % 2 ? 1 : -1) * (6 + Math.random() * 12), vy: -(10 + Math.random() * 16), s: 6 + Math.random() * 9, r: Math.random() * 6, vr: (Math.random() - .5) * .4, c: col[i % col.length] }));
  const end = performance.now() + ms;
  (function f(now) {
    x.clearRect(0, 0, W, H);
    for (const p of ps) { p.vy += .35; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.r += p.vr; x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.c; x.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); x.restore(); }
    if (now < end && !$('party').hidden) requestAnimationFrame(f); else x.clearRect(0, 0, W, H);
  })(performance.now());
}
document.addEventListener('pointerdown', () => { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch {} }, { once: true }); // trình duyệt chỉ cho phát tiếng sau lần bấm đầu

let running = false;
async function loop() {
  if (running) return; running = true;
  while (key) {
    try {
      const c = new AbortController(), t = setTimeout(() => c.abort(), 28000);
      const s = await call('state' + (st ? '?key=' + st.key : ''), null, c.signal); clearTimeout(t);
      if (!(st && s.round === st.round && s.drawn.length < st.drawn.length)) st = s; else st = { ...st, key: s.key };
      cheer();
      if (/^Mất kết nối/.test($('err').textContent)) err(''); paint();
    } catch (e) { if (e.status === 401) { logout(); break; } err('Mất kết nối, đang thử lại...'); await pause(2000); }
  }
  running = false;
}
start();
}
