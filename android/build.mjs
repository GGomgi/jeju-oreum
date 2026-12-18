// 오늘, 제주 안드로이드 앱(APK) 만들기 — 새 패키지 없이 Node와 안드로이드 SDK 도구만 쓴다.
//
// 처음 한 번 (서명 키 만들기. 이미 있으면 거절한다):
//   node android/build.mjs --new-key
// 앱 만들기:
//   node android/build.mjs
// 결과: android/build/jeju-oreum.apk (서명까지 끝난 설치 파일)
//
// 서명 키(release.jks)와 비밀번호(keystore.properties)는 android 폴더에만 생기고 .gitignore가 막는다.
// 키를 잃어버리면 이미 설치된 앱을 같은 앱으로 업데이트할 수 없으니 GitHub 밖에 따로 보관한다.
//
// GitHub Actions 같은 자동 빌드에서는 키 파일 대신 환경변수를 쓴다:
//   ANDROID_KEYSTORE_FILE (키 파일 경로), ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS
//
// 필요한 것: JDK 17 이상, 안드로이드 SDK(build-tools, platforms). 못 찾으면
// JAVA_HOME / ANDROID_HOME 환경변수로 알려 준다.

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'build');
const APK_NAME = 'jeju-oreum.apk';
const KEY_ALIAS = 'jeju-oreum';
const MIN_SDK = 26;
const TARGET_SDK = 34;
const VERSION_CODE = 1;
const VERSION_NAME = '1.0';
const IS_WIN = process.platform === 'win32';
const EXE = IS_WIN ? '.exe' : '';

function die(msg) {
  console.error('\n✖ ' + msg);
  process.exit(1);
}

/** 프로그램 실행. 비밀번호는 인자가 아니라 env 로만 넘긴다(작업 목록·로그에 안 남게). */
function run(cmd, args, env = {}) {
  const r = spawnSync(cmd, args, {
    encoding: 'utf8',
    env: { ...process.env, ...env },
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error) die(`${path.basename(cmd)} 를 실행하지 못했어요: ${r.error.message}`);
  if (r.status !== 0) {
    console.error(r.stdout);
    console.error(r.stderr);
    die(`${path.basename(cmd)} 가 실패했어요 (코드 ${r.status}).`);
  }
  return r.stdout + r.stderr;
}

function versionCompare(a, b) {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  }
  return 0;
}

function findSdk() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'),
    path.join(os.homedir(), 'Library', 'Android', 'sdk'),
    path.join(os.homedir(), 'Android', 'Sdk'),
  ].filter(Boolean);
  const hit = candidates.find((p) => fs.existsSync(path.join(p, 'build-tools')));
  if (!hit) die('안드로이드 SDK를 찾지 못했어요. ANDROID_HOME 환경변수에 SDK 폴더를 알려 주세요.');
  return hit;
}

function findJdkBin() {
  const fromHome = process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, 'bin');
  const studio = [
    'C:/Program Files/Android/Android Studio/jbr/bin',
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin',
    '/opt/android-studio/jbr/bin',
  ];
  const candidates = [fromHome, ...studio].filter(Boolean);
  const where = spawnSync(IS_WIN ? 'where' : 'which', ['javac'], { encoding: 'utf8' });
  if (where.status === 0) candidates.splice(1, 0, path.dirname(where.stdout.split(/\r?\n/)[0].trim()));
  const hit = candidates.find((d) => fs.existsSync(path.join(d, 'javac' + EXE)));
  if (!hit) die('JDK(javac)를 찾지 못했어요. JAVA_HOME 환경변수에 JDK 폴더를 알려 주세요.');
  return hit;
}

function findTools() {
  const sdk = findSdk();
  const jdk = findJdkBin();
  const btRoot = path.join(sdk, 'build-tools');
  const buildTools = fs.readdirSync(btRoot).filter((n) => /^\d+\.\d+\.\d+$/.test(n)).sort(versionCompare).pop();
  if (!buildTools) die('SDK에 build-tools 가 없어요. Android Studio의 SDK Manager에서 설치해 주세요.');
  const bt = path.join(btRoot, buildTools);

  const platRoot = path.join(sdk, 'platforms');
  const levels = fs.existsSync(platRoot)
    ? fs.readdirSync(platRoot).filter((n) => /^android-\d+(\.\d+)?$/.test(n)
      && fs.existsSync(path.join(platRoot, n, 'android.jar')))
    : [];
  const platform = levels.includes(`android-${TARGET_SDK}`)
    ? `android-${TARGET_SDK}`
    : levels.sort((a, b) => parseFloat(a.slice(8)) - parseFloat(b.slice(8))).pop();
  if (!platform) die('SDK에 platforms(android.jar)가 없어요. SDK Manager에서 Android 14 (API 34)를 설치해 주세요.');

  return {
    java: path.join(jdk, 'java' + EXE),
    javac: path.join(jdk, 'javac' + EXE),
    jar: path.join(jdk, 'jar' + EXE),
    keytool: path.join(jdk, 'keytool' + EXE),
    aapt2: path.join(bt, 'aapt2' + EXE),
    zipalign: path.join(bt, 'zipalign' + EXE),
    d8Jar: path.join(bt, 'lib', 'd8.jar'),
    apksignerJar: path.join(bt, 'lib', 'apksigner.jar'),
    androidJar: path.join(platRoot, platform, 'android.jar'),
    buildTools,
    platform,
  };
}

function walk(dir, ext) {
  const found = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) found.push(...walk(p, ext));
    else if (p.endsWith(ext)) found.push(p);
  }
  return found;
}

function readProperties(file) {
  const props = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z]+)\s*=\s*(.*?)\s*$/);
    if (m) props[m[1]] = m[2];
  }
  return props;
}

/** 서명 정보: 환경변수가 있으면 그것, 없으면 android/keystore.properties */
function loadSigning() {
  if (process.env.ANDROID_KEYSTORE_FILE) {
    const password = process.env.ANDROID_KEYSTORE_PASSWORD;
    if (!password) die('ANDROID_KEYSTORE_PASSWORD 환경변수가 없어요.');
    return { file: process.env.ANDROID_KEYSTORE_FILE, password, alias: process.env.ANDROID_KEY_ALIAS || KEY_ALIAS };
  }
  const propsFile = path.join(HERE, 'keystore.properties');
  if (!fs.existsSync(propsFile)) {
    die('서명 키가 없어요. 먼저 한 번만  node android/build.mjs --new-key  를 실행해 주세요.');
  }
  const p = readProperties(propsFile);
  const file = path.resolve(HERE, p.storeFile || 'release.jks');
  if (!fs.existsSync(file) || !p.storePassword) die('keystore.properties 나 키 파일(release.jks)이 올바르지 않아요.');
  return { file, password: p.storePassword, alias: p.keyAlias || KEY_ALIAS };
}

function newKey(tools) {
  const jks = path.join(HERE, 'release.jks');
  const propsFile = path.join(HERE, 'keystore.properties');
  if (fs.existsSync(jks) || fs.existsSync(propsFile)) {
    die('이미 서명 키가 있어요. 지우고 새로 만들면 이미 설치된 앱을 업데이트할 수 없게 돼요.');
  }
  const password = crypto.randomBytes(18).toString('base64url');
  run(tools.keytool, [
    '-genkeypair', '-keystore', jks, '-storetype', 'PKCS12',
    '-alias', KEY_ALIAS, '-keyalg', 'RSA', '-keysize', '2048', '-validity', '36500',
    '-dname', 'CN=Today Jeju, OU=jeju-oreum, C=KR',
    '-storepass:env', 'APK_KS_PASS',
  ], { APK_KS_PASS: password });
  fs.writeFileSync(
    propsFile,
    `storeFile=release.jks\nstorePassword=${password}\nkeyAlias=${KEY_ALIAS}\nkeyPassword=${password}\n`,
    { mode: 0o600 },
  );
  console.log('✔ 서명 키를 만들었어요 (비밀번호는 화면에 보여 주지 않아요).');
  console.log('  android/release.jks, android/keystore.properties');
  console.log('  → 둘 다 GitHub에 올라가지 않아요. GitHub 밖에 따로 백업해 두세요.');
}

function build(tools) {
  const signing = loadSigning();
  // aapt2 는 한글이 든 폴더 이름(예: "2일차")을 못 읽는다. 중간 파일은 영어 이름의 임시 폴더에서 만들고,
  // 완성된 APK만 android/build/ 로 가져온다.
  const WORK = path.join(os.tmpdir(), 'jeju-oreum-android-build');
  const stage = path.join(WORK, 'stage');
  const resZip = path.join(WORK, 'res.zip');
  const gen = path.join(WORK, 'gen');
  const classes = path.join(WORK, 'classes');
  const dex = path.join(WORK, 'dex');
  const base = path.join(WORK, 'base.apk');
  const aligned = path.join(WORK, 'aligned.apk');
  const finalApk = path.join(OUT, APK_NAME);

  fs.rmSync(WORK, { recursive: true, force: true });
  fs.rmSync(OUT, { recursive: true, force: true });
  for (const d of [stage, gen, classes, dex, OUT]) fs.mkdirSync(d, { recursive: true });
  fs.cpSync(path.join(HERE, 'res'), path.join(stage, 'res'), { recursive: true });
  fs.copyFileSync(path.join(HERE, 'AndroidManifest.xml'), path.join(stage, 'AndroidManifest.xml'));

  console.log(`도구: build-tools ${tools.buildTools}, ${tools.platform}`);

  console.log('1/6 리소스(이름·아이콘·색) 묶기');
  run(tools.aapt2, ['compile', '--dir', path.join(stage, 'res'), '-o', resZip]);
  run(tools.aapt2, [
    'link', '-o', base, '-I', tools.androidJar,
    '--manifest', path.join(stage, 'AndroidManifest.xml'),
    '--min-sdk-version', String(MIN_SDK), '--target-sdk-version', String(TARGET_SDK),
    '--version-code', String(VERSION_CODE), '--version-name', VERSION_NAME,
    '--java', gen, resZip,
  ]);

  console.log('2/6 자바 코드 컴파일');
  const sources = [...walk(path.join(HERE, 'src'), '.java'), ...walk(gen, '.java')];
  run(tools.javac, [
    '-source', '8', '-target', '8', '-Xlint:-options',
    '-bootclasspath', tools.androidJar, '-d', classes, ...sources,
  ]);

  console.log('3/6 안드로이드용(dex)으로 바꾸기');
  run(tools.java, [
    '-cp', tools.d8Jar, 'com.android.tools.r8.D8',
    '--release', '--min-api', String(MIN_SDK), '--lib', tools.androidJar,
    '--output', dex, ...walk(classes, '.class'),
  ]);

  console.log('4/6 앱 파일에 코드 넣기');
  run(tools.jar, ['--update', '--file', base, '--no-manifest', '--no-compress', '-C', dex, 'classes.dex']);

  console.log('5/6 정렬하고 서명하기');
  run(tools.zipalign, ['-f', '-p', '4', base, aligned]);
  run(tools.java, [
    '-jar', tools.apksignerJar, 'sign',
    '--ks', signing.file, '--ks-key-alias', signing.alias,
    '--ks-pass', 'env:APK_KS_PASS', '--key-pass', 'env:APK_KS_PASS',
    '--out', finalApk, aligned,
  ], { APK_KS_PASS: signing.password });

  console.log('6/6 확인');
  const verify = run(tools.java, ['-jar', tools.apksignerJar, 'verify', '--verbose', '--print-certs', finalApk]);
  for (const line of verify.split(/\r?\n/)) {
    if (/^Verifies|Verified using v\d|certificate SHA-256/.test(line)) console.log('  ' + line.trim());
  }
  const badging = run(tools.aapt2, ['dump', 'badging', finalApk]);
  for (const line of badging.split(/\r?\n/)) {
    if (/^(package:|application-label:|sdkVersion|targetSdkVersion|uses-permission)/.test(line)) console.log('  ' + line);
  }

  fs.rmSync(WORK, { recursive: true, force: true });
  fs.rmSync(finalApk + '.idsig', { force: true });
  const kb = Math.round(fs.statSync(finalApk).size / 1024);
  console.log(`\n✔ 완성: ${path.relative(process.cwd(), finalApk)} (${kb} KB)`);
}

const tools = findTools();
if (process.argv.includes('--new-key')) newKey(tools);
else build(tools);
