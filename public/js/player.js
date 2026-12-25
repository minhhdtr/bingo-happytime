{
const $ = i => document.getElementById(i);
const LOGO = { EasyInvoice: '/img/easyinvoice.svg', EasyDocs: '/img/easydocs.svg' };
const STAR = '<svg aria-hidden="true" viewBox="0 0 44 44"><path d="M22 2L28 15.5L42.5 17L31.5 27L34.7 41.5L22 34L9.3 41.5L12.5 27L1.500 17L16 15.500Z" fill="#ffd257"/></svg>Miễn phí';
const mem = { get(k) { try { return localStorage.getItem(k) } catch { return this[k] || null } }, set(k, v) { this[k] = v; try { localStorage.setItem(k, v) } catch {} }, del(k) { delete this[k]; try { localStorage.removeItem(k) } catch {} } };
const LINES = [];
for (let i = 0; i < 5; i++) { LINES.push([0,1,2,3,4].map(j => i * 5 + j)); LINES.push([0,1,2,3,4].map(j => j * 5 + i)); }
LINES.push([0,6,12,18,24], [4,8,12,16,20]);

let id = mem.get('bingo-id'), me = null, st = null, marks = new Set(), claimed = false, ctl = null, lastWin = 0;

async function call(path, body, signal) {
  const r = await fetch('/api/' + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal } : { signal });
  const d = await r.json().catch(() => ({ error: 'Máy chủ chưa phản hồi.' }));
  if (!r.ok) throw Object.assign(new Error(d.error), { status: r.status });
  return d;
}
const say = t => { $('msg').textContent = t || '' };
const show = v => { for (const s of ['join', 'play', 'wait', 'lobby']) $(s).hidden = s !== v; $('leave').hidden = v === 'join'; };
const pad2 = n => String(n).padStart(2, '0');
function toJoin(note) {
  id = null; me = null; claimed = false; mem.del('bingo-id');
  $('name').value = mem.get('bingo-name') || $('name').value;
  const t = document.querySelector(`[name=team][value="${mem.get('bingo-team')}"]`); if (t) t.checked = true;
  $('jmsg').textContent = note || ''; $('jmsg').hidden = !note;
  brand(); show('join'); sleepOk();
}
function brand(team) { $('hteam').textContent = team ? `- ${team} -` : '- Bingo Giáng Sinh -'; $('hlogo').setAttribute('href', LOGO[team] || LOGO.EasyInvoice); $('htag').style.display = team ? '' : 'none'; }
const letter = n => 'BINGO'[Math.floor((n - 1) / ((st && st.per) || 15))];

async function loadMe() {
  try { me = await call('me?id=' + id); }
  catch (e) { if (e.status === 404) { toJoin(st && st.status === 'lobby' ? 'Ván mới sắp bắt đầu, bạn bấm Nhận vé để vào lại nhé.' : 'Vé cũ không còn, bạn nhận vé mới nhé.'); return; } throw e; }
  brand(me.team); awake();
  $('me').textContent = me.name; $('no').textContent = 'Vé số ' + pad2(me.no);
  claimed = me.rank > 0;
  if (me.wait) return show('wait');
  try { marks = new Set(JSON.parse(mem.get(`bingo-${id}-${me.round}`) || '[]')); } catch { marks = new Set(); }
  $('grid').replaceChildren(...me.cells.map((n, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'cell' + (n ? '' : ' free');
    if (n) { b.textContent = n; b.onclick = () => tap(i); if (n > 99) b.classList.add('n3'); } else { b.innerHTML = STAR; b.disabled = true; }
    return b;
  }));
  show(st && st.status === 'lobby' ? 'lobby' : 'play');
}
function paintLobby() {
  const list = st.lobby || [];
  $('lrule').textContent = st.pattern === 'full' ? 'Luật ván này: kín cả vé' : 'Luật ván này: kín 1 hàng ngang, dọc hoặc chéo';
  $('lcount').textContent = `${list.length} người đang chờ`;
  $('lobbyList').replaceChildren(...list.map(p => {
    const li = document.createElement('li');
    li.textContent = `${pad2(p.no)} · ${p.name}`; li.title = p.team;
    if (me && p.no === me.no) li.className = 'me';
    return li;
  }));
}
function tap(i) {
  if (claimed) return;
  const n = me.cells[i], b = $('grid').children[i];
  if (marks.has(n)) marks.delete(n);
  else if (st.drawn.includes(n)) { marks.add(n); say(''); }
  else { b.classList.remove('no'); void b.offsetWidth; b.classList.add('no'); say(`Số ${n} chưa được gọi`); return; }
  mem.set(`bingo-${id}-${me.round}`, JSON.stringify([...marks]));
  paint();
}
function paint() {
  if (!me || me.wait || !st) return;
  if (st.status === 'lobby') { show('lobby'); return paintLobby(); }
  if (!$('lobby').hidden) show('play');
  const on = i => !me.cells[i] || marks.has(me.cells[i]);
  const full = me.cells.every((_, i) => on(i));
  const line = LINES.filter(l => l.every(on));
  const ok = st.pattern === 'full' ? full : line.length > 0;
  const gold = new Set(st.pattern === 'full' ? (full ? me.cells.keys() : []) : line.flat());
  [...$('grid').children].forEach((b, i) => {
    b.classList.toggle('on', !!me.cells[i] && marks.has(me.cells[i]));
    b.classList.toggle('win', gold.has(i));
    if (me.cells[i]) b.setAttribute('aria-pressed', marks.has(me.cells[i]));
  });
  const d = st.drawn, n = d[d.length - 1];
  if ($('now').dataset.n !== String(n || '')) {
    const had = 'n' in $('now').dataset; // lần vẽ đầu tiên thì không rung
    $('now').dataset.n = n || '';
    if (had && n && navigator.vibrate) try { navigator.vibrate(claimed ? 80 : [120, 60, 120]); } catch {}
    $('now').innerHTML = n ? `<small>${letter(n)}</small>${n}` : '<small>Chờ<br>quay</small>'; $('now').classList.toggle('n3', n > 99);
    $('now').classList.remove('pop'); void $('now').offsetWidth; if (n) $('now').classList.add('pop');
    if (n) say('');
  }
  $('rule').textContent = !d.length ? (st.pattern === 'full' ? 'Luật ván này: kín cả vé' : 'Luật ván này: kín 1 hàng ngang, dọc hoặc chéo') : `Đã gọi ${d.length} số, các số trước:`;
  $('past').innerHTML = d.slice(0, -1).reverse().slice(0, 7).map(x => `<b>${x}</b>`).join('');
  const over = st.status === 'ended' && !claimed;
  const champ = !!me.champ && !claimed; // đã có quà ở ván trước: vẫn chơi cho vui nhưng không thắng nữa
  $('bingo').disabled = claimed || !ok || champ;
  $('bingo').classList.toggle('go', ok && !claimed && !champ);
  $('bingo').textContent = claimed ? 'Bạn đã Bingo!' : champ ? (ok ? 'Kín hàng rồi! Nhưng bạn đã có quà 🎁' : 'Bạn đã có quà rồi 🎁') : over && !ok ? 'Ván đã đủ người thắng' : 'BINGO!';
  $('wins').replaceChildren(...st.winners.map((w, i) => {
    const li = document.createElement('li'), b = document.createElement('b'), s = document.createElement('span');
    b.textContent = i + 1; s.textContent = `${w.name} (vé ${String(w.no).padStart(2, '0')}, sau ${w.n} số)`; li.append(b, s); return li;
  }));
  if (st.winners.length > lastWin && lastWin >= 0 && !claimed) say(`${st.winners[st.winners.length - 1].name} vừa Bingo!`);
  lastWin = st.winners.length;
}
$('bingo').onclick = async () => {
  $('bingo').disabled = true;
  try {
    const r = await call('claim', { id, round: me.round });
    claimed = true; $('wontext').textContent = `Chúc mừng ${me.name}! Bạn là người Bingo thứ ${r.rank}.`; $('won').showModal();
  } catch (e) { say(e.message || 'Mất mạng, bạn bấm lại nhé.'); }
  paint();
};
$('ok').onclick = () => $('won').close();
{ // Rời phòng: bấm 2 lần để chắc chắn
  let armed = 0;
  $('leave').onclick = async () => {
    if (!armed) { $('leave').textContent = 'Bấm lần nữa để rời phòng'; $('leave').classList.add('armed'); armed = setTimeout(reset, 3000); return; }
    reset(); $('leave').disabled = true;
    try { await call('leave', { id }); toJoin('Bạn đã rời phòng. Muốn chơi lại thì bấm Nhận vé nhé.'); scrollTo(0, 0); }
    catch (e) { $('leave').textContent = 'Mất mạng, bấm lại nhé'; setTimeout(reset, 2500); }
    $('leave').disabled = false;
  };
  function reset() { clearTimeout(armed); armed = 0; $('leave').textContent = 'Rời phòng'; $('leave').classList.remove('armed'); }
}
$('join').onsubmit = async e => {
  e.preventDefault(); $('enter').disabled = true;
  try {
    const r = await call('join', { name: $('name').value, team: document.querySelector('[name=team]:checked').value });
    id = r.id; mem.set('bingo-id', id); mem.set('bingo-name', $('name').value.trim()); mem.set('bingo-team', document.querySelector('[name=team]:checked').value);
    $('jmsg').hidden = true; await loadMe(); paint(); if (document.activeElement) document.activeElement.blur(); scrollTo(0, 0);
  } catch (er) {
    if (er.status) { $('jmsg').textContent = er.message; $('jmsg').hidden = false; if (er.status === 409) { $('name').focus(); $('name').select(); } }
    else { $('enter').textContent = 'Mất mạng, bấm lại nhé'; setTimeout(() => $('enter').textContent = 'Nhận vé', 2500); }
  }
  $('enter').disabled = false;
};
const pause = ms => new Promise(r => setTimeout(r, ms));
async function loop() {
  for (;;) {
    if (document.hidden) { await pause(500); continue; }
    try {
      ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 28000);
      const s = await call('state' + (st ? '?key=' + st.key : ''), null, ctl.signal); clearTimeout(t);
      const first = !st, moved = !st || s.key !== st.key; st = s; $('off').hidden = true;
      if (first) lastWin = st.winners.length;
      if (id && (!me || me.round !== st.round)) { lastWin = st.winners.length; if ($('won').open) $('won').close(); say(''); await loadMe(); }
      else if (id && moved && st.status === 'lobby' && me && !me.wait && st.lobby && !st.lobby.some(p => p.no === me.no)) await loadMe(); // bị mời ra khi đang chờ
      else if (id && moved && st.drawn.length === 0 && st.status !== 'lobby') await loadMe(); // phát hiện vé bị xoá
      paint();
    } catch (e) { if (!document.hidden) { $('off').hidden = false; await pause(1500 + Math.random() * 1500); } }
  }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) ctl?.abort(); else awake(); });
// Giữ màn hình sáng khi đã có vé (trình duyệt tự nhả khi chuyển tab/khoá máy, quay lại thì xin lại)
let lock = null;
async function awake() {
  if (!id || document.hidden || !navigator.wakeLock || (lock && !lock.released)) return;
  try { lock = await navigator.wakeLock.request('screen'); } catch {}
}
function sleepOk() { if (lock && !lock.released) lock.release().catch(() => {}); lock = null; }
document.addEventListener('pointerdown', awake, { passive: true }); // một số máy chỉ cho xin sau khi người dùng chạm
if (!id) toJoin(); else brand();
loop();
}
