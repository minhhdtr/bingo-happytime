{
const $ = i => document.getElementById(i);
let PER = 20; // số mỗi chữ, lấy theo ván đang chơi nếu được
const LINES = [];
for (let i = 0; i < 5; i++) { LINES.push([0,1,2,3,4].map(j => i * 5 + j)); LINES.push([0,1,2,3,4].map(j => j * 5 + i)); }
LINES.push([0,6,12,18,24], [4,8,12,16,20]);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function makeCard() {
  const cells = Array(25).fill(0);
  for (let c = 0; c < 5; c++) shuffle(Array.from({ length: PER }, (_, i) => c * PER + i + 1)).slice(0, 5).forEach((n, r) => cells[r * 5 + c] = n);
  cells[12] = 0; return cells;
}
const letter = n => 'BINGO'[Math.floor((n - 1) / PER)];
function drawCard(el, cells, onTap) {
  el.replaceChildren(...'BINGO'.split('').map(ch => Object.assign(document.createElement('div'), { className: 'h', textContent: ch })),
    ...cells.map((n, i) => {
      const b = document.createElement(onTap ? 'button' : 'div'); b.className = 'c' + (n ? '' : ' free');
      if (onTap) b.type = 'button';
      if (n) { b.textContent = n; if (onTap) b.onclick = () => onTap(i, b); } else { b.innerHTML = '<i>⭐</i>Miễn phí'; if (onTap) b.disabled = true; }
      return b;
    }));
}

// Hình minh hoạ các kiểu thắng
for (const m of document.querySelectorAll('.mini')) {
  const on = new Set(m.dataset.line.split(',').map(Number));
  m.innerHTML = Array.from({ length: 25 }, (_, i) => `<i class="${on.has(i) ? 'y' : i === 12 ? 'f' : ''}"></i>`).join('');
}

// Vé mẫu (tĩnh) + bảng khoảng số
function ranges() {
  $('rangeRow').innerHTML = [0,1,2,3,4].map(c => `<td>${c * PER + 1}–${c * PER + PER}</td>`).join('');
  $('rangeNote').innerHTML = `Ván này quay số từ <b>1 đến ${PER * 5}</b>, mỗi chữ ${PER} số.`;
  drawCard($('sample'), makeCard());
}

// Vé chơi thử
let cells, called, marks, done;
function reset() {
  cells = makeCard(); called = []; marks = new Set(); done = false;
  drawCard($('tryCard'), cells, tap);
  $('tryCount').textContent = 'Chưa gọi số nào'; $('tryPast').replaceChildren(); $('tryMsg').textContent = '';
  $('tryCall').disabled = false; $('tryCall').innerHTML = '<small>Bấm để</small>Gọi số'; paint();
}
function tap(i, b) {
  if (done) return;
  const n = cells[i];
  if (marks.has(n)) marks.delete(n);
  else if (called.includes(n)) { marks.add(n); $('tryMsg').textContent = ''; }
  else { b.classList.remove('no'); void b.offsetWidth; b.classList.add('no'); $('tryMsg').textContent = `Số ${n} chưa được gọi đâu nhé!`; return; }
  paint();
}
const lineNow = () => LINES.find(l => l.every(i => !cells[i] || marks.has(cells[i])));
function paint() {
  const win = lineNow(), gold = new Set(win || []);
  [...$('tryCard').querySelectorAll('.c')].forEach((b, i) => { b.classList.toggle('on', !!cells[i] && marks.has(cells[i])); b.classList.toggle('win', gold.has(i)); });
  $('tryBingo').disabled = !win || done; $('tryBingo').classList.toggle('go', !!win && !done);
  // gợi ý nhẹ khi bạn bỏ sót số đã gọi
  const missed = cells.filter(n => n && called.includes(n) && !marks.has(n));
  if (!win && !done && missed.length && called.length > 3 && !$('tryMsg').textContent) $('tryMsg').textContent = `Gợi ý: vé bạn có số ${missed[0]} đã gọi rồi đó 👀`;
}
$('tryCall').onclick = () => {
  if (done) return;
  const left = Array.from({ length: PER * 5 }, (_, i) => i + 1).filter(n => !called.includes(n));
  if (!left.length) return;
  // Vé tập: 2/3 lượt gọi trúng số thuộc hàng đang gần kín nhất, khoảng 8 lượt là thắng (ván thật thì hoàn toàn ngẫu nhiên)
  const best = LINES.map(l => l.map(i => cells[i]).filter(x => x && !called.includes(x))).filter(l => l.length).sort((a, b) => a.length - b.length)[0] || [];
  const pool = best.length && Math.random() < .67 ? best : left;
  const n = pool[Math.floor(Math.random() * pool.length)]; called.push(n);
  $('tryCall').innerHTML = `<small>${letter(n)}</small>${n}`; $('tryCall').classList.remove('pop'); void $('tryCall').offsetWidth; $('tryCall').classList.add('pop');
  $('tryCount').textContent = `Đã gọi ${called.length} số`;
  $('tryPast').innerHTML = called.slice().reverse().slice(0, 8).map(x => `<span>${x}</span>`).join('');
  $('tryMsg').textContent = cells.includes(n) ? `Có số ${n} trên vé! Chạm vào ô đó đi 👆` : '';
  if (navigator.vibrate) try { navigator.vibrate(60); } catch {}
  paint();
};
$('tryBingo').onclick = () => {
  if (!lineNow()) return;
  done = true; $('tryCall').disabled = true;
  $('tryMsg').textContent = `🎉 BINGO! Bạn thắng sau ${called.length} số. Ván thật cũng bấm y như vậy đó!`;
  paint(); confetti();
};
$('tryReset').onclick = reset;

function confetti() {
  const c = Object.assign(document.createElement('canvas'), { className: 'burst' }); document.body.append(c);
  const x = c.getContext('2d'), W = c.width = innerWidth, H = c.height = innerHeight, col = ['#f6bd3b', '#b81d2e', '#17603f', '#49a874', '#ffd257'];
  const ps = Array.from({ length: 140 }, (_, i) => ({ x: W / 2, y: H * .55, vx: (Math.random() - .5) * 18, vy: -(8 + Math.random() * 14), s: 5 + Math.random() * 7, r: Math.random() * 6, c: col[i % col.length] }));
  const end = performance.now() + 2600;
  (function f(now) {
    x.clearRect(0, 0, W, H);
    for (const p of ps) { p.vy += .4; p.x += p.vx; p.y += p.vy; p.r += .15; x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.c; x.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); x.restore(); }
    now < end ? requestAnimationFrame(f) : c.remove();
  })(performance.now());
}

ranges(); reset();
// Lấy thiết lập của ván đang chơi (số mỗi chữ, số giải); lỗi mạng thì giữ mặc định
fetch('/api/state').then(r => r.json()).then(s => {
  if (s.prizes) $('prizeN').textContent = s.prizes;
  if (s.total) $('totalN').textContent = s.total;
  const per = s.round ? s.per || 15 : PER; // ván cũ chưa có thiết lập thì là 15 số
  if (per !== PER) { PER = per; ranges(); reset(); }
}).catch(() => {});
}
