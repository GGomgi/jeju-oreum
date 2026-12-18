import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFile(path.join(ROOT, rel), 'utf8');
const ACTIVITY = 'android/src/io/github/ggomgi/jejuoreum/MainActivity.java';

// ── 서명 키와 비밀번호는 GitHub에 올라가지 않는다 ───────────────────────────
test('.gitignore: 서명 키·비밀번호·만들어진 설치 파일을 막는다', async () => {
  const lines = (await read('.gitignore')).split(/\r?\n/).map((l) => l.trim());
  for (const pattern of ['*.jks', '*.keystore', 'keystore.properties', 'android/build/', '*.apk']) {
    assert.ok(lines.includes(pattern), `.gitignore 에 ${pattern} 가 있어야 해요`);
  }
});

test('GitHub에 올라가는 파일 중에 서명 키·비밀번호·설치 파일이 없다', async () => {
  let tracked;
  try {
    tracked = (await run('git', ['ls-files'], { cwd: ROOT, maxBuffer: 16 * 1024 * 1024 })).stdout.split(/\r?\n/);
  } catch {
    return;                                   // git 이 없는 곳에서는 건너뛴다
  }
  const bad = tracked.filter((f) => /\.(jks|keystore|apk|aab|idsig)$/i.test(f) || /(^|\/)keystore\.properties$/.test(f));
  assert.deepEqual(bad, []);
});

test('만드는 도구(build.mjs): 비밀번호를 글자로 적어 두지 않고 환경변수로만 넘긴다', async () => {
  const src = await read('android/build.mjs');
  assert.match(src, /env:APK_KS_PASS/);
  assert.doesNotMatch(src, /--ks-pass['"]?\s*,\s*['"](pass|file):/);   // 명령줄에 비밀번호를 직접 쓰지 않는다
  assert.doesNotMatch(src, /storePassword=[A-Za-z0-9_-]{8,}/);          // 값이 박혀 있지 않다
});

// ── 앱 설정 ────────────────────────────────────────────────────────────
test('매니페스트: 인터넷 권한만, 평문 통신·백업·디버그 끔', async () => {
  const xml = await read('android/AndroidManifest.xml');
  const perms = [...xml.matchAll(/<uses-permission[^>]*android:name="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(perms, ['android.permission.INTERNET']);
  assert.match(xml, /android:usesCleartextTraffic="false"/);
  assert.match(xml, /android:allowBackup="false"/);
  assert.doesNotMatch(xml, /android:debuggable="true"/);
  assert.match(xml, /package="io\.github\.ggomgi\.jejuoreum"/);
});

test('앱 이름과 아이콘: 이름은 "오늘, 제주", 아이콘은 귤이를 쓴 적응형 아이콘', async () => {
  assert.match(await read('android/res/values/strings.xml'), /<string name="app_name">오늘, 제주<\/string>/);
  for (const f of ['ic_launcher', 'ic_launcher_round']) {
    const xml = await read(`android/res/mipmap-anydpi-v26/${f}.xml`);
    assert.match(xml, /<adaptive-icon/);
    assert.match(xml, /@drawable\/ic_launcher_foreground/);
  }
  const fg = await read('android/res/drawable/ic_launcher_foreground.xml');
  assert.match(fg, /#E8711C/);                // 귤이 몸통 주황
  assert.match(fg, /#0F7C86/);                // 귤이 잎 청록
});

// ── 웹뷰 화면 ──────────────────────────────────────────────────────────
test('웹뷰: 배포 주소(https)만 앱 안에서 열고 안전 설정을 쓴다', async () => {
  const src = await read(ACTIVITY);
  const start = src.match(/START_URL\s*=\s*"([^"]+)"/)[1];
  const host = src.match(/HOST\s*=\s*"([^"]+)"/)[1];
  assert.match(start, /^https:\/\//);
  assert.equal(new URL(start).host, host);                       // 시작 주소와 허용 호스트가 같다
  assert.equal(host, 'jeju-oreum-nu.vercel.app');                // 실제 배포 주소 (README·제출 글과 같다)
  assert.match(src, /setJavaScriptEnabled\(true\)/);
  assert.match(src, /setDomStorageEnabled\(true\)/);             // 로그인 정보(localStorage)가 남아야 한다
  assert.match(src, /setAllowFileAccess\(false\)/);
  assert.match(src, /setAllowContentAccess\(false\)/);
  assert.match(src, /MIXED_CONTENT_NEVER_ALLOW/);
  assert.doesNotMatch(src, /addJavascriptInterface/);            // 웹 → 앱 문을 열지 않는다
  assert.doesNotMatch(src, /http:\/\//);                         // 평문 주소를 쓰지 않는다
});

test('웹뷰: 우리 주소 밖 링크는 http·https·mailto·tel 만 밖에서 열고 intent: 는 열지 않는다', async () => {
  const src = await read(ACTIVITY);
  for (const scheme of ['"http"', '"https"', '"mailto"', '"tel"']) assert.ok(src.includes(scheme), scheme);
  assert.doesNotMatch(src, /parseUri|"intent"/);
});

test('웹뷰: 인터넷이 없을 때 보여 줄 안내와 다시 시도 버튼이 있다', async () => {
  const strings = await read('android/res/values/strings.xml');
  for (const name of ['offline_title', 'offline_body', 'retry']) assert.match(strings, new RegExp(`name="${name}"`));
  const src = await read(ACTIVITY);
  assert.match(src, /onReceivedError/);
  assert.match(src, /isForMainFrame\(\)/);
  assert.match(src, /onRenderProcessGone/);
});

test('웹뷰: 뒤로 가기에서 누르는 글자(‹ ✕)가 사이트(index.html)에 실제로 있다', async () => {
  const html = await read('index.html');
  assert.ok(html.includes('\u2039'), '‹ 버튼');
  assert.ok(html.includes('\u2715'), '✕ 버튼');
  assert.ok(html.includes('id="chat-panel"'));
  assert.ok(html.includes('class="status"'));                    // 앱이 숨기는 가짜 상태 표시줄
  const src = await read(ACTIVITY);
  assert.ok(src.includes('\\u2039') && src.includes('\\u2715'));
});
