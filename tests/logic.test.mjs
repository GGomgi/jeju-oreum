import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';

// ───────── S1 첫 실행 ─────────
test('S1: 휴대폰 언어로 언어를 미리 고른다', () => {
  assert.equal(L.defaultLang('ko-KR'), 'ko');
  assert.equal(L.defaultLang('en-US'), 'en');
  assert.equal(L.defaultLang('zh-CN'), 'zh');
  assert.equal(L.defaultLang(undefined), 'ko');
});

test('S1: 여행 정보가 다 있으면 통과한다', () => {
  assert.deepEqual(L.checkTrip({ start: '2026-12-16', end: '2026-12-19', transport: '렌터카', companion: '연인' }), []);
});

test('S1: 빠진 정보마다 안내 문구를 준다', () => {
  const e = L.checkTrip({ start: '2026-12-19', end: '2026-12-16' });
  assert.equal(e.length, 3);
  assert.match(e[0], /빨라요/);
});

test('S1: 몇째 날인지 계산한다', () => {
  assert.equal(L.tripDay('2026-12-16', '2026-12-17'), 2);
  assert.equal(L.tripDay('2026-12-16', '2026-12-16'), 1);
});

test('S1: 받침에 맞게 조사를 붙인다', () => {
  assert.equal(L.josa('연인', '과', '와'), '연인과');
  assert.equal(L.josa('친구', '과', '와'), '친구와');
  assert.equal(L.tripSummary({ companion: '혼자', transport: '버스' }), '혼자 버스로 다니는 여행이군요.');
  assert.equal(L.tripSummary({ companion: '가족', transport: '렌터카' }), '가족과 렌터카로 다니는 여행이군요.');
});

// ───────── S2 오늘 탭 ─────────
test('S2: 시간을 쉬운 말로 바꾼다', () => {
  assert.equal(L.hourLabel('15:00'), '오후 3시');
  assert.equal(L.hourLabel('09:30'), '오전 9시 30분');
  assert.equal(L.hourLabel('12:00'), '오후 12시');
});

test('S2: 날짜에 요일을 붙인다', () => {
  assert.equal(L.dateLabel('2026-12-17'), '12월 17일 (목)');
});

test('S2: 비 예보일 때만 플랜 B 배너를 띄운다', () => {
  assert.equal(L.todayBanner(L.WEATHER.clear), null);
  assert.equal(L.todayBanner(L.WEATHER.rain).title, '오후 3시까지 비');
});

test('S2: 날씨 카드 문구', () => {
  assert.equal(L.weatherLine(L.WEATHER.rain).main, '9시부터 3시까지 비 · 바람은 약해요');
  assert.match(L.weatherLine(L.WEATHER.clear).main, /맑아요/);
});

test('S2: 원래 일정이 비 시간과 겹치는지 본다', () => {
  assert.equal(L.clashesWithRain('10:00', L.WEATHER.rain), true);
  assert.equal(L.clashesWithRain('16:00', L.WEATHER.rain), false);
  assert.equal(L.clashesWithRain('10:00', L.WEATHER.clear), false);
});

test('S2: 달로 계절을 정한다', () => {
  assert.equal(L.seasonOf(12), '겨울');
  assert.equal(L.seasonOf(10), '가을');
});

test('S2: 계절에 맞는 오름을 먼저 고른다 (실제 oreums.json)', async () => {
  const { readFile } = await import('node:fs/promises');
  const oreums = JSON.parse(await readFile(new URL('../oreums.json', import.meta.url), 'utf8'));
  assert.equal(L.seasonalPicks(oreums, 12)[0].name, '성산일출봉');   // 겨울(해돋이)
  assert.equal(L.walkTotal(oreums[0]), 60);                           // 편도 30분 → 왕복 60분
});
