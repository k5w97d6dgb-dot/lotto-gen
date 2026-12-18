/* lotto-gen 스모크 테스트 — 외부 의존성 없이 `node --test` 로 실행.
 *
 *   cd projects/lotto-gen && node --test tests/*.test.mjs
 *
 * 대상은 calc.js(LottoCore) 의 순수 생성·검증 함수뿐이다. 화면(DOM)은 브라우저에서 확인한다.
 * 난수는 `createRandomBelow(getWord)` 주입구로 시드를 고정한다(고정 시드 = 같은 결과).
 * 기대값 근거: 1~45 중 6개 조합 = C(45,6) = 8,145,060 (1등 확률 1/8,145,060).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../calc.js');

const UINT32_SPACE = 4294967296;
/* [0, n) 균등 추출의 편향 구간 경계: floor(2^32 / n) * n (n=45 이면 4,294,967,265) */
const limitFor = (n) => Math.floor(UINT32_SPACE / n) * n;

/* 시드 고정 난수원 (LCG). 같은 시드면 같은 번호가 나온다. */
function seededRng(seed) {
  let s = seed >>> 0;
  return L.createRandomBelow(() => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s;
  });
}

test('조합 수: C(45,6)=8,145,060 · 포함/제외 반영 C(42,4)=111,930', () => {
  assert.equal(L.combinationCount(45, 6), 8145060);
  assert.equal(L.combinationCount(42, 4), 111930);
  assert.equal(L.combinationCount(43, 5), 962598);
  assert.equal(L.combinationCount(6, 6), 1);
  assert.equal(L.combinationCount(5, 6), 0);
});

test('검증: 포함수·제외수 충돌·초과·잔여 부족을 모두 잡는다', () => {
  // 같은 번호를 포함수와 제외수에 함께 → 오류
  const overlap = L.validate({ include: [7], exclude: [7] });
  assert.equal(overlap.ok, false);
  assert.match(overlap.errors[0], /함께 넣을 수 없습니다/);

  // 포함수 최대 5개 (6개는 불가)
  assert.equal(L.validate({ include: [1, 2, 3, 4, 5] }).ok, true);
  assert.equal(L.validate({ include: [1, 2, 3, 4, 5, 6] }).ok, false);

  // 제외수 39개까지(6개 잔여) → 가능, 남은 6개로 1조합
  const ex39 = L.validate({ exclude: Array.from({ length: 39 }, (_, i) => i + 1) });
  assert.equal(ex39.ok, true);
  assert.equal(ex39.poolSize, 6);
  assert.equal(ex39.combos, 1);

  // 제외수 40개 → 상한(39개)을 넘으므로 거부 (남은 번호 5개로는 6개를 뽑을 수 없음)
  const ex40 = L.validate({ exclude: Array.from({ length: 40 }, (_, i) => i + 1) });
  assert.equal(ex40.ok, false);
  assert.match(ex40.errors[0], /제외수는 최대 39개까지/);
  assert.equal(ex40.poolSize, 5);

  // 경계: 포함수 5 + 제외수 39 로 남는 번호가 6번 하나뿐이어도 성립한다(조합 1가지)
  const edge = L.validate({ include: [1, 2, 3, 4, 5], exclude: Array.from({ length: 39 }, (_, i) => i + 7) });
  assert.equal(edge.ok, true);
  assert.equal(edge.availableSize, 1);
  assert.equal(edge.combos, 1);
});

test('고정 시드 추첨: 포함수 유지·제외수 배제·정렬·보너스 규칙', () => {
  const rng = seededRng(20261218);
  const game = L.drawGame({ include: [7, 13], exclude: [44], bonus: true }, rng);

  assert.equal(game.main.length, 6);
  assert.deepEqual([...game.main].sort((a, b) => a - b), game.main, '오름차순 정렬');
  assert.equal(new Set(game.main).size, 6, '중복 없음');
  assert.ok(game.main.includes(7) && game.main.includes(13), '포함수 반드시 포함');
  assert.ok(!game.main.includes(44), '제외수 절대 미포함');
  assert.ok(game.main.every((n) => n >= 1 && n <= 45));
  assert.ok(game.bonus !== null && game.bonus !== 44, '보너스는 제외수를 피한다');
  assert.ok(!game.main.includes(game.bonus), '보너스는 본번호와 겹치지 않는다');

  // 같은 시드면 같은 결과 (재현 가능)
  const again = L.drawGame({ include: [7, 13], exclude: [44], bonus: true }, seededRng(20261218));
  assert.deepEqual(again, game);
});

test('게임 수만큼 뽑고 조합이 겹치지 않는다 (avoidDup, 시드 고정)', () => {
  const res = L.generateGames({ count: 5, include: [7, 13], exclude: [44], bonus: true }, seededRng(777));
  assert.equal(res.games.length, 5);
  assert.equal(res.requested, 5);
  assert.equal(res.uniquePossible, true); // C(42,4)=111,930 조합 >> 5게임
  assert.equal(res.allUnique, true);
  assert.equal(res.distinct, 5);
  const keys = res.games.map((g) => g.main.join('-'));
  assert.equal(new Set(keys).size, 5, '서로 다른 조합 5개');
  for (const g of res.games) {
    assert.ok(g.main.includes(7) && g.main.includes(13) && !g.main.includes(44));
  }

  // 조합이 1가지뿐이면 게임이 겹치는 것이 불가피하고, 그 사실을 결과에 담는다
  const tight = L.generateGames(
    { count: 3, exclude: Array.from({ length: 39 }, (_, i) => i + 1) }, seededRng(5));
  assert.equal(tight.space, 1);
  assert.equal(tight.uniquePossible, false);
  assert.equal(tight.games.length, 3);
  assert.equal(tight.allUnique, false);
});

test('난수 균등 추출: 편향 구간 값은 버리고 다시 뽑는다 (거부 샘플링)', () => {
  // n=45 이면 4,294,967,265 이상 31개 값이 편향 구간 → 버린다
  const calls = [];
  const words = [4294967295, 4294967265 - 1, 0];
  const rng = L.createRandomBelow(() => { const w = words[calls.length]; calls.push(w); return w; });
  const value = rng(45);
  assert.equal(value, (4294967264) % 45);
  assert.equal(calls.length, 2, '편향 값 1회는 버리고 두 번째 값 사용');
  assert.equal(rng.stats.rejected, 1);
  assert.equal(rng.stats.calls, 2);
  assert.equal(limitFor(45), 4294967265, '거부 경계 상수 확인');
});

test('난수원 고장: 같은 구간에 64회 연속 걸리면 편향값 대신 오류를 던진다', () => {
  const rng = L.createRandomBelow(() => 4294967295); // 항상 편향 구간
  assert.throws(() => rng(45), (err) => {
    assert.equal(err.code, 'ERR_RNG_REJECTED');
    assert.match(err.message, /난수원이 비정상입니다/);
    return true;
  });
  // size 1 이하는 난수를 쓰지 않는다
  assert.equal(L.createRandomBelow(() => 4294967295)(1), 0);
});

test('비복원 추출·표기: 순서는 달라도 원소는 배열에서만 나온다', () => {
  const picked = L.sampleWithoutReplacement([1, 2, 3, 4, 5], 3, seededRng(42));
  assert.equal(picked.length, 3);
  assert.equal(new Set(picked).size, 3);
  assert.ok(picked.every((n) => [1, 2, 3, 4, 5].includes(n)));

  const game = { main: [3, 7, 12, 21, 33, 44], bonus: 9 };
  assert.equal(L.formatGameLine(game, 0), '1게임 03 07 12 21 33 44 + 보너스 09');
  const text = L.formatGamesText([game], { include: [7], exclude: [45] });
  assert.match(text, /로또 6\/45 번호 1게임/);
  assert.match(text, /1등 확률 1\/8,145,060/);
  assert.match(text, /포함수: 07/);
  assert.match(text, /제외수: 45/);
});
