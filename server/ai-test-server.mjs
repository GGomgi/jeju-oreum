// 내 컴퓨터에서 AI 추천을 시험하는 서버 (패키지 설치 없음, Node 기본 기능만 사용)
//   node server/ai-test-server.mjs   →  http://localhost:8787
//
// 하는 일
//   1) 앱 파일을 그대로 보여 준다 (index.html, js/, oreums.json …)
//   2) /config.js 만 '시험용 설정'으로 바꿔서 보낸다 → 이 주소로 열면 AI 추천 자리가 이 서버로 요청을 보낸다
//      (저장소의 config.js는 건드리지 않는다. GitHub Pages에서는 여전히 '연결 안 함')
//   3) POST /api/recommend 요청을 .ai-test/inbox/ 에 파일로 쌓고, .ai-test/outbox/ 에 답 파일이 생기면 돌려준다
//      → 답 파일은 하위 에이전트(AI 역할)가 쓴다. API 키는 쓰지 않는다.
//   4) POST /api/chat ('오름 도우미' 챗봇): 질문만 받아서, 서버에 저장된 oreums.json과 prompts/helper-prompt.md를 붙여 inbox에 쌓는다
//      → 앱은 오름 정보를 보내지 않는다. 답은 같은 방식으로 하위 에이전트가 쓴다.
//   5) 가입·로그인·기록 (server/auth.mjs): POST /api/signup /api/login /api/logout, GET /api/me, GET·POST /api/records
//      → 가입자(비밀번호는 해시만)와 기록은 .data/ 폴더의 JSON 파일에 저장한다. .data/는 GitHub에 올라가지 않고, 이 서버도 밖으로 내보내지 않는다.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createAuth, handleAuth } from './auth.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
export const PORT = 8787;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8' };

export const testConfigJs = port => `// (시험 서버가 대신 보내는 설정입니다. 저장소의 config.js와 다릅니다)
export const AI_CONFIG = {
  provider: 'proxy',
  endpoint: 'http://localhost:${port}/api/recommend',
  timeoutMs: 120000,
  systemPromptPath: 'prompts/system-prompt.md',
  chatEndpoint: 'http://localhost:${port}/api/chat',
  chatTimeoutMs: 120000,
  authEndpoint: '/api',
};
`;

// 밖으로 내보내면 안 되는 것: 점으로 시작하는 폴더·파일(.git, .env …), server/, node_modules/, 비밀처럼 보이는 이름
export function isBlocked(rel) {
  const parts = rel.split('/').filter(Boolean);
  return parts.some(p => p.startsWith('.')) || ['server', 'node_modules'].includes(parts[0]) || /secret|credential|\.(env|key|pem)$/i.test(rel);
}

export async function startServer({ port = PORT, root = ROOT, dir = path.join(root, '.ai-test'), dataDir = path.join(root, '.data'), authOptions = {}, waitMs = 110000, pollMs = 250, log = () => {} } = {}) {
  const inbox = path.join(dir, 'inbox'), outbox = path.join(dir, 'outbox');
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(inbox, { recursive: true }); await fs.mkdir(outbox, { recursive: true });
  const send = (res, code, body, type = 'application/json; charset=utf-8') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };

  const auth = createAuth({ dir: dataDir, ...authOptions });

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (await handleAuth(auth, req, res, url)) return;
      if (req.method === 'POST' && url.pathname === '/api/recommend') return await recommend(req, res);
      if (req.method === 'POST' && url.pathname === '/api/chat') return await chat(req, res);
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, JSON.stringify({ error: 'GET/POST만 돼요' }));
      let rel = decodeURIComponent(url.pathname);
      if (rel === '/') rel = '/index.html';
      if (rel === '/config.js') return send(res, 200, testConfigJs(server.address().port), MIME['.js']);
      const file = path.resolve(root, '.' + rel);
      if (!file.startsWith(root + path.sep) || isBlocked(path.relative(root, file).split(path.sep).join('/'))) return send(res, 404, 'not found', 'text/plain; charset=utf-8');
      const data = await fs.readFile(file).catch(() => null);
      if (!data) return send(res, 404, 'not found', 'text/plain; charset=utf-8');
      send(res, 200, req.method === 'HEAD' ? '' : data, MIME[path.extname(file)] || 'application/octet-stream');
    } catch (e) { send(res, 500, JSON.stringify({ error: String(e.message || e) })); }
  });

  async function recommend(req, res) {
    let size = 0; const chunks = [];
    for await (const c of req) { size += c.length; if (size > 1_000_000) return send(res, 413, JSON.stringify({ error: '요청이 너무 커요' })); chunks.push(c); }
    let body; try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(res, 400, JSON.stringify({ error: 'JSON이 아니에요' })); }
    if (typeof body?.system !== 'string' || !Array.isArray(body?.user?.candidates) || !body.user.prefs) return send(res, 400, JSON.stringify({ error: 'system·user.prefs·user.candidates가 필요해요' }));
    const id = crypto.randomUUID().slice(0, 8);
    await fs.writeFile(path.join(inbox, `${id}.json`), JSON.stringify({ id, request: body }, null, 2));
    log(`요청 ${id} 받음 (${body.user.prefs.who}·${body.user.prefs.walk}·${body.user.prefs.time}·${body.user.prefs.scene}) — 답을 기다려요`);
    return await waitForAnswer(res, id);
  }

  async function waitForAnswer(res, id) {
    let gone = false; res.on('close', () => { gone = true; });
    const deadline = Date.now() + waitMs;
    while (!gone && Date.now() < deadline) {
      const text = await fs.readFile(path.join(outbox, `${id}.json`), 'utf8').catch(() => null);
      if (text !== null) { log(`요청 ${id} 답 돌려줌`); return send(res, 200, text); }
      await new Promise(r => setTimeout(r, pollMs));
    }
    if (!gone) { log(`요청 ${id} 시간 초과`); send(res, 504, JSON.stringify({ error: '답이 오지 않았어요' })); }
  }

  // 오름 도우미: 질문(message)과 지난 말(history)만 받는다. 오름 정보와 고정 지시는 서버에 저장된 파일에서 읽어 붙인다.
  async function chat(req, res) {
    let size = 0; const chunks = [];
    for await (const c of req) { size += c.length; if (size > 100_000) return send(res, 413, JSON.stringify({ error: '요청이 너무 커요' })); chunks.push(c); }
    let body; try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(res, 400, JSON.stringify({ error: 'JSON이 아니에요' })); }
    const message = typeof body?.message === 'string' ? body.message.trim() : '';
    const history = body?.history ?? [];
    const okHistory = Array.isArray(history) && history.length <= 20 && history.every(m => (m?.role === 'me' || m?.role === 'bot') && typeof m.text === 'string' && m.text.length <= 1000);
    if (!message || message.length > 500 || !okHistory) return send(res, 400, JSON.stringify({ error: 'message(500자 안)와 history(말 20개 안)가 필요해요' }));
    const data = JSON.parse(await fs.readFile(path.join(root, 'oreums.json'), 'utf8'));
    const system = await fs.readFile(path.join(root, 'prompts', 'helper-prompt.md'), 'utf8');
    const id = crypto.randomUUID().slice(0, 8);
    await fs.writeFile(path.join(inbox, `${id}.json`), JSON.stringify({ id, kind: 'chat', request: { message, history: history.slice(-6) }, system, data }, null, 2));
    log(`질문 ${id} 받음 ("${message.slice(0, 20)}") — 답을 기다려요`);
    return await waitForAnswer(res, id);
  }

  await new Promise((ok, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', ok); });   // 내 컴퓨터에서만 열린다
  return server;
}

if (import.meta.url === new URL(process.argv[1], 'file://').href || fileURLToPath(import.meta.url) === path.resolve(process.argv[1] || '')) {
  const server = await startServer({ log: m => console.log(new Date().toLocaleTimeString('ko-KR'), m) });
  console.log(`AI 추천 시험 서버: http://localhost:${server.address().port}  (Ctrl+C로 끄기)`);
  console.log('요청 폴더:', path.join(ROOT, '.ai-test', 'inbox'));
}
