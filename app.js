/* 로또 6/45 번호 생성기 — 100% 브라우저 로컬 처리(crypto.getRandomValues).
   서버 전송·외부 라이브러리 없음. Math.random은 한 번도 쓰지 않습니다. */
'use strict';

/* ============================================================
   1) 순수 계산 로직 (DOM 없이 단위 테스트 가능)
   ============================================================ */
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

/* ============================================================
   2) 화면 (DOM) — 로컬에서만 동작
   ============================================================ */
(function () {
  if (typeof document === 'undefined') return;

  var C = LottoCore;
  var state = {
    mode: 'include',
    include: [],
    exclude: [],
    count: 5,
    bonus: true,
    avoidDup: true,
    games: [],
    generatedAt: null
  };

  var el = {};
  var padButtons = [];
  var toastTimer = null;

  function $(id) { return document.getElementById(id); }

  /* ---------- 토스트 ---------- */
  function showToast(message, isError) {
    if (!el.toast) return;
    el.toast.textContent = message;
    el.toast.hidden = false;
    el.toast.className = 'toast' + (isError ? ' err' : '');
    if (toastTimer && typeof window !== 'undefined') window.clearTimeout(toastTimer);
    if (typeof window !== 'undefined' && window.setTimeout) {
      toastTimer = window.setTimeout(function () { el.toast.hidden = true; }, 3000);
    }
  }

  /* ---------- 45개 번호판 ---------- */
  function buildPad() {
    el.numPad.textContent = '';
    padButtons = [];
    for (var n = 1; n <= C.MAX_NUM; n++) {
      var band = C.bandOf(n);
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'num-btn band-' + (band ? band.key : 'none');
      btn.setAttribute('data-num', String(n));
      btn.setAttribute('aria-pressed', 'false');

      var num = document.createElement('span');
      num.className = 'num-text';
      num.textContent = String(n);
      var dot = document.createElement('span');
      dot.className = 'num-dot';
      dot.setAttribute('aria-hidden', 'true');

      btn.appendChild(num);
      btn.appendChild(dot);
      btn.addEventListener('click', onNumberClick(n));
      el.numPad.appendChild(btn);
      padButtons.push(btn);
    }
  }

  function onNumberClick(n) {
    return function () {
      var inc = state.include;
      var exc = state.exclude;
      var inInc = inc.indexOf(n) >= 0;
      var inExc = exc.indexOf(n) >= 0;

      if (state.mode === 'include') {
        if (inInc) {
          state.include = inc.filter(function (v) { return v !== n; });
        } else {
          if (inc.length >= C.MAX_INCLUDE) {
            showToast('포함수는 최대 ' + C.MAX_INCLUDE + '개까지 고를 수 있습니다.', true);
            return;
          }
          if (inExc) {
            state.exclude = exc.filter(function (v) { return v !== n; });
            showToast(n + '번을 제외수에서 빼고 포함수로 옮겼습니다.');
          }
          state.include = inc.concat([n]).sort(function (a, b) { return a - b; });
        }
      } else {
        if (inExc) {
          state.exclude = exc.filter(function (v) { return v !== n; });
        } else {
          if (exc.length >= C.MAX_EXCLUDE) {
            showToast('제외수는 최대 ' + C.MAX_EXCLUDE + '개까지입니다. 적어도 6개는 남겨야 합니다.', true);
            return;
          }
          if (inInc) {
            state.include = inc.filter(function (v) { return v !== n; });
            showToast(n + '번을 포함수에서 빼고 제외수로 옮겼습니다.');
          }
          state.exclude = exc.concat([n]).sort(function (a, b) { return a - b; });
        }
      }
      render();
    };
  }

  /* ---------- 상태 표시 ---------- */
  function renderPad() {
    for (var i = 0; i < padButtons.length; i++) {
      var n = i + 1;
      var btn = padButtons[i];
      var band = C.bandOf(n);
      var inInc = state.include.indexOf(n) >= 0;
      var inExc = state.exclude.indexOf(n) >= 0;
      if (inInc) btn.classList.add('is-include');
      else btn.classList.remove('is-include');
      if (inExc) btn.classList.add('is-exclude');
      else btn.classList.remove('is-exclude');
      btn.setAttribute('aria-pressed', (inInc || inExc) ? 'true' : 'false');
      btn.setAttribute('aria-label',
        n + '번 ' + (band ? band.label + ' ' : '') +
        (inInc ? '· 포함수로 선택됨' : inExc ? '· 제외수로 선택됨' : '· 선택 안 됨'));
    }
  }

  function renderChips() {
    el.includeChips.textContent = '';
    el.excludeChips.textContent = '';
    var i;
    if (!state.include.length) {
      var emptyInc = document.createElement('span');
      emptyInc.className = 'pick-empty';
      emptyInc.textContent = '없음';
      el.includeChips.appendChild(emptyInc);
    }
    for (i = 0; i < state.include.length; i++) {
      el.includeChips.appendChild(pickChip(state.include[i], 'include'));
    }
    if (!state.exclude.length) {
      var emptyExc = document.createElement('span');
      emptyExc.className = 'pick-empty';
      emptyExc.textContent = '없음';
      el.excludeChips.appendChild(emptyExc);
    }
    for (i = 0; i < state.exclude.length; i++) {
      el.excludeChips.appendChild(pickChip(state.exclude[i], 'exclude'));
    }
    el.includeCount.textContent = String(state.include.length);
    el.excludeCount.textContent = String(state.exclude.length);
  }

  function pickChip(n, kind) {
    var band = C.bandOf(n);
    var chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'pick-chip ' + (kind === 'include' ? 'is-include' : 'is-exclude') +
      ' band-' + (band ? band.key : 'none');
    chip.setAttribute('data-num', String(n));
    chip.setAttribute('aria-label', n + '번 ' + (kind === 'include' ? '포함수' : '제외수') + ' 해제');
    chip.textContent = String(n);
    chip.addEventListener('click', function () {
      if (kind === 'include') state.include = state.include.filter(function (v) { return v !== n; });
      else state.exclude = state.exclude.filter(function (v) { return v !== n; });
      render();
    });
    return chip;
  }

  function renderMode() {
    var chips = document.querySelectorAll('[data-mode]');
    for (var i = 0; i < chips.length; i++) {
      var active = chips[i].getAttribute('data-mode') === state.mode;
      if (active) chips[i].classList.add('is-active');
      else chips[i].classList.remove('is-active');
      chips[i].setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    el.numPad.setAttribute('data-mode', state.mode);
    el.modeHint.textContent = state.mode === 'include'
      ? '번호를 누르면 모든 게임에 반드시 들어가는 포함수(고정수)가 됩니다. 최대 ' + C.MAX_INCLUDE + '개.'
      : '번호를 누르면 어떤 게임에도 나오지 않는 제외수가 됩니다. 최대 ' + C.MAX_EXCLUDE + '개, 6개는 남겨야 합니다.';
  }

  function renderCount() {
    var chips = document.querySelectorAll('[data-count]');
    for (var i = 0; i < chips.length; i++) {
      var active = C.toInt(chips[i].getAttribute('data-count'), 0) === state.count;
      if (active) chips[i].classList.add('is-active');
      else chips[i].classList.remove('is-active');
      chips[i].setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    el.gameCountLabel.textContent = state.count + '게임';
  }

  function renderMeta() {
    var v = C.validate({ include: state.include, exclude: state.exclude });
    el.generateBtn.disabled = !v.ok;

    if (v.ok) {
      el.validationMsg.hidden = true;
      el.validationMsg.textContent = '';
      var parts = [];
      parts.push('뽑을 수 있는 조합 ' + v.combos.toLocaleString('ko-KR') + '가지');
      parts.push('남은 번호 ' + v.availableSize + '개');
      el.spaceInfo.textContent = parts.join(' · ') +
        (v.combos < state.count ? ' — 게임 수보다 조합이 적어 같은 조합이 나올 수 있습니다.' : '');
    } else {
      el.validationMsg.hidden = false;
      el.validationMsg.textContent = v.errors[0];
      el.spaceInfo.textContent = '설정을 확인해 주세요.';
    }
  }

  function render() {
    renderPad();
    renderChips();
    renderMode();
    renderCount();
    renderMeta();
  }

  /* ---------- 결과 ---------- */
  function ballEl(n, extraClass) {
    var band = C.bandOf(n);
    var b = document.createElement('span');
    b.className = 'ball band-' + (band ? band.key : 'none') + (extraClass ? ' ' + extraClass : '');
    b.textContent = String(n);
    b.setAttribute('aria-label', n + '번' + (band ? ' ' + band.label : ''));
    return b;
  }

  function stampOf(d) {
    function p(v) { return v < 10 ? '0' + v : String(v); }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function fileStampOf(d) {
    function p(v) { return v < 10 ? '0' + v : String(v); }
    return '' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }

  function renderGames(res) {
    el.gameList.textContent = '';
    for (var i = 0; i < res.games.length; i++) {
      el.gameList.appendChild(gameRow(res.games[i], i));
    }
    el.results.hidden = false;
    if (el.resultsEmpty) el.resultsEmpty.hidden = true;
    el.resultNote.textContent = resultNote(res);
  }

  function gameRow(game, index) {
    var li = document.createElement('li');
    li.className = 'game-row';

    var no = document.createElement('span');
    no.className = 'game-no';
    no.textContent = (index + 1) + '게임';

    var balls = document.createElement('span');
    balls.className = 'ball-row';
    for (var i = 0; i < game.main.length; i++) balls.appendChild(ballEl(game.main[i]));
    if (game.bonus !== null && game.bonus !== undefined) {
      var plus = document.createElement('span');
      plus.className = 'ball-plus';
      plus.setAttribute('aria-hidden', 'true');
      plus.textContent = '+';
      balls.appendChild(plus);
      balls.appendChild(ballEl(game.bonus, 'is-bonus'));
    }

    var meta = document.createElement('span');
    meta.className = 'game-meta';
    meta.textContent = '합계 ' + C.sumOf(game.main) + ' · 홀 ' + C.oddCount(game.main) + ' 짝 ' + (C.PICK - C.oddCount(game.main));

    var copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'mini-btn copy-btn';
    copy.textContent = '복사';
    copy.setAttribute('aria-label', (index + 1) + '게임 번호 복사');
    copy.addEventListener('click', function () {
      copyText(C.formatGameLine(game, index), (index + 1) + '게임 번호를 복사했습니다.');
    });

    li.appendChild(no);
    li.appendChild(balls);
    li.appendChild(meta);
    li.appendChild(copy);
    return li;
  }

  function resultNote(res) {
    if (!res.uniquePossible) {
      return '가능한 조합이 ' + res.space.toLocaleString('ko-KR') + '가지뿐이라 게임 간 같은 조합이 나올 수 있습니다.';
    }
    if (!res.avoidDup) {
      return '게임마다 완전히 독립적으로 추첨했습니다. 같은 조합이 나올 수도 있습니다.';
    }
    if (!res.allUnique) {
      return '같은 조합을 피하려 했지만 일부 게임이 겹쳤습니다. 한 번 더 뽑아 보세요.';
    }
    return '각 게임은 같은 조건에서 독립적으로 추첨했고, 6개 조합이 겹치지 않습니다.';
  }

  /* ---------- 복사·저장 ---------- */
  function copyText(value, successMessage) {
    if (!value) {
      showToast('복사할 내용이 없습니다.', true);
      return;
    }
    var ok = false;
    try {
      if (typeof navigator !== 'undefined' && navigator && navigator.clipboard &&
          typeof navigator.clipboard.writeText === 'function' &&
          (typeof window === 'undefined' || window.isSecureContext)) {
        var p = navigator.clipboard.writeText(value);
        if (p && typeof p.then === 'function') {
          p.then(null, function () { showToast('복사하지 못했습니다. 직접 선택해 복사해 주세요.', true); });
        }
        ok = true;
      }
    } catch (e) { ok = false; }

    if (!ok) {
      try {
        var area = document.createElement('textarea');
        area.value = value;
        area.setAttribute('readonly', '');
        area.className = 'visually-hidden';
        document.body.appendChild(area);
        area.select();
        ok = document.execCommand ? document.execCommand('copy') : false;
        document.body.removeChild(area);
      } catch (e2) { ok = false; }
    }
    showToast(ok ? successMessage : '복사하지 못했습니다. 직접 선택해 복사해 주세요.', !ok);
  }

  function saveTxt() {
    if (!state.games.length) {
      showToast('저장할 결과가 없습니다. 먼저 번호를 뽑아 주세요.', true);
      return;
    }
    var now = new Date();
    var text = C.formatGamesText(state.games, {
      stamp: stampOf(now),
      include: state.include,
      exclude: state.exclude
    });
    try {
      var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'lotto-' + fileStampOf(now) + '.txt';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      showToast('TXT 파일로 저장했습니다.');
    } catch (e) {
      showToast('파일로 저장하지 못했습니다. 전체 복사로 붙여넣어 주세요.', true);
    }
  }

  /* ---------- 추첨 ---------- */
  function generate() {
    var res;
    try {
      res = C.generateGames({
        count: state.count,
        include: state.include,
        exclude: state.exclude,
        bonus: state.bonus,
        avoidDup: state.avoidDup
      });
    } catch (e) {
      var msg = e && e.message ? e.message : '번호를 뽑지 못했습니다.';
      showRngError(msg);
      showToast('번호를 뽑지 못했습니다. 화면 안내를 확인해 주세요.', true);
      return;
    }
    showRngError('');
    state.games = res.games;
    state.generatedAt = new Date();
    renderGames(res);
    var at = $('generatedAt');
    if (at) at.textContent = stampOf(state.generatedAt) + ' 생성';
    showToast(res.games.length + '게임을 뽑았습니다.');
  }

  /* 난수 오류처럼 결과를 만들 수 없을 때 화면에 남는 안전 안내 */
  function showRngError(message) {
    if (!el.rngError) return;
    if (message) {
      el.rngError.hidden = false;
      el.rngError.textContent = message + ' 새로고침한 뒤 다시 시도해 주세요.';
    } else {
      el.rngError.hidden = true;
      el.rngError.textContent = '';
    }
  }

  function bindCountChip(chip) {
    chip.addEventListener('click', function () {
      var v = C.toInt(chip.getAttribute('data-count'), 5);
      state.count = Math.min(C.MAX_GAMES, Math.max(1, v));
      render();
    });
  }

  function bindModeChip(chip) {
    chip.addEventListener('click', function () {
      state.mode = chip.getAttribute('data-mode') === 'exclude' ? 'exclude' : 'include';
      render();
    });
  }

  /* ---------- 시작 ---------- */
  function init() {
    el = {
      themeToggle: $('themeToggle'),
      countChips: $('countChips'),
      modeChips: $('modeChips'),
      numPad: $('numPad'),
      includeChips: $('includeChips'),
      excludeChips: $('excludeChips'),
      includeCount: $('includeCount'),
      excludeCount: $('excludeCount'),
      modeHint: $('modeHint'),
      gameCountLabel: $('gameCountLabel'),
      bonusToggle: $('bonusToggle'),
      avoidToggle: $('avoidToggle'),
      spaceInfo: $('spaceInfo'),
      validationMsg: $('validationMsg'),
      rngError: $('rngError'),
      generateBtn: $('generateBtn'),
      respinBtn: $('respinBtn'),
      results: $('results'),
      resultsEmpty: $('resultsEmpty'),
      gameList: $('gameList'),
      resultNote: $('resultNote'),
      copyAllBtn: $('copyAllBtn'),
      saveTxtBtn: $('saveTxtBtn'),
      toast: $('toast'),
      year: $('year')
    };

    if (el.year) el.year.textContent = String(new Date().getFullYear());

    buildPad();

    var counts = document.querySelectorAll('[data-count]');
    for (var i = 0; i < counts.length; i++) bindCountChip(counts[i]);

    var modes = document.querySelectorAll('[data-mode]');
    for (var j = 0; j < modes.length; j++) bindModeChip(modes[j]);

    if (el.bonusToggle) {
      state.bonus = !!el.bonusToggle.checked;
      el.bonusToggle.addEventListener('change', function () {
        state.bonus = !!el.bonusToggle.checked;
      });
    }
    if (el.avoidToggle) {
      state.avoidDup = !!el.avoidToggle.checked;
      el.avoidToggle.addEventListener('change', function () {
        state.avoidDup = !!el.avoidToggle.checked;
      });
    }

    if (el.generateBtn) el.generateBtn.addEventListener('click', generate);
    if (el.respinBtn) el.respinBtn.addEventListener('click', generate);
    if (el.copyAllBtn) {
      el.copyAllBtn.addEventListener('click', function () {
        if (!state.games.length) {
          showToast('복사할 결과가 없습니다. 먼저 번호를 뽑아 주세요.', true);
          return;
        }
        copyText(C.formatGamesText(state.games, {
          stamp: state.generatedAt ? stampOf(state.generatedAt) : '',
          include: state.include,
          exclude: state.exclude
        }), '전체 게임을 복사했습니다.');
      });
    }
    if (el.saveTxtBtn) el.saveTxtBtn.addEventListener('click', saveTxt);

    if (el.themeToggle) {
      el.themeToggle.addEventListener('click', function () {
        var root = document.documentElement;
        var dark = root.getAttribute('data-theme') === 'dark';
        if (!root.getAttribute('data-theme')) {
          dark = typeof window !== 'undefined' && window.matchMedia &&
            window.matchMedia('(prefers-color-scheme: dark)').matches;
        }
        root.setAttribute('data-theme', dark ? 'light' : 'dark');
        el.themeToggle.setAttribute('aria-label',
          (dark ? '라이트' : '다크') + ' 테마로 전환');
      });
    }

    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
