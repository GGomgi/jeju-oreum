// 하위 에이전트(AI 역할)가 쓰는 도구
//   node server/ai-test-tool.mjs wait        답할 요청이 올 때까지 최대 45초 기다린다
//   node server/ai-test-tool.mjs check <id>  .ai-test/outbox/<id>.json 이 약속한 형식인지 검사한다 (추천 답·오름 도우미 답 모두)
//   node server/ai-test-tool.mjs stop        STOP 파일을 만들어 에이전트를 멈춘다
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = process.env.AI_TEST_DIR || path.join(ROOT, '.ai-test');
const [cmd, arg] = process.argv.slice(2);
const exists = p => fs.access(p).then(() => true, () => false);

if (cmd === 'wait') {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    if (await exists(path.join(dir, 'STOP'))) { console.log('STOP'); process.exit(0); }
    const files = (await fs.readdir(path.join(dir, 'inbox')).catch(() => [])).filter(f => f.endsWith('.json')).sort();
    for (const f of files) {
      const id = f.replace('.json', '');
      if (!(await exists(path.join(dir, 'outbox', f)))) { console.log(`PENDING ${id}\ninbox:  ${path.join(dir, 'inbox', f)}\noutbox: ${path.join(dir, 'outbox', f)}`); process.exit(0); }
    }
    await new Promise(r => setTimeout(r, 1000));
  }
  console.log('NONE');
} else if (cmd === 'check') {
  const { parseAnswer, validateAnswer, validateChatAnswer } = await import(pathToFileURL(path.join(ROOT, 'js', 'ai.js')).href);
  const oreums = JSON.parse(await fs.readFile(path.join(ROOT, 'oreums.json'), 'utf8'));
  try {
    const inbox = JSON.parse(await fs.readFile(path.join(dir, 'inbox', `${arg}.json`), 'utf8'));
    const answer = parseAnswer(await fs.readFile(path.join(dir, 'outbox', `${arg}.json`), 'utf8'));
    if (inbox.kind === 'chat') {   // 오름 도우미: 형식 + 물음표는 '코스 조건 묻기'(보기를 괄호로 붙인 질문 최대 2개)만 허용
      const checked = validateChatAnswer(answer, oreums);
      const qs = checked.ok ? (checked.answer.match(/[?？]/g) || []).length : 0;
      const optionsInParens = /\([^)]*(렌터카|택시|버스|2시간|반나절|하루 종일|혼자|연인|가족|친구)[^)]*\)/.test(checked.answer || '');
      console.log(!checked.ok ? `ERROR: ${checked.error}`
        : qs > 2 ? 'ERROR: 되묻는 건 한 번에 두 개까지만 해 주세요'
        : qs > 0 && !optionsInParens ? 'ERROR: 되묻는 건 코스 조건(이동수단·시간·함께 가는 사람)만, 보기를 괄호로 붙여서 해 주세요'
        : 'OK');
    } else {
      const checked = validateAnswer(answer, oreums);
      console.log(checked.ok ? 'OK' : `ERROR: ${checked.error}`);
    }
  } catch (e) { console.log(`ERROR: ${e.message}`); }
} else if (cmd === 'stop') {
  await fs.mkdir(dir, { recursive: true }); await fs.writeFile(path.join(dir, 'STOP'), 'stop');
  console.log('STOP 파일을 만들었어요. 에이전트가 곧 멈춰요.');
} else {
  console.log('사용법: wait | check <id> | stop');
}
