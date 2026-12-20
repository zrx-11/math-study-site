/* ==========================================================================
   site.js — 阅读体验与交互（原生实现，零依赖）
   主题切换 · 学习进度 · 侧栏抽屉 · 目录高亮 · 阅读进度 · 代码复制 · 自测引擎 · 速通打卡
   ========================================================================== */
(function () {
  'use strict';
  var doc = document, root = doc.documentElement, win = window;
  if (!doc.addEventListener) return;

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 隐私模式等场景下静默降级 */ } }
  function ssGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* 同上 */ } }
  function all(sel, el) { return Array.prototype.slice.call((el || doc).querySelectorAll(sel)); }
  function on(el, ev, fn, opt) { if (el) el.addEventListener(ev, fn, opt); }

  /* ---------- 主题 ---------- */
  var THEME_KEY = 'ics-theme', mq = win.matchMedia && win.matchMedia('(prefers-color-scheme: dark)');
  function systemTheme() { return mq && mq.matches ? 'dark' : 'light'; }
  function applyTheme(t) { root.setAttribute('data-theme', t); }
  on(mq, 'change', function () { if (!lsGet(THEME_KEY)) applyTheme(systemTheme()); });
  on(doc, 'click', function (e) {
    var btn = e.target.closest && e.target.closest('.theme-toggle');
    if (!btn) return;
    var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    lsSet(THEME_KEY, next);
    applyTheme(next);
  });

  /* ---------- 学习进度 ---------- */
  var PKEY = 'ics-progress-v1', progress;
  try { progress = JSON.parse(lsGet(PKEY) || '{}') || {}; } catch (e) { progress = {}; }
  progress.ch = progress.ch || {};     // "01-01": true   章节已学
  progress.sp = progress.sp || {};     // "math-analysis-1": true   速通打卡
  progress.quiz = progress.quiz || {}; // "01-01": { s: 4, t: 5 }   自测最好成绩

  function saveProgress() {
    lsSet(PKEY, JSON.stringify(progress));
    renderProgress();
    win.dispatchEvent(new Event('ics:progress'));
  }
  on(win, 'storage', function (e) {
    if (e.key !== PKEY) return;
    try { progress = JSON.parse(e.newValue || '{}') || {}; } catch (err) { return; }
    progress.ch = progress.ch || {}; progress.sp = progress.sp || {}; progress.quiz = progress.quiz || {};
    renderProgress();
  });

  function courseDone(pid, total) {
    var n = 0;
    for (var i = 1; i <= total; i++) if (progress.ch[pid + '-' + (i < 10 ? '0' : '') + i]) n++;
    return n;
  }
  function fillBar(el, num, den) {
    if (!el) return;
    var bar = el.querySelector('.bar i'), b = el.querySelector('b');
    var pct = den ? Math.round(num / den * 100) : 0;
    if (bar) bar.style.width = pct + '%';
    if (b) b.textContent = num + ' / ' + den;
  }
  function renderProgress() {
    // 「已学」按钮
    all('[data-learned]').forEach(function (btn) {
      var done = !!progress.ch[btn.getAttribute('data-learned')];
      btn.classList.toggle('is-done', done);
      btn.setAttribute('aria-pressed', done ? 'true' : 'false');
      var label = btn.querySelector('.lbl');
      if (label) label.textContent = done ? '已学' : '标记为已学';
    });
    // 侧栏章节链接
    all('[data-ch-link]').forEach(function (a) {
      a.classList.toggle('is-done', !!progress.ch[a.getAttribute('data-ch-link')]);
    });
    // 各册进度条
    all('[data-progress-course]').forEach(function (el) {
      var pid = el.getAttribute('data-progress-course'), total = +el.getAttribute('data-total') || 0;
      fillBar(el, courseDone(pid, total), total);
    });
    // 篇进度（首页）
    all('[data-progress-pian]').forEach(function (el) {
      var pids = (el.getAttribute('data-courses') || '').split(',').filter(Boolean);
      var totals = (el.getAttribute('data-totals') || '').split(',');
      var d = 0, t = 0;
      pids.forEach(function (pid, i) { var tt = +(totals[i] || 0); t += tt; d += courseDone(pid, tt); });
      fillBar(el, d, t);
    });
    // 速通打卡进度
    all('[data-sprint-progress]').forEach(function (el) {
      var k = el.getAttribute('data-sprint-progress'), total = +el.getAttribute('data-total') || 7, n = 0;
      for (var i = 1; i <= total; i++) if (progress.sp[k + '-' + i]) n++;
      fillBar(el, n, total);
    });
    // 全站汇总
    var totalCh = 0, doneCh = 0;
    all('[data-progress-course][data-total]').forEach(function (el) {
      var pid = el.getAttribute('data-progress-course'), total = +el.getAttribute('data-total') || 0;
      totalCh += total; doneCh += courseDone(pid, total);
    });
    all('[data-progress-total]').forEach(function (el) {
      fillBar(el, doneCh, totalCh);
      var p = el.querySelector('[data-progress-pct]');
      if (p) p.textContent = (totalCh ? Math.round(doneCh / totalCh * 100) : 0) + '%';
      var ring = el.querySelector('.ring .val');
      if (ring) {
        var len = +ring.getAttribute('data-len') || 0;
        ring.style.strokeDashoffset = len * (1 - (totalCh ? doneCh / totalCh : 0));
      }
    });
    // 册 / 章卡片
    all('[data-card-ch]').forEach(function (el) {
      el.classList.toggle('is-done', !!progress.ch[el.getAttribute('data-card-ch')]);
    });
    all('[data-card-course]').forEach(function (el) {
      var pid = el.getAttribute('data-card-course'), total = +el.getAttribute('data-total') || 0;
      el.classList.toggle('is-done', total > 0 && courseDone(pid, total) === total);
    });
    // 速通打卡
    all('[data-sprint]').forEach(function (inp) {
      inp.checked = !!progress.sp[inp.getAttribute('data-sprint')];
      var day = inp.closest('.day'); if (day) day.classList.toggle('done', inp.checked);
    });
  }
  on(doc, 'click', function (e) {
    var btn = e.target.closest && e.target.closest('[data-learned]');
    if (!btn) return;
    var k = btn.getAttribute('data-learned');
    if (progress.ch[k]) delete progress.ch[k]; else progress.ch[k] = true;
    saveProgress();
  });
  on(doc, 'change', function (e) {
    var inp = e.target.closest && e.target.closest('[data-sprint]');
    if (!inp) return;
    var k = inp.getAttribute('data-sprint');
    if (inp.checked) progress.sp[k] = true; else delete progress.sp[k];
    saveProgress();
  });

  /* ---------- 侧栏抽屉（窄屏） ---------- */
  function closeNav() { doc.body.classList.remove('nav-open'); var t = doc.querySelector('.menu-toggle'); if (t) t.setAttribute('aria-expanded', 'false'); }
  on(doc, 'click', function (e) {
    var t = e.target.closest && e.target.closest('.menu-toggle');
    if (t) {
      var open = doc.body.classList.toggle('nav-open');
      t.setAttribute('aria-expanded', open ? 'true' : 'false');
      return;
    }
    if (e.target.closest && e.target.closest('.backdrop')) closeNav();
    if (e.target.closest && e.target.closest('.sidebar a')) closeNav();
  });
  on(doc, 'keydown', function (e) { if (e.key === 'Escape') closeNav(); });

  /* ---------- 目录高亮（按标题位置判断） ---------- */
  var tocPick = function () {};
  (function () {
    var toc = doc.querySelector('#toc');
    if (!toc) return;
    var ids = [];
    all('a[href^="#"]', toc).forEach(function (a) {
      var id = a.getAttribute('href').slice(1), el = id && doc.getElementById(id);
      if (el) { ids.push(id); }
    });
    if (!ids.length) return;
    tocPick = function () {
      var best = ids[0];
      for (var i = 0; i < ids.length; i++) {
        if (doc.getElementById(ids[i]).getBoundingClientRect().top <= 110) best = ids[i]; else break;
      }
      all('a', toc).forEach(function (a) { a.classList.toggle('active', a.getAttribute('href') === '#' + best); });
    };
    tocPick();
  })();

  /* ---------- 阅读进度条 / 回到顶部 / 记忆阅读位置 ---------- */
  (function () {
    var bar = doc.querySelector('.readbar i'), top = doc.querySelector('.to-top'), ticking = false;
    var posKey = 'ics-pos:' + location.pathname;
    function update() {
      ticking = false;
      var h = root.scrollHeight - win.innerHeight, y = win.scrollY;
      if (bar) bar.style.width = (h > 0 ? Math.min(100, y / h * 100) : 0) + '%';
      if (top) top.classList.toggle('show', y > 600);
      tocPick();
    }
    on(win, 'scroll', function () {
      if (!ticking) { ticking = true; win.requestAnimationFrame(update); }
    }, { passive: true });
    update();
    on(top, 'click', function () { win.scrollTo({ top: 0, behavior: 'smooth' }); });
    // 仅在「后退 / 前进」时恢复位置，正常打开总是从页首开始
    on(win, 'pageshow', function (e) {
      var navType = (performance.getEntriesByType && performance.getEntriesByType('navigation')[0] || {}).type;
      if (e.persisted || navType === 'back_forward') {
        var y = +ssGet(posKey) || 0;
        if (y > 80) win.scrollTo(0, y);
      }
    });
    on(win, 'pagehide', function () { ssSet(posKey, String(win.scrollY)); });
  })();

  /* ---------- 代码块复制 ---------- */
  all('.code-block').forEach(function (block) {
    if (!win.navigator.clipboard) return;
    var btn = doc.createElement('button');
    btn.type = 'button'; btn.className = 'copy-btn'; btn.textContent = '复制';
    btn.setAttribute('aria-label', '复制代码');
    btn.addEventListener('click', function () {
      var code = block.querySelector('code');
      win.navigator.clipboard.writeText(code ? code.textContent : '').then(function () {
        btn.textContent = '已复制'; btn.classList.add('ok');
        setTimeout(function () { btn.textContent = '复制'; btn.classList.remove('ok'); }, 1500);
      }, function () { btn.textContent = '复制失败'; });
    });
    block.appendChild(btn);
  });

  /* ---------- 自测引擎 ---------- */
  var FW2HW = { '（': '(', '）': ')', '【': '[', '】': ']', '，': ',', '。': '.', '；': ';', '：': ':', '＝': '=', '＋': '+', '－': '-', '×': '*', '÷': '/',
    'π': '\\pi', '√': '\\sqrt', '∞': '\\infty', '≤': '\\le', '≥': '\\ge', '≠': '\\ne', '∈': '\\in', '·': '\\cdot' };
  function normAns(s) {
    return (s || '').replace(/[\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/\\left|\\right|\\displaystyle|\\,|\\;|\\!|\\ |\\quad|\\qquad/g, '')
      .replace(/\\dfrac|\\tfrac/g, '\\frac').replace(/\$/g, '')
      .replace(/[（）【】，。；：＝＋－×÷π√∞≤≥≠∈·]/g, function (c) { return FW2HW[c]; })
      .replace(/\s+/g, '').toLowerCase();
  }
  function letters(s) { return (s || '').toUpperCase().split('').sort().join(''); }
  function quizKey(box) { return box.getAttribute('data-quiz') || ''; }
  // 给一道题判分：返回 null 表示还没作答；作答后锁定该题的输入
  function gradeQ(q) {
    var ans = (q.getAttribute('data-answer') || '').split(';;');
    if (q.getAttribute('data-type') === 'fill') {
      var inp = q.querySelector('.fill-row input');
      if (!inp.value.trim()) return null;
      var fhit = ans.map(normAns).indexOf(normAns(inp.value)) >= 0;
      inp.classList.toggle('right', fhit); inp.classList.toggle('wrong', !fhit);
    } else {
      var sel = all('input:checked', q).map(function (i) { return i.value; }).join('');
      if (!sel) return null;
      var right = ans.map(letters), hit = right.indexOf(letters(sel)) >= 0, rightSet = right.join('');
      all('label', q).forEach(function (lab) {
        var v = lab.getAttribute('data-opt') || '';
        var chosen = sel.indexOf(v) >= 0;
        lab.classList.toggle('is-right', rightSet.indexOf(v) >= 0 && (hit || !chosen));
        lab.classList.toggle('is-wrong', chosen && !hit && rightSet.indexOf(v) < 0);
      });
    }
    q.classList.add('is-answered');
    all('input, button', q).forEach(function (i) { i.disabled = true; });
    return true;
  }
  function isCorrect(q) {
    var ans = (q.getAttribute('data-answer') || '').split(';;');
    if (q.getAttribute('data-type') === 'fill') {
      var inp = q.querySelector('.fill-row input');
      return inp.classList.contains('right');
    }
    return ans.map(letters).indexOf(letters(all('input:checked', q).map(function (i) { return i.value; }).join(''))) >= 0;
  }
  function grade(box) {
    var qs = all('.q', box), ok = 0, done = 0;
    qs.forEach(function (q) {
      if (!q.classList.contains('is-answered')) gradeQ(q);
      if (!q.classList.contains('is-answered')) return;
      done++; if (isCorrect(q)) ok++;
    });
    var score = box.querySelector('[data-score]');
    if (score) score.innerHTML = done < qs.length
      ? '已答 <strong>' + done + '</strong> / ' + qs.length + ' 题，答对 ' + ok + ' 题'
      : '得分 <strong>' + ok + '</strong> / ' + qs.length;
    var k = quizKey(box);
    if (k && done === qs.length) {
      var prev = progress.quiz[k];
      if (!prev || ok > prev.s) progress.quiz[k] = { s: ok, t: qs.length };
      lsSet(PKEY, JSON.stringify(progress));
    }
  }
  function resetQuiz(box) {
    all('.q', box).forEach(function (q) {
      all('input, button', q).forEach(function (i) {
        i.checked = false; i.disabled = false; i.classList.remove('right', 'wrong');
        if (i.type === 'text') i.value = '';       // 单选 / 多选的 value 是选项字母，不能清空
      });
      all('label', q).forEach(function (l) { l.classList.remove('is-right', 'is-wrong', 'checked'); });
      q.classList.remove('is-answered');
    });
    all('details', box).forEach(function (d) { d.open = false; });
    var score = box.querySelector('[data-score]');
    if (score) score.textContent = '';
  }
  on(doc, 'change', function (e) {
    var inp = e.target;
    if (!inp.closest || !inp.closest('.mod-quiz')) return;
    var box = inp.closest('.mod-quiz'), q = inp.closest('.q');
    if (q.classList.contains('is-answered')) return;
    if (inp.type === 'radio') {
      all('.opts label', q).forEach(function (l) { l.classList.toggle('checked', l.contains(inp)); });
      grade(box);
    } else if (inp.type === 'checkbox') {
      inp.closest('label').classList.toggle('checked', inp.checked);
    }
  });
  on(doc, 'click', function (e) {
    var btn = e.target.closest && e.target.closest('button');
    if (!btn) return;
    var box = btn.closest('.mod-quiz');
    if (btn.classList.contains('quiz-reset') && box) { resetQuiz(box); return; }
    if (btn.classList.contains('fill-check') && box) { grade(box); return; }
    if (btn.classList.contains('quiz-toggle-all') && box) {
      var open = !all('details', box).every(function (d) { return d.open; });
      all('details', box).forEach(function (d) { d.open = open; });
      btn.textContent = open ? '收起全部解析' : '展开全部解析';
      return;
    }
    if (btn.classList.contains('details-toggle')) {
      var scope = btn.closest('[data-details-scope]') || doc;
      var ds = all('details', scope);
      var anyClosed = ds.some(function (d) { return !d.open; });
      ds.forEach(function (d) { d.open = anyClosed; });
      btn.textContent = anyClosed ? '全部收起' : '全部展开';
    }
  });
  on(doc, 'keydown', function (e) {
    if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('fill-in')) {
      e.preventDefault();
      grade(e.target.closest('.mod-quiz'));
    }
  });
  on(win, 'beforeprint', function () { all('details').forEach(function (d) { d.open = true; }); });

  /* ---------- 快捷键 ---------- */
  on(doc, 'keydown', function (e) {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || e.target.isContentEditable) return;
    var box = doc.querySelector('.hero-search input') || doc.querySelector('.searchbox input');
    if (!box) return;
    e.preventDefault();
    box.focus();
  });

  /* ---------- 启动 ---------- */
  renderProgress();
  if (win.Demos && typeof win.Demos.mountAll === 'function') win.Demos.mountAll();
})();
