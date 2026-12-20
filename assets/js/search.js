/* ==========================================================================
   search.js — 全站离线搜索（原生实现，零依赖）
   索引由构建脚本生成：assets/js/search/meta.js（标题与路径）+ part-0..N.js（按篇分片的正文）。
   用 <script> 标签而不是 fetch() 加载，保证 file:// 直接打开也能用。
   ========================================================================== */
(function () {
  'use strict';
  var doc = document, win = window;
  var S = win.__SEARCH__ = win.__SEARCH__ || { docs: [], courses: [], bodies: {}, bodyStart: {}, parts: 0 };
  var me = doc.currentScript;
  var base = (me && me.src ? me.src.replace(/search\.js$/, '') : 'assets/js/') + 'search/';
  var qInput = doc.getElementById('q'), sel = doc.getElementById('filter-course');
  var onlyTitle = doc.getElementById('only-title'), status = doc.getElementById('status');
  var results = doc.getElementById('results'), form = doc.getElementById('search-form');
  if (!qInput || !results) return;

  function $(s, el) { return Array.prototype.slice.call((el || doc).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function reEsc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function load(file, cb) {
    var s = doc.createElement('script');
    s.src = base + file;
    s.onload = cb;
    s.onerror = cb;
    doc.head.appendChild(s);
  }
  function params() {
    var o = {};
    decodeURIComponent(location.search.slice(1)).split('&').forEach(function (kv) {
      if (!kv) return;
      var p = kv.split('=');
      o[p[0].trim()] = (p[1] || '').replace(/\+/g, ' ');
    });
    return o;
  }

  var lcCache = {};
  function bodyOf(i, lower) {
    var d = S.docs[i], arr = S.bodies[d.p];
    if (!arr) return undefined;
    var b = arr[i - S.bodyStart[d.p]] || '';
    if (!lower) return b;
    if (lcCache[i] == null) lcCache[i] = b.toLowerCase();
    return lcCache[i];
  }
  function courseById(id) {
    for (var k = 0; k < S.courses.length; k++) if (S.courses[k].id === id) return S.courses[k];
    return null;
  }
  function scopeName(id) {
    var c = courseById(id);
    return c ? '册 ' + id + ' ' + c.name : id === 'fw' ? '框架速通手册' : id === 'sp' ? '7 天速通' : id;
  }
  function scopeUrl(id) {
    var c = courseById(id);
    return c ? c.url : id === 'fw' ? 'framework.html' : 'sprint/index.html';
  }

  /* ---------- 摘要：先分段（文字 / 公式），文字段高亮，公式段交给 KaTeX ---------- */
  function hl(text, terms) {
    var s = esc(text);
    terms.forEach(function (t) {
      s = s.replace(new RegExp(reEsc(t), 'gi'), function (m) { return '\u0001' + m + '\u0002'; });
    });
    return s.replace(/\u0001/g, '<mark>').replace(/\u0002/g, '</mark>');
  }
  function mathHtml(tex) {
    if (!win.katex) return esc('$' + tex + '$');
    try {
      return win.katex.renderToString(tex, { throwOnError: false, strict: 'ignore', output: 'htmlAndMathml' });
    } catch (e) {
      return esc('$' + tex + '$');
    }
  }
  function renderSnippet(pick, terms) {
    var out = '', re = /\$([^$\n]{1,400}?)\$/g, last = 0, m;
    while ((m = re.exec(pick))) {
      out += hl(pick.slice(last, m.index), terms) + mathHtml(m[1]);
      last = re.lastIndex;
    }
    return out + hl(pick.slice(last), terms);
  }
  function snippet(body, terms) {
    if (body == null) return '';
    var paras = body.split('\n'), pick = paras[0] || '';
    for (var k = 0; k < paras.length; k++) {
      var low = paras[k].toLowerCase();
      if (terms.some(function (t) { return low.indexOf(t) >= 0; })) { pick = paras[k]; break; }
    }
    if (pick.length > 170) {
      var pos = 0;
      for (var j = 0; j < terms.length; j++) { var x = pick.toLowerCase().indexOf(terms[j]); if (x >= 0) { pos = x; break; } }
      var a = Math.max(0, pos - 60), b = Math.min(pick.length, a + 170);
      a = Math.max(0, b - 170);
      // 不要切在公式中间：起点落在 $…$ 内就跳到该公式结束，终点落在公式内就去掉尾部的残缺公式
      if ((pick.slice(0, a).match(/\$/g) || []).length % 2 === 1) {
        var e = pick.indexOf('$', a);
        if (e >= 0 && e < b) a = e + 1;
      }
      var seg = pick.slice(a, b);
      if ((seg.match(/\$/g) || []).length % 2 === 1) {
        var q = seg.lastIndexOf('$');
        if (q > 0) seg = seg.slice(0, q);
      }
      pick = (a > 0 ? '…' : '') + seg + (b < pick.length ? '…' : '');
    }
    return renderSnippet(pick, terms);
  }

  /* ---------- 搜索 ---------- */
  function search() {
    var raw = qInput.value.trim(), q = raw.toLowerCase();
    var scope = sel.value, titleOnly = onlyTitle.checked;
    var terms = q.split(/\s+/).filter(Boolean);
    if (!terms.length) {
      results.innerHTML = '<div class="search-empty">输入关键词开始搜索。可以按册筛选；多个词用空格分隔表示「同时出现」。</div>';
      setStatus();
      return;
    }
    var hits = [];
    for (var i = 0; i < S.docs.length; i++) {
      var d = S.docs[i];
      if (scope && d.c !== scope) continue;
      var tLow = d.t.toLowerCase(), chLow = (d.ch || '').toLowerCase();
      var score = 0, ok = true;
      for (var k = 0; k < terms.length; k++) {
        var t = terms[k], gained = 0;
        if (tLow.indexOf(t) >= 0) gained += 10;
        else if (chLow.indexOf(t) >= 0) gained += 5;
        if (!titleOnly) {
          var low = bodyOf(i, true);
          if (low != null) {
            var c = low.split(t).length - 1;
            if (c) gained += Math.min(c, 6);
          }
        }
        if (!gained) { ok = false; break; }
        score += gained;
      }
      if (ok) hits.push({ i: i, s: score });
    }
    hits.sort(function (a, b) { return b.s - a.s || a.i - b.i; });
    var shown = hits.slice(0, 80);
    results.innerHTML = shown.map(function (h) {
      var d = S.docs[h.i];
      return '<div class="result"><h3><a href="' + esc(d.u) + '">' + esc(d.t) + '</a></h3>'
        + '<div class="r-path"><a href="' + esc(scopeUrl(d.c)) + '">' + esc(scopeName(d.c)) + '</a>'
        + (d.ch ? ' › ' + esc(d.ch) : '') + '</div>'
        + (titleOnly ? '' : '<p class="r-snip">' + snippet(bodyOf(h.i, false), terms) + '</p>') + '</div>';
    }).join('') || '<div class="search-empty">没有找到与「' + esc(raw) + '」匹配的内容。</div>';
    if (raw) {
      status.textContent = '找到 ' + hits.length + ' 条' + (hits.length > shown.length ? '（显示前 ' + shown.length + ' 条）' : '')
        + (Object.keys(S.bodies).length < S.parts ? ' · 全文索引加载中…' : '');
    }
  }
  function setStatus() {
    var done = Object.keys(S.bodies).length;
    if (!qInput.value.trim()) {
      status.textContent = done < S.parts ? '正在加载全文索引 ' + done + '/' + S.parts + ' …'
        : '索引就绪：' + S.docs.length + ' 个条目，可全文搜索。';
    }
  }
  function syncUrl() {
    try {
      win.history.replaceState(null, '', 'search.html?q=' + encodeURIComponent(qInput.value.trim()) + (sel.value ? '&c=' + sel.value : ''));
    } catch (e) { /* file:// 下个别浏览器不允许改地址，忽略 */ }
  }

  /* ---------- 加载索引：先 meta（标题即时可搜），再逐片加载正文 ---------- */
  load('meta.js', function () {
    var p = params();
    if (p.c && $('option[value="' + p.c + '"]', sel).length) sel.value = p.c;
    if (p.q) qInput.value = p.q.slice(0, 100);
    sel.addEventListener('change', function () { syncUrl(); search(); });
    onlyTitle.addEventListener('change', search);
    qInput.addEventListener('input', function () { syncUrl(); search(); });
    form.addEventListener('submit', function (e) { e.preventDefault(); syncUrl(); search(); });
    setStatus();
    search();
    var next = 0;
    (function step() {
      if (next >= S.parts) { setStatus(); return; }
      load('part-' + (next++) + '.js', function () { setStatus(); search(); step(); });
    })();
  });
})();
