/* 阿默大富翁留言板後端。Cloud Run 上存 Firestore；本機執行時存在記憶體。 */
const http = require('http');
const crypto = require('crypto');

const ON_CLOUD = !!process.env.K_SERVICE;
const PORT = process.env.PORT || 8799;
const ALLOWED = (process.env.ALLOWED_ORIGINS || 'https://accucrazy.github.io').split(',');
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

const LIMITS = { name: 12, text: 100, body: 2048, list: 50, cooldownMs: 10_000, perHour: 20, perDay: 500 };

/* ---------- 儲存 ---------- */
function memoryStore() {
  const rows = [];
  return {
    async list(n) { return rows.slice(0, n); },
    async add(msg) { const row = { id: crypto.randomUUID(), ...msg }; rows.unshift(row); rows.length = Math.min(rows.length, 500); return row; },
  };
}

function firestoreStore() {
  const { Firestore } = require('@google-cloud/firestore');
  const col = new Firestore().collection('amorich_messages');
  return {
    async list(n) {
      const snap = await col.orderBy('at', 'desc').limit(n).get();
      return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    },
    async add(msg) { const ref = await col.add(msg); return { id: ref.id, ...msg }; },
  };
}

/* ---------- 檢查 ---------- */
const clean = v => (typeof v === 'string' ? v : '')
  .normalize('NFC')
  .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();
const length = s => [...s].length;
const HAS_LINK = /(https?:\/\/|www\.|[a-z0-9-]+\.(com|net|org|tw|cn|cc|io|xyz|top|me|shop|info)\b)/i;

function validate(body) {
  const name = clean(body.name), text = clean(body.text);
  if (!name) return { error: '請填寫大名。' };
  if (!text) return { error: '留言不可以是空白的。' };
  if (length(name) > LIMITS.name) return { error: `大名最多 ${LIMITS.name} 個字。` };
  if (length(text) > LIMITS.text) return { error: `留言最多 ${LIMITS.text} 個字。` };
  if (HAS_LINK.test(name) || HAS_LINK.test(text)) return { error: '留言板不能貼網址喔。' };
  return { name, text };
}

/* 防洗版。只記在記憶體，不存 IP。 */
function limiter() {
  const byIp = new Map();
  let day = [];
  return ip => {
    const now = Date.now();
    day = day.filter(t => now - t < 86_400_000);
    const mine = (byIp.get(ip) || []).filter(t => now - t < 3_600_000);
    if (day.length >= LIMITS.perDay) return '今天的留言板貼滿了，明天再來吧。';
    if (mine.length >= LIMITS.perHour) return '你今天話好多，休息一小時再留言。';
    if (mine.length && now - mine[mine.length - 1] < LIMITS.cooldownMs) return '貼太快了，10 秒後再試。';
    mine.push(now);
    day.push(now);
    byIp.set(ip, mine);
    if (byIp.size > 5000) byIp.delete(byIp.keys().next().value);
    return null;
  };
}

/* ---------- 伺服器 ---------- */
function createServer(store = ON_CLOUD ? firestoreStore() : memoryStore()) {
  const tooFast = limiter();

  return http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    const originOk = !origin || ALLOWED.includes(origin) || (!ON_CLOUD && LOCAL_ORIGIN.test(origin));
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
    if (origin && originOk) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'Content-Type';
      headers['Access-Control-Max-Age'] = '600';
    }
    const send = (status, data) => { res.writeHead(status, headers); res.end(data ? JSON.stringify(data) : undefined); };

    try {
      const path = new URL(req.url, 'http://x').pathname;
      if (req.method === 'OPTIONS') return send(originOk ? 204 : 403);
      if (path !== '/api/messages') return send(404, { error: '找不到這個網址。' });
      if (req.method === 'GET') return send(200, { messages: await store.list(LIMITS.list) });
      if (req.method !== 'POST') return send(405, { error: '不支援的操作。' });
      if (!originOk) return send(403, { error: '這個網站不能在這裡留言。' });
      if (!/^application\/json/i.test(req.headers['content-type'] || '')) return send(415, { error: '格式不對。' });

      let size = 0;
      const chunks = [];
      for await (const c of req) {
        size += c.length;
        if (size > LIMITS.body) return send(413, { error: '內容太長了。' });
        chunks.push(c);
      }
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(400, { error: '格式不對。' }); }
      if (!body || typeof body !== 'object') return send(400, { error: '格式不對。' });
      if (body.website) return send(201, { message: null });   // 蜜罐欄位：只有機器人會填

      const msg = validate(body);
      if (msg.error) return send(400, msg);
      /* Cloud Run 會把真正的來源 IP 接在 X-Forwarded-For 最後面 */
      const ip = (req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress;
      const wait = tooFast(ip);
      if (wait) return send(429, { error: wait });
      return send(201, { message: await store.add({ ...msg, at: Date.now() }) });
    } catch (err) {
      console.error(err);
      return send(500, { error: '留言板暫時壞掉了，等一下再試。' });
    }
  });
}

if (require.main === module) createServer().listen(PORT, () => console.log(`guestbook listening on ${PORT}`));
module.exports = { createServer, memoryStore };
