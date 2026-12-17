import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { startServer, isBlocked, ROOT } from '../server/ai-test-server.mjs';

const run = promisify(execFile);
const oreums = JSON.parse(await fs.readFile(path.join(ROOT, 'oreums.json'), 'utf8'));
const body = { system: '지시', user: { prefs: { who: '커플', walk: 60, time: 240, scene: 'sun' }, candidates: oreums.map(o => ({ id: o.id })) } };
const item = id => ({ id, title: '제목', reason: '노을이 예뻐요. 걸어 보세요.', tip: '물을 챙겨요.', course: { depart: '출발해요.', oreum: '걸어요.', nearby: '근처에 들를 곳 정보는 아직 없어요.' } });
const good = JSON.stringify({ recommendations: [6, 11, 12].map(item) });
const post = (s, b) => fetch(`http://127.0.0.1:${s.address().port}/api/recommend`, { method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b) });

async function withServer(opts, fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aitest-'));
  const server = await startServer({ port: 0, dir, ...opts });
  try { await fn(server, dir); } finally { await new Promise(r => server.close(r)); await fs.rm(dir, { recursive: true, force: true }); }
}

test('시험 서버: /config.js만 시험용 설정으로 바꿔 보낸다 (저장소의 config.js는 그대로)', () => withServer({}, async s => {
  const t = await (await fetch(`http://127.0.0.1:${s.address().port}/config.js`)).text();
  assert.match(t, /provider: 'proxy'/);
  assert.match(t, new RegExp(`http://localhost:${s.address().port}/api/recommend`));
  assert.ok(!/key|token|secret/i.test(t.replace(/\/\/.*\n/g, '')));
  assert.match(await fs.readFile(path.join(ROOT, 'config.js'), 'utf8'), /provider: 'none'/);
}));

test('시험 서버: 앱 파일은 보여 주고, 비밀·내부 파일은 막는다', () => withServer({}, async s => {
  const get = p => fetch(`http://127.0.0.1:${s.address().port}${p}`);
  assert.equal((await get('/')).status, 200);
  assert.equal((await get('/oreums.json')).status, 200);
  assert.equal((await get('/prompts/system-prompt.md')).status, 200);
  for (const p of ['/.git/config', '/.gitignore', '/server/ai-test-server.mjs', '/..%2f..%2fWindows/win.ini', '/.ai-test/inbox/x.json']) assert.equal((await get(p)).status, 404, p);
  for (const r of ['.env', 'server/x.js', 'a/.git/b', 'my-secret.txt', 'k.pem']) assert.equal(isBlocked(r), true, r);
  for (const r of ['index.html', 'js/ai.js', 'oreums.json']) assert.equal(isBlocked(r), false, r);
}));

test('시험 서버: 요청을 inbox에 쌓고, outbox에 답이 생기면 그대로 돌려준다', () => withServer({ waitMs: 5000, pollMs: 20 }, async (s, dir) => {
  const pending = post(s, body);
  let f; for (let i = 0; i < 100 && !f; i++) { f = (await fs.readdir(path.join(dir, 'inbox'))).find(x => x.endsWith('.json')); if (!f) await new Promise(r => setTimeout(r, 20)); }
  assert.ok(f, '요청이 inbox에 생겨야 해요');
  const saved = JSON.parse(await fs.readFile(path.join(dir, 'inbox', f), 'utf8'));
  assert.equal(saved.request.system, '지시');
  assert.equal(saved.request.user.candidates.length, oreums.length);
  await fs.writeFile(path.join(dir, 'outbox', f), good);
  const res = await pending;
  assert.equal(res.status, 200);
  assert.equal(await res.text(), good);
}));

test('시험 서버: 답이 안 오면 504, 엉뚱한 요청은 400', () => withServer({ waitMs: 150, pollMs: 20 }, async s => {
  assert.equal((await post(s, body)).status, 504);
  assert.equal((await post(s, 'JSON 아님')).status, 400);
  assert.equal((await post(s, { system: 'x' })).status, 400);
}));

test('에이전트 도구: wait는 답이 없는 요청을 알려 주고, check는 형식을 검사한다', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aitool-'));
  const env = { ...process.env, AI_TEST_DIR: dir }, tool = path.join(ROOT, 'server', 'ai-test-tool.mjs');
  try {
    await fs.mkdir(path.join(dir, 'inbox'), { recursive: true }); await fs.mkdir(path.join(dir, 'outbox'), { recursive: true });
    await fs.writeFile(path.join(dir, 'inbox', 'abc.json'), '{}');
    assert.match((await run('node', [tool, 'wait'], { env })).stdout, /PENDING abc/);
    await fs.writeFile(path.join(dir, 'outbox', 'abc.json'), good);
    assert.match((await run('node', [tool, 'check', 'abc'], { env })).stdout, /^OK/);
    await fs.writeFile(path.join(dir, 'outbox', 'abc.json'), '{"recommendations":[]}');
    assert.match((await run('node', [tool, 'check', 'abc'], { env })).stdout, /ERROR/);
    await run('node', [tool, 'stop'], { env });
    assert.match((await run('node', [tool, 'wait'], { env })).stdout, /STOP/);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
