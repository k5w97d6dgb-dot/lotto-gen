/* 로또 6/45 번호 생성기 — 순수 생성·검증 로직 (DOM 의존 0).
   브라우저에서는 <script src="calc.js"> 로 먼저 불러 `LottoCore` 전역을 만들고,
   Node 에서는 require('./calc.js') 로 그대로 테스트한다(외부 의존성 없음).
   난수는 crypto.getRandomValues 만 쓰며, `createRandomBelow(getWord)` 주입구로
   시드를 고정한 테스트가 가능하다. Math.random 호출은 0건. */
var LottoCore = (function () {
  var MAX_NUM = 45;
  var PICK = 6;
  var MAX_INCLUDE = 5;
  var MAX_EXCLUDE = MAX_NUM - PICK; /* 39 — 최소 6개는 남아야 한다 */
  var MAX_GAMES = 10;
  var UINT32_SPACE = 4294967296;

  /* 동행복권 로또 6/45 공식 번호대 색상.
     노랑 1~10 · 파랑 11~20 · 빨강 21~30 · 회색 31~40 · 초록 41~45.
     숫자 글자는 각 배경에서 대비 6.6:1 이상이 나오는 짙은 색을 쓴다. */
  var BANDS = [
    { key: 'yellow', label: '노랑', min: 1, max: 10, bg: '#fbc400', fg: '#241a00' },
    { key: 'blue', label: '파랑', min: 11, max: 20, bg: '#69c8f2', fg: '#03202e' },
    { key: 'red', label: '빨강', min: 21, max: 30, bg: '#ff7272', fg: '#380404' },
    { key: 'gray', label: '회색', min: 31, max: 40, bg: '#aaaaaa', fg: '#14181f' },
    { key: 'green', label: '초록', min: 41, max: 45, bg: '#b0d840', fg: '#16260a' }
  ];

  function toInt(v, fallback) {
    var n = Math.round(Number(v));
    if (!isFinite(n)) return typeof fallback === 'number' ? fallback : 0;
    return n;
  }

  function numAsc(a, b) { return a - b; }

  function pad2(n) {
    var v = toInt(n);
    return v < 10 ? '0' + v : String(v);
  }

  function keyOf(main) {
    return (main || []).join('-');
  }

  /* 동행복권 번호대 찾기 (1~45 밖이면 null) */
  function bandOf(n) {
    var v = toInt(n, -1);
    for (var i = 0; i < BANDS.length; i++) {
      if (v >= BANDS[i].min && v <= BANDS[i].max) return BANDS[i];
    }
    return null;
  }

  /* n개 중 k개를 고르는 조합의 수 (정수) */
  function combinationCount(n, k) {
    var N = toInt(n, 0);
    var K = toInt(k, 0);
    if (N < 0 || K < 0 || K > N) return 0;
    K = Math.min(K, N - K);
    var r = 1;
    for (var i = 1; i <= K; i++) r = r * (N - K + i) / i;
    return Math.round(r);
  }

  /* 1~45 안의 값만 남기고 중복 제거·오름차순 정렬 */
  function normList(list) {
    var seen = {};
    var out = [];
    (list || []).forEach(function (v) {
      var n = Math.round(Number(v));
      if (isFinite(n) && n >= 1 && n <= MAX_NUM && !seen[n]) {
        seen[n] = 1;
        out.push(n);
      }
    });
    return out.sort(numAsc);
  }

  function poolOf(exclude) {
    var out = [];
    var ex = normList(exclude);
    for (var n = 1; n <= MAX_NUM; n++) if (ex.indexOf(n) < 0) out.push(n);
    return out;
  }

  /* 포함수·제외수 검증: 충돌(같은 번호), 초과, 남는 번호 부족 */
  function validate(opts) {
    var o = opts || {};
    var include = normList(o.include);
    var exclude = normList(o.exclude);
    var errors = [];

    var overlap = include.filter(function (n) { return exclude.indexOf(n) >= 0; });
    if (overlap.length) {
      errors.push('같은 번호를 포함수와 제외수에 함께 넣을 수 없습니다: ' + overlap.join(', '));
    }
    if (include.length > MAX_INCLUDE) {
      errors.push('포함수(고정수)는 최대 ' + MAX_INCLUDE + '개까지 고를 수 있습니다. (' + include.length + '개 선택)');
    }
    if (exclude.length > MAX_EXCLUDE) {
      errors.push('제외수는 최대 ' + MAX_EXCLUDE + '개까지 고를 수 있습니다. 적어도 6개는 남아 있어야 합니다. (' + exclude.length + '개 선택)');
    }

    var pool = poolOf(exclude);
    if (pool.length < PICK) {
      errors.push('제외수가 너무 많습니다. 남은 번호가 ' + pool.length + '개뿐이라 6개를 뽑을 수 없습니다.');
    }
    var available = pool.filter(function (n) { return include.indexOf(n) < 0; });
    var need = PICK - include.length;
    if (need > available.length) {
      errors.push('포함수와 제외수를 합치면 남는 번호가 모자랍니다. ' + need + '개가 더 필요한데 ' + available.length + '개만 남습니다.');
    }

    var combos = errors.length ? 0 : combinationCount(available.length, need);
    return {
      ok: errors.length === 0,
      errors: errors,
      include: include,
      exclude: exclude,
      pool: pool,
      poolSize: pool.length,
      includeCount: include.length,
      excludeCount: exclude.length,
      availableSize: available.length,
      combos: combos
    };
  }

  /* crypto.getRandomValues로 32비트 워드 하나 */
  function cryptoWord() {
    if (typeof crypto === 'undefined' || !crypto || typeof crypto.getRandomValues !== 'function') {
      throw new Error('이 브라우저는 암호학적 난수(crypto.getRandomValues)를 지원하지 않아 번호를 뽑을 수 없습니다.');
    }
    var buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0];
  }

  /* [0, n) 균등 정수 — rejection sampling.
     2^32을 n으로 나눈 나머지 구간(편향 구간)에 걸린 값은 버리고 다시 뽑는다.
     편향 구간만 연속으로 나오는 일은 정상 난수원에서는 사실상 일어나지 않는다.
     그런 일이 생기면 난수원이 고장 난 것이므로, 편향된 값(word % size)을 결과로
     쓰지 않고 오류를 던져 화면에서 다시 시도하도록 안내한다. */
  var MAX_REJECT_TRIES = 64;

  function rngFailureError(size) {
    var err = new Error('난수원이 비정상입니다. 같은 구간에 ' + MAX_REJECT_TRIES +
      '번 연속 걸려 번호를 뽑지 못했습니다. 새로고침 후 다시 시도해 주세요. (오류 코드 RNG-REJECT, n=' + size + ')');
    err.code = 'ERR_RNG_REJECTED';
    return err;
  }

  function createRandomBelow(getWord) {
    var src = getWord || cryptoWord;
    var stats = { calls: 0, rejected: 0 };
    var fn = function (n) {
      var size = Math.floor(Number(n));
      if (!(size > 0)) return 0;
      if (size === 1) return 0;
      var limit = Math.floor(UINT32_SPACE / size) * size;
      var guard = 0;
      var word;
      do {
        word = src();
        stats.calls++;
        if (word >= limit) {
          stats.rejected++;
          guard++;
          if (guard >= MAX_REJECT_TRIES) throw rngFailureError(size);
        }
      } while (word >= limit);
      return word % size;
    };
    fn.stats = stats;
    return fn;
  }

  var randomBelow = createRandomBelow(cryptoWord);

  /* 배열에서 k개를 균등하게 비복원 추출 (부분 Fisher–Yates) */
  function sampleWithoutReplacement(arr, k, rng) {
    var a = (arr || []).slice();
    var r = rng || randomBelow;
    var take = Math.min(toInt(k, 0), a.length);
    var out = [];
    for (var i = 0; i < take; i++) {
      var j = i + r(a.length - i);
      var t = a[i];
      a[i] = a[j];
      a[j] = t;
      out.push(a[i]);
    }
    return out;
  }

  /* 한 게임 추첨: 포함수는 반드시 넣고, 제외수는 빼고, 6개 오름차순 */
  function drawGame(opts, rng) {
    var o = opts || {};
    var r = rng || randomBelow;
    var v = validate({ include: o.include, exclude: o.exclude });
    if (!v.ok) throw new Error(v.errors[0]);

    var available = v.pool.filter(function (n) { return v.include.indexOf(n) < 0; });
    var need = PICK - v.include.length;
    var picked = sampleWithoutReplacement(available, need, r);
    var main = v.include.concat(picked).sort(numAsc);

    var bonus = null;
    if (o.bonus) {
      var rest = v.pool.filter(function (n) { return main.indexOf(n) < 0; });
      if (rest.length) bonus = rest[r(rest.length)];
    }
    return { main: main, bonus: bonus };
  }

  /* 여러 게임 추첨. avoidDup이면 같은 6개 조합이 다시 나오지 않게 재추첨한다.
     가능한 조합 수가 게임 수보다 적으면 겹치는 것이 불가피하므로 그대로 두고 알린다. */
  function generateGames(opts, rng) {
    var o = opts || {};
    var r = rng || randomBelow;
    var count = Math.min(MAX_GAMES, Math.max(1, toInt(o.count, 5)));
    var avoid = o.avoidDup !== false;
    var bonus = !!o.bonus;

    var v = validate({ include: o.include, exclude: o.exclude });
    if (!v.ok) throw new Error(v.errors[0]);

    var space = v.combos;
    var uniquePossible = space >= count;
    var games = [];
    var used = {};

    for (var i = 0; i < count; i++) {
      var game = drawGame({ include: v.include, exclude: v.exclude, bonus: bonus }, r);
      if (avoid && uniquePossible) {
        var tries = 0;
        while (used[keyOf(game.main)] && tries < 400) {
          game = drawGame({ include: v.include, exclude: v.exclude, bonus: bonus }, r);
          tries++;
        }
      }
      used[keyOf(game.main)] = (used[keyOf(game.main)] || 0) + 1;
      games.push(game);
    }

    var distinct = 0;
    for (var k in used) if (Object.prototype.hasOwnProperty.call(used, k)) distinct++;

    return {
      games: games,
      requested: count,
      distinct: distinct,
      space: space,
      uniquePossible: uniquePossible,
      allUnique: distinct === count,
      avoidDup: avoid
    };
  }

  function sumOf(main) {
    var s = 0;
    (main || []).forEach(function (n) { s += toInt(n); });
    return s;
  }

  function oddCount(main) {
    var c = 0;
    (main || []).forEach(function (n) { if (toInt(n) % 2 === 1) c++; });
    return c;
  }

  /* 한 줄 표기: "3게임 03 07 12 21 33 44 + 보너스 09" */
  function formatGameLine(game, index, opts) {
    var o = opts || {};
    var main = (game && game.main) || [];
    var line = (toInt(index, 0) + 1) + '게임 ' + main.map(pad2).join(' ');
    if (game && game.bonus !== null && game.bonus !== undefined) {
      line += ' + 보너스 ' + pad2(game.bonus);
    }
    if (o.withSum) line += '  (합계 ' + sumOf(main) + ')';
    return line;
  }

  /* 복사·저장용 전체 텍스트 */
  function formatGamesText(games, opts) {
    var o = opts || {};
    var list = games || [];
    var lines = [];
    lines.push('로또 6/45 번호 ' + list.length + '게임');
    if (o.stamp) lines.push('생성: ' + o.stamp);
    if (o.include && o.include.length) lines.push('포함수: ' + o.include.map(pad2).join(' '));
    if (o.exclude && o.exclude.length) lines.push('제외수: ' + o.exclude.map(pad2).join(' '));
    lines.push('');
    for (var i = 0; i < list.length; i++) lines.push(formatGameLine(list[i], i));
    lines.push('');
    lines.push('※ 100% 브라우저에서 무작위로 뽑은 번호입니다. 당첨을 예측하거나 보장하지 않습니다.');
    lines.push('※ 1등 확률 1/8,145,060 (1~45 중 6개 조합 8,145,060가지)');
    return lines.join('\n');
  }

  return {
    MAX_NUM: MAX_NUM,
    PICK: PICK,
    MAX_INCLUDE: MAX_INCLUDE,
    MAX_EXCLUDE: MAX_EXCLUDE,
    MAX_GAMES: MAX_GAMES,
    MAX_REJECT_TRIES: MAX_REJECT_TRIES,
    BANDS: BANDS,
    bandOf: bandOf,
    toInt: toInt,
    pad2: pad2,
    keyOf: keyOf,
    combinationCount: combinationCount,
    normList: normList,
    poolOf: poolOf,
    validate: validate,
    createRandomBelow: createRandomBelow,
    randomBelow: randomBelow,
    sampleWithoutReplacement: sampleWithoutReplacement,
    drawGame: drawGame,
    generateGames: generateGames,
    sumOf: sumOf,
    oddCount: oddCount,
    formatGameLine: formatGameLine,
    formatGamesText: formatGamesText
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = LottoCore;
