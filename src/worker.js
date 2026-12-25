// Bingo HappyTime - Cloudflare Worker + D1 (tên binding: DB)
// Giao diện nằm trong thư mục public/ (Cloudflare phục vụ thẳng), file này chỉ xử lý /api/*
const LETTERS = 'BINGO';
const TEAMS = ['EasyInvoice', 'EasyDocs'];
const LATE_LIMIT = 5; // đã gọi quá số này thì người mới vào phải chờ ván sau
const PERS = [15, 20, 25, 30]; // số lượng số cho mỗi chữ B-I-N-G-O
const perOf = g => g.per || 15; // ván cũ chưa có per thì là 15

const json = (o, status = 200) => new Response(JSON.stringify(o), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
});
const fail = (msg, status = 400) => json({ error: msg }, status);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha = async s => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
const rid = () => hex(crypto.getRandomValues(new Uint8Array(16)));

function randInt(n) { // ngẫu nhiên đều, không lệch
  const max = Math.floor(2 ** 32 / n) * n, a = new Uint32Array(1);
  do crypto.getRandomValues(a); while (a[0] >= max);
  return a[0] % n;
}

let ready = false;
async function setup(db) {
  if (ready) return;
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS game (id INTEGER PRIMARY KEY, ver INTEGER NOT NULL, pver INTEGER NOT NULL, data TEXT NOT NULL, seed TEXT NOT NULL, pin TEXT, token TEXT)'),
    db.prepare('CREATE TABLE IF NOT EXISTS players (no INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, team TEXT NOT NULL, from_round INTEGER NOT NULL)'),
    db.prepare('INSERT OR IGNORE INTO game (id, ver, pver, data, seed) VALUES (1, 1, 1, ?, ?)')
      .bind(JSON.stringify({ round: 1, status: 'lobby', pattern: 'line', prizes: 5, drawn: [], winners: [] }), rid())
  ]);
  ready = true;
}

let cache = null;
async function read(db, maxAge = 0) {
  if (cache && Date.now() - cache.at < maxAge) return cache;
  const r = await db.prepare('SELECT ver, pver, data, seed, pin, token FROM game WHERE id = 1').first();
  return (cache = { ...r, g: JSON.parse(r.data), at: Date.now() });
}

// Sửa trạng thái ván: nếu có người khác vừa sửa thì đọc lại và thử lại
async function change(db, fn) {
  for (let i = 0; i < 12; i++) {
    const s = await read(db);
    const g = JSON.parse(s.data);
    const out = fn(g, s);
    if (out && out.error) return out;
    const r = await db.prepare('UPDATE game SET data = ?, ver = ver + 1 WHERE id = 1 AND ver = ?').bind(JSON.stringify(g), s.ver).run();
    if (r.meta.changes === 1) { cache = null; return out || {}; }
    await sleep(15 + randInt(60));
  }
  return { error: 'Máy chủ đang bận, bạn thử lại nhé.' };
}

// Vé được tính ra từ mã người chơi + số ván, nên mỗi ván tự có vé mới
async function card(seed, id, round, per = 15) {
  const d = new DataView(await sha(`${seed}|${id}|${round}`));
  let [a, b, c, e] = [0, 4, 8, 12].map(i => d.getUint32(i));
  const rnd = () => { // sfc32
    const t = (a + b | 0) + e | 0; e = e + 1 | 0; a = b ^ b >>> 9; b = c + (c << 3) | 0;
    c = (c << 21 | c >>> 11) + t | 0; return (t >>> 0) / 2 ** 32;
  };
  for (let i = 0; i < 12; i++) rnd();
  const cells = Array(25).fill(0);
  for (let col = 0; col < 5; col++) {
    const pool = Array.from({ length: per }, (_, i) => col * per + i + 1);
    for (let row = 0; row < 5; row++) cells[row * 5 + col] = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
  }
  cells[12] = 0; // ô miễn phí
  return cells;
}

const LINES = [];
for (let i = 0; i < 5; i++) {
  LINES.push([0, 1, 2, 3, 4].map(j => i * 5 + j));
  LINES.push([0, 1, 2, 3, 4].map(j => j * 5 + i));
}
LINES.push([0, 6, 12, 18, 24], [4, 8, 12, 16, 20]);

function wins(cells, drawn, pattern) {
  const has = new Set(drawn); has.add(0);
  return pattern === 'full' ? cells.every(n => has.has(n)) : LINES.some(l => l.every(i => has.has(cells[i])));
}

// So tên không phân biệt hoa thường, khoảng trắng và cách gõ dấu (dựng sẵn hay tổ hợp)
const nameKey = n => n.normalize('NFC').toLocaleLowerCase('vi').replace(/\s+/g, ' ').trim();

const strip = list => (list || []).map(({ id, ...w }) => w);
const view = (s, extra) => ({ key: s.ver + '', ...s.g, winners: strip(s.g.winners), past: strip(s.g.past), total: s.g.total || 4, ...extra });

let tries = [];
async function api(req, env, path) {
  const db = env.DB;
  if (!db) return fail('Chưa gắn cơ sở dữ liệu D1 với tên biến DB.', 500);
  await setup(db);
  const url = new URL(req.url);
  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};

  if (path === 'state') {
    const hostKey = req.headers.get('x-key');
    const known = url.searchParams.get('key');
    let s = await read(db, 600);
    if (hostKey && hostKey !== s.token) { s = await read(db); if (hostKey !== s.token) return fail('Hết phiên, đăng nhập lại.', 401); }
    // Host luôn theo dõi danh sách người chơi; người chơi chỉ cần khi đang ở phòng chờ
    const keyOf = x => hostKey || x.g.status === 'lobby' ? x.ver + '.' + x.pver : x.ver + '';
    // Giữ kết nối tối đa 20 giây, có thay đổi là trả lời ngay
    for (let i = 0; known && known === keyOf(s) && i < 20; i++) { await sleep(1000); s = await read(db, 600); }
    if (!hostKey) {
      if (s.g.status !== 'lobby') return json(view(s));
      const { results } = await db.prepare('SELECT no, name, team FROM players WHERE from_round <= ? ORDER BY no').bind(s.g.round).all();
      return json(view(s, { key: keyOf(s), lobby: results }));
    }
    const { results } = await db.prepare('SELECT no, name, team, from_round AS f FROM players ORDER BY no').all();
    return json(view(s, { key: keyOf(s), players: results }));
  }

  if (path === 'join' && req.method === 'POST') {
    const name = String(body.name || '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) return fail('Bạn nhập tên giúp mình nhé.');
    const team = TEAMS.includes(body.team) ? body.team : TEAMS[0];
    const s = await read(db);
    const late = s.g.status === 'ended' || s.g.drawn.length > LATE_LIMIT;
    const id = rid();
    const { results: taken } = await db.prepare('SELECT name FROM players').all();
    if (taken.length >= 500) return fail('Phòng đã đủ người.');
    const key = nameKey(name);
    if (taken.some(p => nameKey(p.name) === key)) return fail(`Tên "${name}" đã có người dùng. Bạn thêm họ hoặc phòng ban cho khác nhé. Nếu đó là bạn (đổi máy, mất vé), nhờ host mời vé cũ ra.`, 409);
    // INSERT có điều kiện để 2 người bấm cùng lúc với cùng một tên cũng không lọt
    const [ins] = await db.batch([
      db.prepare('INSERT INTO players (id, name, team, from_round) SELECT ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM players WHERE name = ?)').bind(id, name, team, s.g.round + (late ? 1 : 0), name),
      db.prepare('UPDATE game SET pver = pver + 1 WHERE id = 1')
    ]);
    if (!ins.meta.changes) return fail(`Tên "${name}" vừa có người dùng, bạn chọn tên khác nhé.`, 409);
    cache = null;
    return json({ id });
  }

  if (path === 'me') {
    const p = await db.prepare('SELECT * FROM players WHERE id = ?').bind(url.searchParams.get('id') || '').first();
    if (!p) return fail('Không tìm thấy vé.', 404);
    const s = await read(db);
    const wait = p.from_round > s.g.round;
    const at = s.g.winners.findIndex(w => w.id === p.id);
    const champ = (s.g.past || []).some(w => w.id === p.id);
    return json({ no: p.no, name: p.name, team: p.team, round: s.g.round, wait, rank: at + 1, champ, cells: wait ? null : await card(s.seed, p.id, s.g.round, perOf(s.g)) });
  }

  if (path === 'leave' && req.method === 'POST') {
    const id = String(body.id || '');
    if (id) await db.batch([
      db.prepare('DELETE FROM players WHERE id = ?').bind(id),
      db.prepare('UPDATE game SET pver = pver + 1 WHERE id = 1')
    ]);
    cache = null;
    return json({});
  }

  if (path === 'claim' && req.method === 'POST') {
    const p = await db.prepare('SELECT * FROM players WHERE id = ?').bind(String(body.id || '')).first();
    if (!p) return fail('Không tìm thấy vé.', 404);
    const s0 = await read(db);
    if (body.round !== s0.g.round) return fail('Ván này đã kết thúc.');
    const cells = await card(s0.seed, p.id, s0.g.round, perOf(s0.g));
    const out = await change(db, g => {
      if (g.round !== body.round || p.from_round > g.round) return { error: 'Ván này đã kết thúc.' };
      const old = g.winners.findIndex(w => w.id === p.id);
      if (old >= 0) return { error: `Bạn đã Bingo rồi, đứng thứ ${old + 1}.` };
      if ((g.past || []).some(w => w.id === p.id)) return { error: 'Bạn đã có quà ở ván trước rồi 🎁, nhường cơ hội cho người khác nhé!' };
      if (!wins(cells, g.drawn, g.pattern)) return { error: 'Chưa đủ hàng đâu, bạn dò lại nhé.' };
      const last = g.winners[g.winners.length - 1];
      // Hết giải vẫn nhận người Bingo cùng lượt gọi với người thắng cuối
      if (g.winners.length >= g.prizes && last && last.n !== g.drawn.length) return { error: 'Tiếc quá, đã đủ người thắng rồi.' };
      g.winners.push({ id: p.id, no: p.no, name: p.name, team: p.team, n: g.drawn.length });
      if (g.winners.length >= g.prizes) g.status = 'ended';
      return { rank: g.winners.length };
    });
    return out.error ? fail(out.error) : json(out);
  }

  if (path === 'host/status') return json({ hasPin: !!(await read(db)).pin });

  if (path === 'host/login' && req.method === 'POST') {
    const now = Date.now();
    tries = tries.filter(t => now - t < 60000);
    if (tries.length >= 10) return fail('Nhập sai nhiều lần, chờ 1 phút rồi thử lại.', 429);
    const pin = String(body.pin || '');
    if (pin.length < 6) return fail('Mật khẩu cần ít nhất 6 ký tự.');
    const s = await read(db);
    const h = hex(await sha(s.seed + '#' + pin));
    if (s.pin) {
      if (s.pin !== h) { tries.push(now); return fail('Sai mật khẩu.', 401); }
      return json({ key: s.token });
    }
    const token = rid();
    const r = await db.prepare('UPDATE game SET pin = ?, token = ? WHERE id = 1 AND pin IS NULL').bind(h, token).run();
    cache = null;
    return r.meta.changes ? json({ key: token }) : fail('Mật khẩu vừa được người khác đặt.', 409);
  }

  if (path.startsWith('host/') && req.method === 'POST') {
    const s = await read(db);
    if (!s.token || req.headers.get('x-key') !== s.token) return fail('Bạn cần đăng nhập.', 401);
    const act = path.slice(5);
    let out;
    if (act === 'draw') {
      out = await change(db, g => {
        // count: số lượt màn hình đang thấy, tránh bấm đúp ra 2 số
        if (body.count !== g.drawn.length) return { error: 'Màn hình đang cập nhật, bấm lại nhé.' };
        if (g.status === 'ended') return { error: 'Ván đã đủ giải. Bấm Thêm giải hoặc Ván mới.' };
        if (g.status === 'lobby') return { error: 'Bấm Bắt đầu ván trước đã.' };
        const total = perOf(g) * 5;
        const left = Array.from({ length: total }, (_, i) => i + 1).filter(n => !g.drawn.includes(n));
        if (!left.length) return { error: `Đã gọi hết ${total} số.` };
        const n = left[randInt(left.length)];
        g.drawn.push(n);
        return { n, letter: LETTERS[Math.floor((n - 1) / perOf(g))] };
      });
    } else if (act === 'start') {
      out = await change(db, g => {
        if (g.status !== 'lobby') return { error: 'Ván đã bắt đầu rồi.' };
        g.status = 'playing';
      });
    } else if (act === 'next') {
      // Ván tiếp theo: giữ người chơi (vé mới tự sinh theo số ván), người vừa thắng vào danh sách đã có quà
      out = await change(db, g => {
        g.past = [...(g.past || []), ...g.winners.map(w => ({ ...w, round: g.round }))];
        Object.assign(g, { round: g.round + 1, status: 'lobby', drawn: [], winners: [] });
      });
    } else if (act === 'new') {
      const prizes = Math.min(50, Math.max(1, parseInt(body.prizes) || 1));
      const total = Math.min(100, Math.max(1, parseInt(body.total) || 4));
      const per = PERS.includes(+body.per) ? +body.per : 20;
      let old = 0;
      out = await change(db, g => {
        old = g.round;
        Object.assign(g, { round: g.round + 1, status: 'lobby', pattern: body.pattern === 'full' ? 'full' : 'line', prizes, total, per, drawn: [], winners: [], past: [] });
      });
      // Người chơi ván cũ phải nhập tên lại; ai đang chờ ván sau thì giữ nguyên
      if (!out.error) {
        await db.batch([
          db.prepare('DELETE FROM players WHERE from_round <= ?').bind(old),
          db.prepare('UPDATE game SET pver = pver + 1 WHERE id = 1')
        ]);
        cache = null;
      }
    } else if (act === 'more') {
      out = await change(db, g => { g.prizes = Math.max(g.prizes, g.winners.length) + 1; if (g.status === 'ended') g.status = 'playing'; });
    } else if (act === 'setup') {
      const prizes = Math.min(50, Math.max(1, parseInt(body.prizes) || 1));
      out = await change(db, g => {
        if (g.drawn.length) return { error: 'Ván đang chơi, không đổi luật được.' };
        g.prizes = prizes; g.pattern = body.pattern === 'full' ? 'full' : 'line';
      });
    } else if (act === 'kick' || act === 'clear') {
      const q = act === 'clear' ? db.prepare('DELETE FROM players') : db.prepare('DELETE FROM players WHERE no = ?').bind(body.no | 0);
      await db.batch([q, db.prepare('UPDATE game SET pver = pver + 1, ver = ver + 1 WHERE id = 1')]);
      cache = null; out = {};
      if (act === 'clear') out = await change(db, g => { g.past = []; }); // xoá hết người chơi thì danh sách đã có quà cũng xoá
    } else return fail('Không có lệnh này.', 404);
    return out.error ? fail(out.error) : json(out);
  }
  return fail('Không có trang này.', 404);
}

export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname.replace(/\/+$/, '');
    if (path.startsWith('/api/')) {
      try { return await api(req, env, path.slice(5)); }
      catch (e) { console.error(e); cache = null; return fail('Máy chủ gặp lỗi, đang thử lại.', 500); }
    }
    // Đường dẫn không có file tương ứng trong public/ thì đưa về trang chơi
    return Response.redirect(new URL('/', req.url), 302);
  }
};
