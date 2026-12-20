/* ==========================================================================
   demos.js — 章节页里的原生 Canvas 交互演示（零依赖）。
   由 theme/demos/*.js 按文件名顺序拼接：00-core.js 是框架，其余每个文件一组演示。
   页面里由构建生成 <div class="demo" data-demo="id"> … <div data-mount="id">占位</div>，
   site.js 启动时调用 Demos.mountAll()。每个演示 = 一组控件 + 一块画布 + 图下读数 + 重置。
   演示的 id 与玩法以 tools/model.py 的 DEMOS 为准。
   ========================================================================== */
(function () {
  'use strict';
  var doc = document, win = window;
  var Demos = win.Demos = win.Demos || {};
  var defs = Demos.defs = Demos.defs || {};
  var SANS = getComputedStyle(doc.documentElement).getPropertyValue('--font-sans') || 'sans-serif';
  var MONO = getComputedStyle(doc.documentElement).getPropertyValue('--font-mono') || 'monospace';
  var C = {};                       // 当前主题的颜色（随深浅主题刷新）
  var instances = [];

  function cssVar(name) { return getComputedStyle(doc.documentElement).getPropertyValue(name).trim(); }
  function refreshColors() {
    ['surface-2', 'text', 'text-2', 'muted', 'border', 'border-strong', 'accent', 'accent-text',
     'teal', 'green', 'amber', 'rose', 'violet', 'cyan'].forEach(function (k) {
      var v = cssVar('--' + k);
      if (v) C[k] = v;
    });
    C.font = '12px ' + SANS;
    C.fontBig = '13px ' + SANS;
    C.mono = '12.5px ' + MONO;
  }

  // ── 小工具 ─────────────────────────────────────────────────────────
  function el(tag, cls, parent, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function fmt(v, d) { return (+v).toFixed(d === undefined ? 3 : d); }
  function sup(n) {
    var s = String(n).replace('-', '\u207b'), out = '', i;
    for (i = 0; i < s.length; i++) out += '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079'[+s[i]] || s[i];
    return out;
  }
  // 3 位有效数字；很小或很大时用科学记数
  function sci(v) {
    if (!isFinite(v)) return '∞';
    if (v === 0) return '0';
    var e = Math.floor(Math.log10(Math.abs(v)));
    if (e >= -3 && e <= 5) return String(+(+v).toPrecision(3));
    return (+v / Math.pow(10, e)).toFixed(2) + '×10' + sup(e);
  }
  // 「好看的」刻度
  function ticks(min, max, n) {
    var raw = (max - min) / Math.max(1, n), mag = Math.pow(10, Math.floor(Math.log10(raw))), r = raw / mag, step, out = [], k;
    if (!(raw > 0)) return { step: 1, ticks: [min] };
    step = (r < 1.5 ? 1 : r < 3.5 ? 2 : r < 7.5 ? 5 : 10) * mag;
    for (k = Math.ceil(min / step - 1e-9); k <= Math.floor(max / step + 1e-9); k++) out.push(+(k * step).toPrecision(12));
    return { step: step, ticks: out };
  }
  function tickLabel(v, step) {
    if (v === 0) return '0';
    if (Math.abs(v) >= 1e5 || Math.abs(v) < 1e-4) return '×10' + sup(Math.round(Math.log10(Math.abs(v))));
    return (+v).toFixed(step >= 1 ? 0 : Math.min(12, Math.ceil(-Math.log10(step)) + 1));
  }
  // 把画布横向切成 k 条（自上而下），返回第 i 条（从 0 数）的上下边界
  function strip(h, k, i) {
    var top = 8, bottom = h - 26, gap = 36, sh = (bottom - top - gap * (k - 1)) / k;
    return { t: top + i * (sh + gap), b: top + i * (sh + gap) + sh };
  }

  // ── 坐标系与绘图 ───────────────────────────────────────────────────
  // 数据坐标（y 向上）→ 画布像素
  function view(w, h, xmin, xmax, ymin, ymax, pad) {
    pad = pad || { l: 48, r: 14, t: 12, b: 28 };
    var pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
    return {
      xmin: xmin, xmax: xmax, ymin: ymin, ymax: ymax, pad: pad, pw: pw, ph: ph,
      X: function (x) { return pad.l + (x - xmin) / (xmax - xmin) * pw; },
      Y: function (y) { return pad.t + (ymax - y) / (ymax - ymin) * ph; }
    };
  }
  function clip(ctx, v) {
    ctx.beginPath();
    ctx.rect(v.pad.l, v.pad.t, v.pw, v.ph);
    ctx.clip();
  }
  // 网格、坐标轴与刻度
  function axes(ctx, v, opt) {
    opt = opt || {};
    var i, t, x, y;
    ctx.font = C.font;
    ctx.lineWidth = 1;
    ctx.strokeStyle = C.border;
    t = opt.xticks ? { step: opt.xstep || 1, ticks: opt.xticks } : ticks(v.xmin, v.xmax, 7);
    for (i = 0; i < t.ticks.length; i++) {
      x = Math.round(v.X(t.ticks[i])) + 0.5;
      ctx.beginPath(); ctx.moveTo(x, v.pad.t); ctx.lineTo(x, v.pad.t + v.ph); ctx.stroke();
      if (opt.xl === false) continue;
      ctx.fillStyle = C.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(opt.xfmt ? opt.xfmt(t.ticks[i]) : tickLabel(t.ticks[i], t.step), x, v.pad.t + v.ph + 6);
    }
    t = opt.yticks ? { step: opt.ystep || 1, ticks: opt.yticks } : ticks(v.ymin, v.ymax, 5);
    for (i = 0; i < t.ticks.length; i++) {
      y = Math.round(v.Y(t.ticks[i])) + 0.5;
      ctx.beginPath(); ctx.moveTo(v.pad.l, y); ctx.lineTo(v.pad.l + v.pw, y); ctx.stroke();
      if (opt.yl === false) continue;
      ctx.fillStyle = C.muted; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(opt.yfmt ? opt.yfmt(t.ticks[i]) : tickLabel(t.ticks[i], t.step), v.pad.l - 6, y);
    }
    if (opt.zero) {                 // x = 0 / y = 0 的轴线
      ctx.strokeStyle = C['border-strong'];
      if (v.xmin <= 0 && 0 <= v.xmax) { x = Math.round(v.X(0)) + 0.5; ctx.beginPath(); ctx.moveTo(x, v.pad.t); ctx.lineTo(x, v.pad.t + v.ph); ctx.stroke(); }
      if (v.ymin <= 0 && 0 <= v.ymax) { y = Math.round(v.Y(0)) + 0.5; ctx.beginPath(); ctx.moveTo(v.pad.l, y); ctx.lineTo(v.pad.l + v.pw, y); ctx.stroke(); }
    }
  }
  // 折线；遇到非有限值断开；裁剪在绘图区内
  function poly(ctx, v, pts, color, width, dash) {
    var i, p, started = false;
    ctx.save();
    clip(ctx, v);
    ctx.beginPath();
    for (i = 0; i < pts.length; i++) {
      p = pts[i];
      if (!isFinite(p[1]) || Math.abs(p[1]) > 1e8) { started = false; continue; }
      if (!started) { ctx.moveTo(v.X(p[0]), v.Y(p[1])); started = true; } else ctx.lineTo(v.X(p[0]), v.Y(p[1]));
    }
    ctx.strokeStyle = color; ctx.lineWidth = width || 2; ctx.setLineDash(dash || []);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }
  function curve(ctx, v, f, n, color, width, dash) {
    var pts = [], i, m = n || 320;
    for (i = 0; i <= m; i++) pts.push([v.xmin + (v.xmax - v.xmin) * i / m, f(v.xmin + (v.xmax - v.xmin) * i / m)]);
    poly(ctx, v, pts, color, width, dash);
  }
  function dot(ctx, x, y, r, color, hollow) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    if (hollow) { ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.stroke(); }
    else { ctx.fillStyle = color; ctx.fill(); }
  }
  function text(ctx, s, x, y, color, align, base, font) {
    ctx.font = font || C.font; ctx.fillStyle = color || C['text-2'];
    ctx.textAlign = align || 'left'; ctx.textBaseline = base || 'alphabetic';
    ctx.fillText(s, x, y);
  }
  function legend(ctx, x, y, items) {
    var i, w = 0, widths = [];
    ctx.font = C.font;
    for (i = 0; i < items.length; i++) { widths[i] = ctx.measureText(items[i][1]).width; w += widths[i] + 34; }
    x -= w;
    for (i = 0; i < items.length; i++) {
      ctx.strokeStyle = items[i][0]; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x + 16, y - 4); ctx.stroke();
      text(ctx, items[i][1], x + 21, y, C['text-2']);
      x += widths[i] + 34;
    }
  }
  function line(ctx, x1, y1, x2, y2, color, width, dash) {
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = width || 1; ctx.setLineDash(dash || []);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.restore();
  }

  // ── 挂载与控件 ─────────────────────────────────────────────────────
  function drawNow(ui) {
    var w = Math.max(240, ui.mountEl.clientWidth || 600);
    var h = clamp(Math.round(w / ui.ratio), 200, 470);
    var dpr = win.devicePixelRatio || 1;
    ui.canvas.width = Math.round(w * dpr);
    ui.canvas.height = Math.round(h * dpr);
    ui.canvas.style.height = h + 'px';
    var ctx = ui.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ui.w = w; ui.h = h;
    ui.draw(ctx, w, h);
  }
  function slider(ui, label, min, max, step, value, show) {
    var lab = el('label', '', ui.controls);
    el('span', '', lab, label);
    var inp = el('input', '', lab);
    inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = value;
    var out = el('span', 'demo-readout', lab);
    var print = function (v) { out.textContent = show ? show(+v) : v; };
    print(value);
    inp.addEventListener('input', ui.redraw);
    ui.resetAll.push(function () { inp.value = value; print(value); });
    return {
      get value() { return +inp.value; },
      set: function (v) { inp.value = v; print(v); },
      on: function (fn) { inp.addEventListener('input', function () { fn(+inp.value); }); }
    };
  }
  function select(ui, label, options, value) {
    var lab = el('label', '', ui.controls);
    el('span', '', lab, label);
    var s = el('select', '', lab), i;
    for (i = 0; i < options.length; i++) { el('option', '', s, options[i][1]).value = options[i][0]; }
    s.value = value;
    s.addEventListener('change', ui.redraw);
    ui.resetAll.push(function () { s.value = value; });
    return {
      get value() { return s.value; },
      on: function (fn) { s.addEventListener('change', function () { fn(s.value); }); }
    };
  }
  function button(ui, label, fn) {
    var b = el('button', 'btn', ui.controls, label);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }
  function mount(root) {
    var id = root.getAttribute('data-demo'), fn = defs[id];
    var mountEl = root.querySelector('[data-mount]') || root;
    var title = root.querySelector('.mod-title');
    if (!fn) { mountEl.textContent = '这个演示的实现尚未完成。'; return null; }
    mountEl.innerHTML = '';
    var ui = {
      id: id, root: root, mountEl: mountEl, ratio: 2, draw: null, w: 0, h: 0, resetAll: [], state: {}
    };
    ui.controls = el('div', 'demo-controls', mountEl);
    ui.canvas = el('canvas', 'demo-canvas', mountEl);
    ui.canvas.setAttribute('role', 'img');
    ui.canvas.setAttribute('aria-label', '交互演示：' + (title ? title.textContent : id));
    ui.ctx = ui.canvas.getContext('2d');
    ui.note = el('p', 'demo-note', mountEl);
    ui.redraw = function () { drawNow(ui); };
    fn(ui);
    button(ui, '重置', function () {
      var i;
      for (i = 0; i < ui.resetAll.length; i++) ui.resetAll[i]();
      ui.redraw();
    });
    drawNow(ui);
    return ui;
  }
  Demos.mountAll = function () {
    refreshColors();
    var els = Array.prototype.slice.call(doc.querySelectorAll('.demo[data-demo]')), i;
    for (i = 0; i < els.length; i++) {
      try {
        var ui = mount(els[i]);
        if (ui) instances.push(ui);
      } catch (e) { if (win.console) console.error('演示 ' + els[i].getAttribute('data-demo') + ' 挂载失败', e); }
    }
    if (Demos._wired) return;
    Demos._wired = true;
    // 主题切换 / 窗口尺寸变化时重画
    new MutationObserver(function () {
      refreshColors();
      instances.forEach(function (ui) { ui.redraw(); });
    }).observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    var pending = 0;
    function relayout() {
      if (pending) return;
      pending = win.requestAnimationFrame(function () {
        pending = 0;
        instances.forEach(function (ui) { ui.redraw(); });
      });
    }
    if (win.ResizeObserver) instances.forEach(function (ui) { new ResizeObserver(relayout).observe(ui.mountEl); });
    win.addEventListener('resize', relayout);
  };


/* ==========================================================================
   册 01 数学分析：sup-approx · bisection-sqrt2 · epsilon-n · taylor-approx ·
   riemann-sum · fourier-partial
   ========================================================================== */
// 在一条横向色带里画区间 [x0, x1]（超出视野的部分截掉）
function bandX(ctx, v, st, x0, x1, color, alpha) {
  var xa = clamp(v.X(x0), v.pad.l, v.pad.l + v.pw), xb = clamp(v.X(x1), v.pad.l, v.pad.l + v.pw);
  ctx.save();
  ctx.globalAlpha = alpha === undefined ? 0.75 : alpha;
  ctx.fillStyle = color;
  ctx.fillRect(xa, st.t + (st.b - st.t) * 0.2, Math.max(2, xb - xa), (st.b - st.t) * 0.6);
  ctx.restore();
}
// 竖直参考线 + 顶部标签
function markX(ctx, v, st, x, color, label, align) {
  var px = v.X(x);
  if (px < v.pad.l || px > v.pad.l + v.pw) return;
  line(ctx, px, st.t, px, st.b, color, 1.5, [4, 3]);
  if (label) text(ctx, label, px, st.t + 12, color, align || 'center');
}

// 确界的逼近条件：E = {mn/(m²+n²)}，sup E = 1/2
defs['sup-approx'] = function (ui) {
  var vals = [], seen = {}, m, n, k;
  for (m = 1; m <= 80; m++) {
    for (n = 1; n <= 80; n++) {
      k = (m * n / (m * m + n * n)).toFixed(10);
      if (!seen[k]) { seen[k] = 1; vals.push(+k); }
    }
  }
  vals.sort(function (a, b) { return a - b; });
  var eps = slider(ui, 'ε', 0, 1, 0.002, 0.5, function (t) { return sci(0.5 * Math.pow(10, -2.7 * t)); });
  ui.ratio = 1.45;
  ui.draw = function (ctx, w, h) {
    var e = 0.5 * Math.pow(10, -2.7 * eps.value), lo = 0.5 - e, i, x, inBand;
    var cnt = 0, smallest = 0.5;
    var s1 = strip(h, 2, 0), s2 = strip(h, 2, 1);
    var v1 = view(w, h, -0.01, 0.55, 0, 1, { l: 16, r: 16, t: s1.t, b: h - s1.b });
    var v2 = view(w, h, lo - e * 1.15, 0.5 + e * 0.15, 0, 1, { l: 16, r: 16, t: s2.t, b: h - s2.b });
    // 上条：整个集合 E
    axes(ctx, v1, { yl: false });
    ctx.save();
    ctx.globalAlpha = 0.16; ctx.fillStyle = C.accent;
    ctx.fillRect(v1.X(lo), s1.t, v1.X(0.5) - v1.X(lo), s1.b - s1.t);
    ctx.globalAlpha = 0.3;
    for (i = 0; i < vals.length; i++) dot(ctx, v1.X(vals[i]), (s1.t + s1.b) / 2, 1.3, C.muted);
    ctx.globalAlpha = 0.95;
    for (i = 0; i < vals.length; i++) {
      x = vals[i];
      inBand = x > lo && x <= 0.5;
      if (inBand) { if (!cnt) smallest = x; cnt++; dot(ctx, v1.X(x), (s1.t + s1.b) / 2, 2.4, C.accent); }
    }
    ctx.restore();
    text(ctx, '集合 E 的全部元素', v1.pad.l + 8, s1.t + 12, C.muted);
    // 下条：放大 (½ − ε, ½]
    axes(ctx, v2, { yl: false });
    ctx.save();
    ctx.globalAlpha = 0.12; ctx.fillStyle = C.accent;
    ctx.fillRect(v2.X(lo), s2.t, v2.X(0.5) - v2.X(lo), s2.b - s2.t);
    ctx.restore();
    line(ctx, v2.X(0.5), s2.t, v2.X(0.5), s2.b, C.accent, 2);
    markX(ctx, v2, s2, lo, C.rose, '½ − ε');
    text(ctx, '½', v2.X(0.5), s2.t + 12, C.accent, 'right');
    for (i = 0; i < vals.length; i++) {
      x = vals[i];
      if (x < v2.xmin || x > v2.xmax) continue;
      inBand = x > lo && x <= 0.5;
      dot(ctx, v2.X(x), (s2.t + s2.b) / 2, inBand ? 6 : 5, inBand ? C.accent : C.muted, !inBand);
    }
    ui.note.textContent = 'ε = ' + sci(e) + '：区间 (½ − ε, ½] 里有 ' + cnt + ' 个元素，最小的一个 x = ' + smallest.toPrecision(6)
      + '，它满足 x > ½ − ε，所以 ½ − ε 不是上界。';
  };
};

// 二分逼近 √2：闭区间套
defs['bisection-sqrt2'] = function (ui) {
  var r2 = Math.sqrt(2);
  var n = slider(ui, '二分次数 n', 0, 40, 1, 12, function (v) { return v + ' 次'; });
  ui.ratio = 1.45;
  ui.draw = function (ctx, w, h) {
    var a = 1, b = 2, k, c;
    for (k = 0; k < n.value; k++) { c = (a + b) / 2; if (c * c < 2) a = c; else b = c; }
    var s1 = strip(h, 2, 0), s2 = strip(h, 2, 1), len = b - a, half = Math.max(len * 2.5, 1e-9);
    var v1 = view(w, h, 1.3, 1.5, 0, 1, { l: 16, r: 16, t: s1.t, b: h - s1.b });
    var v2 = view(w, h, r2 - half, r2 + half, 0, 1, { l: 16, r: 16, t: s2.t, b: h - s2.b });
    axes(ctx, v1, { yl: false });
    axes(ctx, v2, { yl: false });
    bandX(ctx, v1, s1, a, b, C.accent);
    markX(ctx, v1, s1, r2, C.rose, '√2');
    text(ctx, '固定视野', v1.pad.l + 8, s1.t + 12, C.muted);
    bandX(ctx, v2, s2, a, b, C.teal);
    markX(ctx, v2, s2, r2, C.rose, '√2');
    text(ctx, '放大后的视野（刻度随 n 变化）', v2.pad.l + 8, s2.t + 12, C.muted);
    text(ctx, 'a' + sub(n.value) + ' = ' + fmt(a, 10), v2.pad.l, s2.b + 14, C.teal);
    text(ctx, 'b' + sub(n.value) + ' = ' + fmt(b, 10), v2.pad.l + v2.pw, s2.b + 14, C.teal, 'right');
    ui.note.textContent = '二分 ' + n.value + ' 次后：b − a = 2' + sup(-n.value) + ' = ' + sci(len)
      + '，两端点与 √2 的误差都不超过 ' + sci(len) + '。';
  };
};

// ε-N：坏下标只有有限个
defs['epsilon-n'] = function (ui) {
  var seqs = {
    inv: { f: function (n) { return 1 / n; }, L: 0 },
    alt: { f: function (n) { return (n % 2 ? -1 : 1) / n; }, L: 0 },
    rat: { f: function (n) { return n / (n + 1); }, L: 1 }
  };
  var seq = select(ui, '数列', [['inv', '1/n'], ['alt', '(−1)ⁿ / n'], ['rat', 'n / (n + 1)']], 'inv');
  var eps = slider(ui, 'ε', 0, 1, 0.002, 0.5, function (t) { return sci(0.5 * Math.pow(10, -2.7 * t)); });
  var NMAX = 60;
  ui.ratio = 1.9;
  ui.draw = function (ctx, w, h) {
    var s = seqs[seq.value], e = 0.5 * Math.pow(10, -2.7 * eps.value), n, N = 1, nbad = 0;
    var ymin = Math.min(s.L - e, 0), ymax = Math.max(s.L + e, 0), y, good, px, py;
    for (n = 1; n <= NMAX; n++) { ymin = Math.min(ymin, s.f(n)); ymax = Math.max(ymax, s.f(n)); }
    for (n = NMAX; n >= 1; n--) if (Math.abs(s.f(n) - s.L) >= e) { N = n + 1; break; }
    var v = view(w, h, 0.5, NMAX + 0.5, ymin - (ymax - ymin) * 0.12, ymax + (ymax - ymin) * 0.15);
    axes(ctx, v, { xfmt: function (t) { return String(Math.round(t)); } });
    ctx.save();
    ctx.globalAlpha = 0.13; ctx.fillStyle = C.teal;
    ctx.fillRect(v.pad.l, v.Y(s.L + e), v.pw, v.Y(s.L - e) - v.Y(s.L + e));
    ctx.restore();
    line(ctx, v.pad.l, v.Y(s.L + e), v.pad.l + v.pw, v.Y(s.L + e), C.teal, 1, [5, 4]);
    line(ctx, v.pad.l, v.Y(s.L - e), v.pad.l + v.pw, v.Y(s.L - e), C.teal, 1, [5, 4]);
    line(ctx, v.pad.l, v.Y(s.L), v.pad.l + v.pw, v.Y(s.L), C.muted, 1.2, [2, 3]);
    text(ctx, '极限 L = ' + s.L, v.pad.l + 8, v.Y(s.L) - 6, C.muted);
    for (n = 1; n <= NMAX; n++) {
      y = s.f(n);
      good = Math.abs(y - s.L) < e;
      px = v.X(n); py = v.Y(y);
      if (!good) nbad++;
      line(ctx, px, v.pad.t + v.ph, px, py, good ? C.teal : C.rose, 1);
      dot(ctx, px, py, good ? 3.5 : 4.5, good ? C.teal : C.rose);
    }
    line(ctx, v.X(N), v.pad.t, v.X(N), v.pad.t + v.ph, C.amber, 1.5, [4, 3]);
    text(ctx, 'N = ' + N, v.X(N), v.pad.t + 12, C.amber, N > NMAX - 10 ? 'right' : 'left');
    ui.note.textContent = 'ε = ' + sci(e) + '：从第 N = ' + N + ' 项起都有 |xₙ − L| < ε；落在带外的「坏下标」共 ' + nbad + ' 个（红色）。';
  };
};

// 下标数字
function sub(n) {
  var s = String(n).replace('-', '₋'), out = '', i;
  for (i = 0; i < s.length; i++) out += '₀₁₂₃₄₅₆₇₈₉'[+s[i]] || s[i];
  return out;
}

// 泰勒逼近与余项
defs['taylor-approx'] = function (ui) {
  var fact = [1], i;
  for (i = 1; i <= 14; i++) fact[i] = fact[i - 1] * i;
  var F = {
    sin: { f: Math.sin, c: function (k, x0) { return Math.sin(x0 + k * Math.PI / 2) / fact[k]; } },
    exp: { f: Math.exp, c: function (k, x0) { return Math.exp(x0) / fact[k]; } },
    log: { f: function (x) { return Math.log(1 + x); },
           c: function (k, x0) { return k === 0 ? Math.log(1 + x0) : (k % 2 ? 1 : -1) / (k * Math.pow(1 + x0, k)); } }
  };
  var fn = select(ui, '函数', [['sin', 'sin x'], ['exp', 'eˣ'], ['log', 'ln(1 + x)']], 'sin');
  var x0 = slider(ui, '展开点 x₀', -0.9, 1.5, 0.05, 0, function (v) { return v.toFixed(2); });
  var ord = slider(ui, '阶数 n', 0, 12, 1, 3, function (v) { return v; });
  var probe = slider(ui, '考察点 x', -2.8, 2.8, 0.05, 1.2, function (v) { return v.toFixed(2); });
  function taylor(f, x, c0, n) {          // 秦九韶算法求 Σ c_k (x − x0)^k
    var u = x - c0, s = 0, k;
    for (k = n; k >= 0; k--) s = s * u + f.c(k, c0);
    return s;
  }
  ui.ratio = 1.9;
  ui.draw = function (ctx, w, h) {
    var f = F[fn.value], c0 = x0.value, n = ord.value, x = probe.value;
    var v = view(w, h, -3, 3, -3, 3);
    axes(ctx, v, { zero: true });
    curve(ctx, v, f.f, 400, C['text-2'], 2.2);
    curve(ctx, v, function (t) { return taylor(f, t, c0, n); }, 700, C.accent, 2);
    line(ctx, v.X(c0), v.pad.t, v.X(c0), v.pad.t + v.ph, C.muted, 1, [3, 3]);
    text(ctx, 'x₀', v.X(c0), v.pad.t + v.ph - 6, C.muted, 'center');
    var fy = f.f(x), ty = taylor(f, x, c0, n), y1 = v.Y(clamp(fy, -3, 3)), y2 = v.Y(clamp(ty, -3, 3));
    line(ctx, v.X(x), y1, v.X(x), y2, C.rose, 3);
    dot(ctx, v.X(x), y1, 5, C['text-2']);
    dot(ctx, v.X(x), y2, 5, C.accent);
    legend(ctx, v.pad.l + v.pw - 4, v.pad.t + 14, [[C['text-2'], 'f(x)'], [C.accent, 'Tₙ(x)'], [C.rose, '余项']]);
    ui.note.textContent = 'f(x) = ' + fmt(fy, 5) + '，T' + sub(n) + '(x) = ' + fmt(ty, 5) + '，|R' + sub(n) + '(x)| = ' + sci(Math.abs(fy - ty))
      + (fn.value === 'log' && x <= -1 ? '（x ≤ −1 不在 ln(1+x) 的定义域内）' : '');
  };
};

// Riemann 和与分割加细
defs['riemann-sum'] = function (ui) {
  var F = [
    ['sq', 'x²', function (x) { return x * x; }, function (x) { return x * x * x / 3; }, 0, 1],
    ['sin', 'sin x', Math.sin, function (x) { return -Math.cos(x); }, 0, Math.PI],
    ['exp', 'eˣ', Math.exp, Math.exp, 0, 1],
    ['lor', '1 / (1 + x²)', function (x) { return 1 / (1 + x * x); }, Math.atan, -2, 2]
  ];
  var fn = select(ui, '函数', F.map(function (r) { return [r[0], r[1]]; }), 'sq');
  var rule = select(ui, '取样点', [['l', '左端点'], ['r', '右端点'], ['m', '中点']], 'l');
  var n = slider(ui, '分割数 n', 1, 120, 1, 8, function (v) { return v; });
  ui.ratio = 1.9;
  ui.draw = function (ctx, w, h) {
    var r = F.filter(function (q) { return q[0] === fn.value; })[0];
    var a = r[4], b = r[5], N = n.value, d = (b - a) / N, i, x0, xs, y, S = 0, ymax = 0, ylo = 0;
    for (i = 0; i <= 200; i++) { ymax = Math.max(ymax, r[2](a + (b - a) * i / 200)); ylo = Math.min(ylo, r[2](a + (b - a) * i / 200)); }
    var v = view(w, h, a - (b - a) * 0.05, b + (b - a) * 0.05, ylo - ymax * 0.12, ymax * 1.22);
    ctx.save();
    clip(ctx, v);
    for (i = 0; i < N; i++) {
      x0 = a + i * d;
      xs = rule.value === 'l' ? x0 : rule.value === 'r' ? x0 + d : x0 + d / 2;
      y = r[2](xs);
      S += y * d;
      ctx.fillStyle = C.accent; ctx.globalAlpha = 0.22;
      ctx.fillRect(v.X(x0), Math.min(v.Y(0), v.Y(y)), v.X(x0 + d) - v.X(x0), Math.abs(v.Y(y) - v.Y(0)));
      ctx.globalAlpha = 1; ctx.strokeStyle = C.accent; ctx.lineWidth = 1;
      ctx.strokeRect(v.X(x0), Math.min(v.Y(0), v.Y(y)), v.X(x0 + d) - v.X(x0), Math.abs(v.Y(y) - v.Y(0)));
      dot(ctx, v.X(xs), v.Y(y), 3, C.rose);
    }
    ctx.restore();
    axes(ctx, v, { zero: true });
    curve(ctx, v, r[2], 300, C['text-2'], 2.2);
    var exact = r[3](b) - r[3](a);
    ui.note.textContent = '黎曼和 = ' + fmt(S, 8) + '，精确积分 = ' + fmt(exact, 8) + '，差 = ' + sci(S - exact)
      + '（红点是每个小区间上取样点的位置）。';
  };
};

// 傅里叶级数部分和
defs['fourier-partial'] = function (ui) {
  var PI = Math.PI, k, s;
  var F = {
    sq: { f: function (x) { return x < 0 ? -1 : 1; }, jump: true,
          p: function (x, N) { s = 0; for (k = 0; k <= N; k++) s += Math.sin((2 * k + 1) * x) / (2 * k + 1); return 4 / PI * s; } },
    saw: { f: function (x) { return x / 2; }, jump: false,
           p: function (x, N) { s = 0; for (k = 1; k <= N; k++) s += (k % 2 ? 1 : -1) * Math.sin(k * x) / k; return s; } },
    abs: { f: Math.abs, jump: false,
           p: function (x, N) { s = 0; for (k = 0; k <= N; k++) s += Math.cos((2 * k + 1) * x) / Math.pow(2 * k + 1, 2); return PI / 2 - 4 / PI * s; } }
  };
  var fn = select(ui, '函数', [['sq', '方波 sgn x'], ['saw', '锯齿波 x/2'], ['abs', '|x|']], 'sq');
  var N = slider(ui, '项数', 1, 41, 1, 6, function (v) { return v; });
  var XT = [-PI, -PI / 2, 0, PI / 2, PI], XL = ['−π', '−π/2', '0', 'π/2', 'π'];
  ui.ratio = 1.9;
  ui.draw = function (ctx, w, h) {
    var f = F[fn.value], n = N.value - 1, i, x, dev = 0, top = 0;
    var v = view(w, h, -PI, PI, -1.9, 1.9);
    axes(ctx, v, { zero: true, xticks: XT, xfmt: function (t) { return XL[XT.indexOf(t)]; } });
    if (f.jump) {
      poly(ctx, v, [[-PI, -1], [-1e-9, -1]], C['text-2'], 2.2);
      poly(ctx, v, [[1e-9, 1], [PI, 1]], C['text-2'], 2.2);
    } else curve(ctx, v, f.f, 300, C['text-2'], 2.2);
    curve(ctx, v, function (t) { return f.p(t, n); }, 1500, C.accent, 2);
    for (i = 1; i <= 1200; i++) {                 // 1201 等分，采样点不会落在跳跃点上
      x = -PI + 2 * PI * i / 1201;
      if (f.jump) top = Math.max(top, f.p(x, n));
      else dev = Math.max(dev, Math.abs(f.p(x, n) - f.f(x)));
    }
    legend(ctx, v.pad.l + v.pw - 4, v.pad.t + 14, [[C['text-2'], '函数'], [C.accent, '部分和 Sₙ']]);
    ui.note.textContent = '部分和取了 ' + N.value + ' 项；'
      + (f.jump ? '它的最高点约为 ' + fmt(top, 4) + '，比函数值 1 高出 ' + fmt(top - 1, 4)
                + '（跳跃点旁的 Gibbs 过冲，项数再多也不会消失）。'
              : '它与函数的最大偏差约为 ' + fmt(dev, 4) + '。');
  };
};


/* ==========================================================================
   册 02 / 03 / 08：det-area · eig-quadric · quadratic-curves · complex-map
   ========================================================================== */
// 等比例坐标：x 范围给定，y 范围按绘图区的宽高比推出（横纵单位长度相同）
function sqView(w, h, xmin, xmax, pad) {
  pad = pad || { l: 40, r: 14, t: 10, b: 26 };
  var half = (xmax - xmin) / 2 * (h - pad.t - pad.b) / (w - pad.l - pad.r);
  return view(w, h, xmin, xmax, -half, half, pad);
}
// 带箭头的线段
function arrow(ctx, v, x0, y0, x1, y1, color, width) {
  var ax = v.X(x0), ay = v.Y(y0), bx = v.X(x1), by = v.Y(y1), ang = Math.atan2(by - ay, bx - ax), L = 9;
  line(ctx, ax, ay, bx, by, color, width || 2.2);
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx - L * Math.cos(ang - 0.42), by - L * Math.sin(ang - 0.42));
  ctx.lineTo(bx - L * Math.cos(ang + 0.42), by - L * Math.sin(ang + 0.42));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
// 折线，相邻两点在屏幕上跳得太远（越过极点或视野）时断开
function polyJump(ctx, v, pts, color, width, maxJump) {
  var run = [], i, lim = maxJump || 60;
  function flush() { if (run.length > 1) poly(ctx, v, run, color, width); run = []; }
  for (i = 0; i < pts.length; i++) {
    if (!isFinite(pts[i][1]) || !isFinite(pts[i][0])) { flush(); continue; }
    if (run.length && Math.abs(v.X(pts[i][0]) - v.X(run[run.length - 1][0])) + Math.abs(v.Y(pts[i][1]) - v.Y(run[run.length - 1][1])) > lim) flush();
    run.push(pts[i]);
  }
  flush();
}

// 行列式与面积
defs['det-area'] = function (ui) {
  var two = function (v) { return (+v).toFixed(2); };
  var ux = slider(ui, 'a₁₁', -3, 3, 0.25, 1, two), uy = slider(ui, 'a₂₁', -3, 3, 0.25, 0.5, two);
  var vx = slider(ui, 'a₁₂', -3, 3, 0.25, -0.5, two), vy = slider(ui, 'a₂₂', -3, 3, 0.25, 1.5, two);
  ui.ratio = 1.6;
  ui.draw = function (ctx, w, h) {
    var u = [ux.value, uy.value], t = [vx.value, vy.value], det = u[0] * t[1] - t[0] * u[1];
    var v = sqView(w, h, -3.9, 3.9);
    axes(ctx, v, { zero: true });
    poly(ctx, v, [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]], C.muted, 1.2, [4, 3]);
    var col = det < 0 ? C.rose : C.teal;
    ctx.save();
    clip(ctx, v);
    ctx.beginPath();
    ctx.moveTo(v.X(0), v.Y(0));
    ctx.lineTo(v.X(u[0]), v.Y(u[1]));
    ctx.lineTo(v.X(u[0] + t[0]), v.Y(u[1] + t[1]));
    ctx.lineTo(v.X(t[0]), v.Y(t[1]));
    ctx.closePath();
    ctx.globalAlpha = 0.26; ctx.fillStyle = col; ctx.fill();
    ctx.globalAlpha = 1; ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
    arrow(ctx, v, 0, 0, u[0], u[1], C.accent);
    arrow(ctx, v, 0, 0, t[0], t[1], C.violet);
    text(ctx, 'u = (a₁₁, a₂₁)', v.X(u[0]), v.Y(u[1]) + 16, C.accent, 'center');
    text(ctx, 'v = (a₁₂, a₂₂)', v.X(t[0]), v.Y(t[1]) + 16, C.violet, 'center');
    text(ctx, '虚线：单位正方形', v.pad.l + 8, v.pad.t + 14, C.muted);
    ui.note.textContent = 'det A = ' + fmt(det, 4) + '；平行四边形的面积 = |det A| = ' + fmt(Math.abs(det), 4)
      + (Math.abs(det) < 1e-9 ? '。两列共线，面积退化为 0。'
        : det < 0 ? '。行列式为负：从 u 转到 v 变成了顺时针，定向翻转。' : '。');
  };
};

// 特征值与二次型：xᵀAx = 1（A 对称）
defs['eig-quadric'] = function (ui) {
  var one = function (v) { return (+v).toFixed(1); };
  var sa = slider(ui, 'a', -3, 3, 0.1, 3, one), sb = slider(ui, 'b', -3, 3, 0.1, 1, one), sd = slider(ui, 'd', -3, 3, 0.1, 1, one);
  ui.ratio = 1.5;
  ui.draw = function (ctx, w, h) {
    var a = sa.value, b = sb.value, d = sd.value, half = (a + d) / 2, disc = Math.sqrt(Math.pow((a - d) / 2, 2) + b * b);
    var l1 = half + disc, l2 = half - disc, th = 0.5 * Math.atan2(2 * b, a - d);
    var e1 = [Math.cos(th), Math.sin(th)], e2 = [-Math.sin(th), Math.cos(th)];
    var v = sqView(w, h, -4.2, 4.2), pts = [], i, t, kind;
    axes(ctx, v, { zero: true });
    // 曲线：在特征向量坐标系里是 λ₁u² + λ₂v² = 1
    if (l1 > 1e-9 && l2 > 1e-9) {
      kind = '椭圆';
      for (i = 0; i <= 240; i++) pts.push([Math.cos(i / 240 * 2 * Math.PI) / Math.sqrt(l1), Math.sin(i / 240 * 2 * Math.PI) / Math.sqrt(l2)]);
    } else if (l1 > 1e-9 && l2 < -1e-9) {
      kind = '双曲线';
      for (i = -120; i <= 120; i++) pts.push([Math.cosh(i / 25) / Math.sqrt(l1), Math.sinh(i / 25) / Math.sqrt(-l2)]);
      for (i = 120; i >= -120; i--) pts.push([-Math.cosh(i / 25) / Math.sqrt(l1), Math.sinh(i / 25) / Math.sqrt(-l2)]);
    } else if (l1 > 1e-9) {
      kind = '两条平行直线（退化的抛物型）';
      for (i = -120; i <= 120; i++) pts.push([1 / Math.sqrt(l1), i / 12]);
      for (i = -120; i <= 120; i++) pts.push([-1 / Math.sqrt(l1), i / 12]);
    } else {
      kind = '没有实点（A 负定或负半定）';
    }
    // 变回原坐标
    pts = pts.map(function (p) { return [p[0] * e1[0] + p[1] * e2[0], p[0] * e1[1] + p[1] * e2[1]]; });
    poly(ctx, v, pts, C.accent, 2.4);
    line(ctx, v.X(-6 * e1[0]), v.Y(-6 * e1[1]), v.X(6 * e1[0]), v.Y(6 * e1[1]), C.teal, 1.2, [5, 4]);
    line(ctx, v.X(-6 * e2[0]), v.Y(-6 * e2[1]), v.X(6 * e2[0]), v.Y(6 * e2[1]), C.violet, 1.2, [5, 4]);
    arrow(ctx, v, 0, 0, 1.3 * e1[0], 1.3 * e1[1], C.teal);
    arrow(ctx, v, 0, 0, 1.3 * e2[0], 1.3 * e2[1], C.violet);
    text(ctx, 'λ₁', v.X(1.55 * e1[0]), v.Y(1.55 * e1[1]), C.teal, 'center');
    text(ctx, 'λ₂', v.X(1.55 * e2[0]), v.Y(1.55 * e2[1]), C.violet, 'center');
    ui.note.textContent = 'A = [[' + one(a) + ', ' + one(b) + '], [' + one(b) + ', ' + one(d) + ']]：λ₁ = ' + fmt(l1, 4) + '，λ₂ = ' + fmt(l2, 4)
      + '；曲线 xᵀAx = 1 是' + kind + '，它的主方向就是两个特征向量（虚线）。';
  };
};

// 二次曲线与离心率：焦点在原点，准线 x = −p，r = ep / (1 − e cos θ)
defs['quadratic-curves'] = function (ui) {
  var e = slider(ui, '离心率 e', 0.05, 2.5, 0.01, 0.6, function (v) { return (+v).toFixed(2); });
  var p = slider(ui, '焦参数 p', 0.5, 3, 0.1, 1.5, function (v) { return (+v).toFixed(1); });
  ui.ratio = 1.6;
  ui.draw = function (ctx, w, h) {
    var ee = e.value, pp = p.value, v = sqView(w, h, -6, 6), pts = [], i, th, r, kind, extra = '';
    axes(ctx, v, { zero: false });
    for (i = 0; i <= 1440; i++) {
      th = i / 1440 * 2 * Math.PI;
      r = ee * pp / (1 - ee * Math.cos(th));
      pts.push(r > 0 && isFinite(r) && r < 300 ? [r * Math.cos(th), r * Math.sin(th)] : [r * Math.cos(th), NaN]);
    }
    poly(ctx, v, pts, C.accent, 2.4);
    line(ctx, v.X(-pp), v.pad.t, v.X(-pp), v.pad.t + v.ph, C.rose, 1.6, [6, 4]);
    text(ctx, '准线 x = −p', v.X(-pp), v.pad.t + 14, C.rose, 'center');
    dot(ctx, v.X(0), v.Y(0), 5, C['text-2']);
    text(ctx, '焦点', v.X(0) + 8, v.Y(0) - 8, C['text-2']);
    if (Math.abs(ee - 1) < 1e-9) {
      kind = '抛物线（e = 1）';
    } else if (ee < 1) {
      var A = ee * pp / (1 - ee * ee), c = A * ee, B = A * Math.sqrt(1 - ee * ee);
      kind = '椭圆（0 < e < 1）';
      extra = '；半长轴 a = ' + fmt(A, 4) + '，半短轴 b = ' + fmt(B, 4) + '，c = ae = ' + fmt(c, 4);
      dot(ctx, v.X(2 * c), v.Y(0), 5, C['text-2'], true);
      text(ctx, '另一个焦点', v.X(2 * c) + 8, v.Y(0) - 8, C['text-2']);
    } else {
      var A2 = ee * pp / (ee * ee - 1), c2 = A2 * ee;
      kind = '双曲线（e > 1）';
      extra = '；实半轴 a = ' + fmt(A2, 4) + '，半焦距 c = ae = ' + fmt(c2, 4) + '，图中是离焦点较近的一支';
    }
    // 到焦点的距离与到准线的距离之比恒为 e：在曲线上取 θ = 120° 的点演示
    th = 2 * Math.PI / 3;
    r = ee * pp / (1 - ee * Math.cos(th));
    if (r < 300) {
      var X = r * Math.cos(th), Y = r * Math.sin(th);
      line(ctx, v.X(0), v.Y(0), v.X(X), v.Y(Y), C.teal, 1.6);
      line(ctx, v.X(X), v.Y(Y), v.X(-pp), v.Y(Y), C.rose, 1.6, [4, 3]);
      text(ctx, 'r', v.X(X / 2), v.Y(Y / 2) - 6, C.teal, 'center');
      extra += '。示例点：到焦点 ' + fmt(r, 4) + '，到准线 ' + fmt(X + pp, 4) + '，比值 ' + fmt(r / (X + pp), 4);
    }
    ui.note.textContent = 'e = ' + (+ee).toFixed(2) + '：' + kind + extra;
  };
};

// 复变函数的共形映射：左 z 平面的网格，右它的像
defs['complex-map'] = function (ui) {
  var maps = {
    sq: { name: 'w = z²', R: 4.6, f: function (x, y) { return [x * x - y * y, 2 * x * y]; } },
    inv: { name: 'w = 1/z', R: 4.6, f: function (x, y) { var d = x * x + y * y; return d < 1e-6 ? [NaN, NaN] : [x / d, -y / d]; } },
    exp: { name: 'w = eᶻ', R: 8, f: function (x, y) { var m = Math.exp(x); return [m * Math.cos(y), m * Math.sin(y)]; } },
    cube: { name: 'w = z³（幂函数）', R: 8, f: function (x, y) { return [x * x * x - 3 * x * y * y, 3 * x * x * y - y * y * y]; } }
  };
  var mp = select(ui, '映射', [['sq', 'z²'], ['inv', '1/z'], ['exp', 'eᶻ'], ['cube', 'z³']], 'sq');
  ui.ratio = 1.75;
  ui.draw = function (ctx, w, h) {
    var f = maps[mp.value], R = maps[mp.value].R, gap = 30, side = (w - 28 - gap) / 2, c, i, j, pts, q;
    function panel(xoff, xmax) {
      var pad = { l: 14 + xoff, r: w - 14 - xoff - side, t: 24, b: 26 };
      var v0 = view(w, h, -xmax, xmax, 0, 1, pad), half = xmax * v0.ph / v0.pw;
      return view(w, h, -xmax, xmax, -half, half, pad);
    }
    var vl = panel(0, 2.3), vr = panel(side + gap, R);
    axes(ctx, vl, { zero: true }); axes(ctx, vr, { zero: true });
    text(ctx, 'z 平面：间距 0.5 的网格', vl.pad.l + 6, 14, C['text-2']);
    text(ctx, 'w 平面：' + f.name, vr.pad.l + 6, 14, C['text-2']);
    for (c = -2; c <= 2.001; c += 0.5) {
      pts = [];
      for (i = 0; i <= 120; i++) { q = f.f(c, -2 + 4 * i / 120); pts.push(q); }
      polyJump(ctx, vr, pts, C.accent, 1.3);
      poly(ctx, vl, [[c, -2], [c, 2]], c === 0 ? C['border-strong'] : C.accent, c === 0 ? 1.6 : 1.3);
      pts = [];
      for (i = 0; i <= 120; i++) { q = f.f(-2 + 4 * i / 120, c); pts.push(q); }
      polyJump(ctx, vr, pts, C.teal, 1.3);
      poly(ctx, vl, [[-2, c], [2, c]], c === 0 ? C['border-strong'] : C.teal, c === 0 ? 1.6 : 1.3);
    }
    ui.note.textContent = '竖线（蓝）与横线（青）在映射下仍然处处垂直相交——保角性只在 f′(z) = 0 的点失效'
      + (mp.value === 'sq' ? '（z² 在 z = 0 处）。' : mp.value === 'cube' ? '（z³ 在 z = 0 处）。' : mp.value === 'inv' ? '（1/z 在 z = 0 没有定义）。' : '（eᶻ 处处保角）。');
  };
};


/* ==========================================================================
   册 15 / 18：probability-tree · normal-clt · gradient-descent
   ========================================================================== */
// 可复现的伪随机数（mulberry32）
function prng(seed) {
  var a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 概率树与全概率公式
defs['probability-tree'] = function (ui) {
  var pct = function (v) { return Math.round(v * 100) + '%'; };
  var pB = slider(ui, 'P(B₁)', 0, 1, 0.01, 0.6, pct);
  var q1 = slider(ui, 'P(A | B₁)', 0, 1, 0.01, 0.3, pct);
  var q2 = slider(ui, 'P(A | B₂)', 0, 1, 0.01, 0.7, pct);
  ui.ratio = 1.45;
  ui.draw = function (ctx, w, h) {
    var p = pB.value, a = q1.value, b = q2.value, PA = p * a + (1 - p) * b;
    var x0 = w * 0.1, x1 = w * 0.5, x2 = w * 0.9, y0 = h * 0.5, y1 = h * 0.27, y2 = h * 0.73, dy = h * 0.14;
    function edge(xa, ya, xb, yb, hot, prob, above) {
      line(ctx, xa, ya, xb, yb, hot ? C.teal : C['border-strong'], hot ? 3 : 1.6);
      ctx.font = C.fontBig;
      text(ctx, prob, (xa + xb) / 2 + 6, (ya + yb) / 2 + (above ? -9 : 15), hot ? C.teal : C.muted);
    }
    function node(x, y, name, sub, hot) {
      dot(ctx, x, y, hot ? 11 : 8, hot ? C.teal : C['surface-2'], false);
      dot(ctx, x, y, hot ? 11 : 8, hot ? C.teal : C['border-strong'], true);
      text(ctx, name, x, y + 4, hot ? '#ffffff' : C.text, 'center', 'middle', C.fontBig);
      if (sub) text(ctx, sub, x, y + (y > h * 0.4 && y < h * 0.6 ? 26 : -18), C.muted, 'center');
    }
    edge(x0, y0, x1, y1, p * a > 0 || p * (1 - a) > 0, pct(p), true);
    edge(x0, y0, x1, y2, true, pct(1 - p), false);
    edge(x1, y1, x2, y1 - dy, a > 0, pct(a), true);
    edge(x1, y1, x2, y1 + dy, false, pct(1 - a), false);
    edge(x1, y2, x2, y2 - dy, b > 0, pct(b), true);
    edge(x1, y2, x2, y2 + dy, false, pct(1 - b), false);
    node(x0, y0, '开始');
    node(x1, y1, 'B₁');
    node(x1, y2, 'B₂');
    node(x2, y1 - dy, 'A', pct(p * a), a > 0);
    node(x2, y1 + dy, '非 A', pct(p * (1 - a)), false);
    node(x2, y2 - dy, 'A', pct((1 - p) * b), b > 0);
    node(x2, y2 + dy, '非 A', pct((1 - p) * (1 - b)), false);
    ui.note.textContent = 'P(A) = ' + pct(p) + ' × ' + pct(a) + ' + ' + pct(1 - p) + ' × ' + pct(b) + ' = ' + fmt(PA, 4)
      + (PA > 0 ? '；反过来，P(B₁ | A) = ' + fmt(p * a / PA, 4) + '，P(B₂ | A) = ' + fmt((1 - p) * b / PA, 4) + '。'
                : '；P(A) = 0 时条件概率 P(B | A) 没有定义。');
  };
};

// 正态分布与中心极限定理
defs['normal-clt'] = function (ui) {
  var pops = {
    uni: { name: '均匀 U(0,1)', mu: 0.5, sd: Math.sqrt(1 / 12), sample: function (r) { return r(); } },
    exp: { name: '指数 Exp(1)', mu: 1, sd: 1, sample: function (r) { return -Math.log(1 - r()); } },
    ber: { name: '伯努利 B(0.3)', mu: 0.3, sd: Math.sqrt(0.21), sample: function (r) { return r() < 0.3 ? 1 : 0; } }
  };
  var sizes = [1, 2, 4, 8, 16, 32, 64, 128];
  var pop = select(ui, '总体分布', [['uni', '均匀 U(0,1)'], ['exp', '指数 Exp(1)'], ['ber', '伯努利 B(0.3)']], 'uni');
  var ns = slider(ui, '样本量 n', 0, sizes.length - 1, 1, 2, function (v) { return sizes[+v]; });
  var st = { seed: 1, data: null, mean: 0, sd: 0 };
  var M = 3000;
  function sample() {
    var P = pops[pop.value], n = sizes[ns.value], r = prng(st.seed), s, i, k, sums = [], m = 0, s2 = 0;
    for (k = 0; k < M; k++) {
      s = 0;
      for (i = 0; i < n; i++) s += P.sample(r);
      sums.push(s / n);
      m += s / n;
    }
    m /= M;
    for (k = 0; k < M; k++) s2 += (sums[k] - m) * (sums[k] - m);
    st.data = sums; st.mean = m; st.sd = Math.sqrt(s2 / (M - 1)); st.seed = (r() * 4294967296) >>> 0;
  }
  button(ui, '抽样 3000 次', function () { sample(); ui.redraw(); });
  ns.on(function () { st.data = null; });
  pop.on(function () { st.data = null; });
  ui.resetAll.push(function () { st.seed = 1; st.data = null; });
  ui.ratio = 1.8;
  ui.draw = function (ctx, w, h) {
    var P = pops[pop.value], n = sizes[ns.value], se = P.sd / Math.sqrt(n);
    if (!st.data) {
      ctx.fillStyle = C['surface-2']; ctx.fillRect(0, 0, w, h);
      text(ctx, '点击「抽样 3000 次」：每次抽 n 个样本并取平均，画出这 3000 个样本均值的直方图。', w / 2, h / 2, C.muted, 'center', 'middle', C.fontBig);
      ui.note.textContent = '总体：' + P.name + '，均值 μ = ' + fmt(P.mu, 4) + '，标准差 σ = ' + fmt(P.sd, 4) + '；样本量 n = ' + n + '。';
      return;
    }
    var half = Math.max(4.2 * se, 0.55), lo = P.mu - half, hi = P.mu + half, K = 40, bw = (hi - lo) / K;
    var cnt = new Array(K), i, x, ymax = 0, peak = 1 / (se * Math.sqrt(2 * Math.PI));
    for (i = 0; i < K; i++) cnt[i] = 0;
    for (i = 0; i < M; i++) { x = st.data[i]; if (x >= lo && x < hi) cnt[Math.floor((x - lo) / bw)]++; }
    for (i = 0; i < K; i++) ymax = Math.max(ymax, cnt[i] / (M * bw));
    var v = view(w, h, lo, hi, 0, Math.max(ymax, peak) * 1.12);
    axes(ctx, v);
    for (i = 0; i < K; i++) {
      ctx.fillStyle = C.teal; ctx.globalAlpha = 0.55;
      ctx.fillRect(v.X(lo + i * bw) + 0.5, v.Y(cnt[i] / (M * bw)), Math.max(1, v.X(lo + (i + 1) * bw) - v.X(lo + i * bw) - 1), v.Y(0) - v.Y(cnt[i] / (M * bw)));
    }
    ctx.globalAlpha = 1;
    curve(ctx, v, function (t) { return Math.exp(-Math.pow(t - P.mu, 2) / (2 * se * se)) / (se * Math.sqrt(2 * Math.PI)); }, 200, C.accent, 2.4);
    line(ctx, v.X(P.mu), v.pad.t, v.X(P.mu), v.pad.t + v.ph, C.muted, 1, [3, 3]);
    text(ctx, 'μ', v.X(P.mu), v.pad.t + 12, C.muted, 'center');
    legend(ctx, v.pad.l + v.pw - 4, v.pad.t + 14, [[C.teal, '样本均值的直方图'], [C.accent, '正态 N(μ, σ²/n)']]);
    ui.note.textContent = 'n = ' + n + '：3000 个样本均值的平均值 = ' + fmt(st.mean, 4) + '（μ = ' + fmt(P.mu, 4) + '），标准差 = ' + fmt(st.sd, 4)
      + '（σ/√n = ' + fmt(se, 4) + '）。n 越大，直方图越窄、越像钟形。';
  };
};

// 等高线（marching squares）
function contours(ctx, v, f, levels) {
  var N = 46, i, j, k, L, p = [], dx = (v.xmax - v.xmin) / N, dy = (v.ymax - v.ymin) / N;
  for (i = 0; i <= N; i++) { p[i] = []; for (j = 0; j <= N; j++) p[i][j] = f(v.xmin + dx * i, v.ymin + dy * j); }
  ctx.save();
  clip(ctx, v);
  ctx.strokeStyle = C['border-strong']; ctx.lineWidth = 1;
  for (k = 0; k < levels.length; k++) {
    L = levels[k];
    ctx.beginPath();
    for (i = 0; i < N; i++) {
      for (j = 0; j < N; j++) {
        var a = p[i][j], b = p[i + 1][j], c = p[i + 1][j + 1], d = p[i][j + 1], x0 = v.xmin + dx * i, y0 = v.ymin + dy * j, pts = [], s;
        if (a === b && b === c && c === d) continue;
        if ((a - L) * (b - L) < 0) { s = (L - a) / (b - a); pts.push([v.X(x0 + s * dx), v.Y(y0)]); }
        if ((b - L) * (c - L) < 0) { s = (L - b) / (c - b); pts.push([v.X(x0 + dx), v.Y(y0 + s * dy)]); }
        if ((d - L) * (c - L) < 0) { s = (L - d) / (c - d); pts.push([v.X(x0 + s * dx), v.Y(y0 + dy)]); }
        if ((a - L) * (d - L) < 0) { s = (L - a) / (d - a); pts.push([v.X(x0), v.Y(y0 + s * dy)]); }
        if (pts.length >= 2) { ctx.moveTo(pts[0][0], pts[0][1]); ctx.lineTo(pts[1][0], pts[1][1]); }
        if (pts.length === 4) { ctx.moveTo(pts[2][0], pts[2][1]); ctx.lineTo(pts[3][0], pts[3][1]); }
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

// 梯度下降
defs['gradient-descent'] = function (ui) {
  var F = {
    quad: { name: '二次型 ½(8x² + y²)', f: function (x, y) { return 4 * x * x + 0.5 * y * y; }, g: function (x, y) { return [8 * x, y]; }, dom: 1.4, start: [1.1, 1.0], lmax: 8 },
    rosen: { name: 'Rosenbrock 函数', f: function (x, y) { return Math.pow(1 - x, 2) + 5 * Math.pow(y - x * x, 2); },
             g: function (x, y) { return [-2 * (1 - x) - 20 * x * (y - x * x), 10 * (y - x * x)]; }, dom: 2, start: [-1.2, 1.6], lmax: 30 }
  };
  var fn = select(ui, '目标函数', [['quad', '二次型 ½(8x² + y²)'], ['rosen', 'Rosenbrock 函数']], 'quad');
  var alpha = slider(ui, '步长 α', 0, 1, 0.005, 0.45, function (t) { return sci(0.0005 * Math.pow(600, +t)); });
  var st = { path: null, timer: null };
  function reset() {
    if (st.timer) { clearInterval(st.timer); st.timer = null; }
    st.path = [F[fn.value].start.slice()];
  }
  function step() {
    var f = F[fn.value], cur = st.path[st.path.length - 1], g = f.g(cur[0], cur[1]), a = 0.0005 * Math.pow(600, alpha.value);
    if (!isFinite(cur[0]) || Math.abs(cur[0]) > 1e4 || Math.hypot(g[0], g[1]) < 1e-4 || st.path.length > 600) return false;
    st.path.push([cur[0] - a * g[0], cur[1] - a * g[1]]);
    return true;
  }
  function stopIfDone() {
    var f = F[fn.value], cur = st.path[st.path.length - 1], g = f.g(cur[0], cur[1]);
    if (!isFinite(cur[0]) || Math.abs(cur[0]) > 1e4 || Math.hypot(g[0], g[1]) < 1e-4 || st.path.length > 600) {
      if (st.timer) { clearInterval(st.timer); st.timer = null; }
      run.textContent = '连续';
    }
  }
  button(ui, '单步', function () { if (st.path && step()) { ui.redraw(); stopIfDone(); } });
  var run = button(ui, '连续', function () {
    if (st.timer) { clearInterval(st.timer); st.timer = null; run.textContent = '连续'; return; }
    run.textContent = '暂停';
    st.timer = setInterval(function () { if (step()) { ui.redraw(); stopIfDone(); } }, 80);
  });
  alpha.on(function () { if (st.timer) { clearInterval(st.timer); st.timer = null; run.textContent = '连续'; } });
  fn.on(function () { if (st.timer) { clearInterval(st.timer); st.timer = null; run.textContent = '连续'; } reset(); });
  ui.resetAll.push(function () { reset(); run.textContent = '连续'; });
  ui.ratio = 1.35;
  ui.draw = function (ctx, w, h) {
    var f = F[fn.value], i, cur, g, levels = [];
    if (!st.path) reset();
    var v = sqView(w, h, -f.dom, f.dom);
    for (i = 1; i <= 10; i++) levels.push(f.lmax * Math.pow(i / 10, 2));
    axes(ctx, v, { zero: true });
    contours(ctx, v, f.f, levels);
    var pts = st.path.map(function (p) { return isFinite(p[0]) && Math.abs(p[0]) < 1e4 ? p : [p[0], NaN]; });
    poly(ctx, v, pts, C.accent, 1.8);
    for (i = 0; i < st.path.length; i++) if (isFinite(st.path[i][0]) && Math.abs(st.path[i][0]) < 1e4) dot(ctx, v.X(st.path[i][0]), v.Y(st.path[i][1]), 2.6, C.accent);
    cur = st.path[st.path.length - 1];
    g = f.g(isFinite(cur[0]) ? cur[0] : 0, isFinite(cur[1]) ? cur[1] : 0);
    if (isFinite(cur[0]) && Math.abs(cur[0]) < 1e4) {
      dot(ctx, v.X(cur[0]), v.Y(cur[1]), 6, C.rose);
      arrow(ctx, v, cur[0], cur[1], cur[0] - g[0], cur[1] - g[1], C.rose, 2);
    }
    ui.note.textContent = '第 ' + (st.path.length - 1) + ' 步：(x, y) = (' + fmt(cur[0], 5) + ', ' + fmt(cur[1], 5) + ')，f = ' + sci(f.f(cur[0], cur[1]))
      + '，‖∇f‖ = ' + sci(Math.hypot(g[0], g[1]))
      + (!isFinite(cur[0]) || Math.abs(cur[0]) > 1e4 ? ' —— 步长太大，迭代发散了。'
        : Math.hypot(g[0], g[1]) < 1e-4 ? ' —— 已收敛。' : '（红色箭头是负梯度方向）。');
  };
};


/* ==========================================================================
   册 19 / 20 / 21 / 24：runge-phenomenon · quadrature · root-finding · lu-qr ·
   ode-step · convolution
   ========================================================================== */
// 插值与 Runge 现象：等距节点上的 Lagrange 插值
defs['runge-phenomenon'] = function (ui) {
  var f = function (x) { return 1 / (1 + 25 * x * x); };
  var N = slider(ui, '等距节点数', 3, 25, 1, 7, function (v) { return v + ' 个'; });
  ui.ratio = 1.9;
  ui.draw = function (ctx, w, h) {
    var n = N.value, xs = [], ws = [], ys = [], i, x, c = 1, k, E = 0, Ex = 0;
    for (i = 0; i < n; i++) {                       // 等距节点的重心权：(−1)^i · C(n−1, i)
      xs.push(-1 + 2 * i / (n - 1));
      ys.push(f(xs[i]));
      ws.push((i % 2 ? -1 : 1) * c);
      c = c * (n - 1 - i) / (i + 1);
    }
    function p(x) {                                 // 重心插值公式
      var j, ss = 0, tt = 0, dd;
      for (j = 0; j < n; j++) {
        if (x === xs[j]) return ys[j];
        dd = ws[j] / (x - xs[j]);
        ss += dd * ys[j];
        tt += dd;
      }
      return ss / tt;
    }
    for (k = 0; k <= 4000; k++) {
      x = -1 + k / 2000;
      if (Math.abs(p(x) - f(x)) > E) { E = Math.abs(p(x) - f(x)); Ex = x; }
    }
    var v = view(w, h, -1.05, 1.05, Math.max(-0.7, 1 - E * 1.08), Math.min(1 + E * 1.08, 80));
    axes(ctx, v);
    curve(ctx, v, f, 400, C['text-2'], 2.2);
    curve(ctx, v, p, 2400, C.accent, 2);
    for (i = 0; i < n; i++) dot(ctx, v.X(xs[i]), v.Y(ys[i]), 4.5, C.rose);
    line(ctx, v.X(Ex), v.Y(f(Ex)), v.X(Ex), v.Y(Math.max(v.ymin, Math.min(v.ymax, p(Ex)))), C.rose, 3);
    legend(ctx, v.pad.l + v.pw - 4, v.pad.t + 14, [[C['text-2'], 'f(x) = 1/(1+25x²)'], [C.accent, '插值多项式'], [C.rose, '节点 / 最大误差']]);
    ui.note.textContent = '节点数 n = ' + n + '（多项式次数 ' + (n - 1) + '）：插值多项式与函数的最大误差 ≈ ' + sci(E)
      + (E > 0.5 ? '，出现在区间端点附近（x ≈ ' + Ex.toFixed(2) + '）。节点越多，端点附近的振荡越剧烈。' : '。');
  };
};

// 数值积分与误差阶：∫₁² dx/x = ln 2
defs['quadrature'] = function (ui) {
  var f = function (x) { return 1 / x; }, a = 1, b = 2, I = Math.log(2), FLOOR = 1e-17;
  var rules = {
    trap: { name: '梯形', col: 'rose', order: 2, q: function (n) { var hh = (b - a) / n, s = (f(a) + f(b)) / 2, i; for (i = 1; i < n; i++) s += f(a + i * hh); return s * hh; } },
    simp: { name: 'Simpson', col: 'green', order: 4, q: function (n) { if (n % 2) n++; var hh = (b - a) / n, s = f(a) - f(b), i; for (i = 1; i < n; i++) s += (i % 2 ? 4 : 2) * f(a + i * hh); return s * hh / 3; } },
    mid: { name: '中矩形', col: 'teal', order: 2, q: function (n) { var hh = (b - a) / n, s = 0, i; for (i = 0; i < n; i++) s += f(a + (i + 0.5) * hh); return s * hh; } }
  };
  var keys = ['trap', 'simp', 'mid'];
  var rule = select(ui, '求积公式', [['trap', '梯形'], ['simp', 'Simpson'], ['mid', '中矩形']], 'trap');
  var n = slider(ui, '小区间数 n', 1, 200, 1, 8, function (v) { return v; });
  ui.ratio = 1.7;
  ui.draw = function (ctx, w, h) {
    var log10 = Math.log(10), errs = {}, i, k, nn, key;
    for (k = 0; k < keys.length; k++) {
      errs[keys[k]] = [];
      for (nn = 1; nn <= 200; nn++) errs[keys[k]].push(Math.max(FLOOR, Math.abs(I - rules[keys[k]].q(nn))));
    }
    var xt = [1, 2, 5, 10, 20, 50, 100, 200], yt = [];
    for (i = 0; i >= -16; i -= 2) yt.push(i);
    var v = view(w, h, 0, Math.log(200) / log10, -16.6, 0.6, { l: 58, r: 16, t: 12, b: 28 });
    axes(ctx, v, {
      xticks: xt.map(function (t) { return Math.log(t) / log10; }), xfmt: function (t) { return String(Math.round(Math.pow(10, t))); },
      yticks: yt, yfmt: function (t) { return '10' + sup(Math.round(t)); }
    });
    text(ctx, '误差 |I − Qₙ|（对数坐标）', v.pad.l + 6, v.pad.t + 13, C.muted);
    text(ctx, '小区间数 n（对数坐标）', v.pad.l + v.pw, v.pad.t + v.ph + 18, C.muted, 'right');
    for (k = 0; k < keys.length; k++) {
      key = keys[k];
      poly(ctx, v, errs[key].map(function (e, idx) { return [Math.log(idx + 1) / log10, Math.log(e) / log10]; }),
           C[rules[key].col], key === rule.value ? 2.4 : 1.2, key === rule.value ? [] : [5, 4]);
    }
    var nn = n.value, Q = rules[rule.value].q(nn), En = Math.abs(I - Q);
    dot(ctx, v.X(Math.log(nn) / log10), v.Y(Math.log(En) / log10), 6.5, C[rules[rule.value].col]);
    legend(ctx, v.pad.l + v.pw - 4, v.pad.t + v.ph - 10, keys.map(function (key) {
      return [C[rules[key].col], rules[key].name + '（理论阶 ' + rules[key].order + '）'];
    }));
    var extra = '';
    if (nn >= 2 && En > 2 * FLOOR) {
      var ratio = Math.abs(I - rules[rule.value].q(nn >> 1)) / En;
      if (isFinite(ratio) && ratio > 1.0001) extra = '；n 减半时误差是现在的 ' + fmt(ratio, 2) + ' 倍，观测阶 ≈ log₂ ' + fmt(ratio, 2) + ' = ' + fmt(Math.log(ratio) / Math.LN2, 2);
    }
    ui.note.textContent = 'n = ' + nn + '：Qₙ = ' + Q.toFixed(12) + '，误差 |I − Qₙ| = ' + sci(En) + extra
      + '。曲线右端变平，是舍入误差的地板（约 10⁻¹⁶）。';
  };
};

// 二分法与牛顿法求根
defs['root-finding'] = function (ui) {
  var eqs = {
    x3: { name: 'x³ − x − 2 = 0', f: function (x) { return x * x * x - x - 2; }, df: function (x) { return 3 * x * x - 1; }, a: 1, b: 2 },
    cosx: { name: 'cos x = x', f: function (x) { return Math.cos(x) - x; }, df: function (x) { return -Math.sin(x) - 1; }, a: 0, b: 1 },
    sqrt2: { name: 'x² = 2', f: function (x) { return x * x - 2; }, df: function (x) { return 2 * x; }, a: 1, b: 2 }
  };
  var eq = select(ui, '方程', [['x3', 'x³ − x − 2 = 0'], ['cosx', 'cos x = x'], ['sqrt2', 'x² = 2']], 'x3');
  var meth = select(ui, '方法', [['bisect', '二分法'], ['newton', '牛顿法']], 'bisect');
  var x0 = slider(ui, '初值 x₀（牛顿法用）', 0, 2, 0.01, 1.7, function (v) { return (+v).toFixed(2); });
  var st = { pts: [], lo: 1, hi: 2, msg: '' };
  function reset() { var E = eqs[eq.value]; st.pts = []; st.lo = E.a; st.hi = E.b; st.msg = ''; }
  button(ui, '单步', function () {
    var E = eqs[eq.value], x, d;
    if (st.msg) return;
    if (meth.value === 'bisect') {
      x = (st.lo + st.hi) / 2;
      if (E.f(st.lo) * E.f(x) <= 0) st.hi = x; else st.lo = x;
    } else {
      x = st.pts.length ? st.pts[st.pts.length - 1] : x0.value;
      d = E.df(x);
      if (Math.abs(d) < 1e-12) { st.msg = 'x' + sub(st.pts.length + 1) + ' 处导数几乎为 0，牛顿法无法继续。'; ui.redraw(); return; }
      x = x - E.f(x) / d;
      if (!isFinite(x) || x < E.a - 1.5 || x > E.b + 1.5) { st.msg = '迭代点跑出了区间，牛顿法发散——换一个初值试试。'; ui.redraw(); return; }
    }
    st.pts.push(x);
    ui.redraw();
  });
  eq.on(reset); meth.on(reset); x0.on(reset);
  ui.resetAll.push(reset);
  ui.ratio = 1.9;
  ui.draw = function (ctx, w, h) {
    var E = eqs[eq.value], lo = E.a, hi = E.b, k, m, i, x, ymin = 0, ymax = 0;
    for (k = 0; k < 80; k++) { m = (lo + hi) / 2; if (E.f(lo) * E.f(m) <= 0) hi = m; else lo = m; }
    var r = (lo + hi) / 2, pad = (E.b - E.a) * 0.35, xmin = E.a - pad, xmax = E.b + pad;
    for (i = 0; i <= 200; i++) { x = E.f(xmin + (xmax - xmin) * i / 200); ymin = Math.min(ymin, x); ymax = Math.max(ymax, x); }
    var v = view(w, h, xmin, xmax, ymin - (ymax - ymin) * 0.12, ymax + (ymax - ymin) * 0.2);
    axes(ctx, v, { zero: true });
    if (meth.value === 'bisect') {
      ctx.save();
      ctx.globalAlpha = 0.14; ctx.fillStyle = C.accent;
      ctx.fillRect(v.X(st.lo), v.pad.t, v.X(st.hi) - v.X(st.lo), v.ph);
      ctx.restore();
      text(ctx, '当前区间', (v.X(st.lo) + v.X(st.hi)) / 2, v.pad.t + 14, C.accent, 'center');
    }
    curve(ctx, v, E.f, 400, C['text-2'], 2.2);
    dot(ctx, v.X(r), v.Y(0), 5, C.green);
    text(ctx, '精确根 r ≈ ' + r.toFixed(6), v.X(r), v.Y(0) + 20, C.green, 'center');
    for (i = 0; i < st.pts.length; i++) {
      x = st.pts[i];
      line(ctx, v.X(x), v.Y(0), v.X(x), v.Y(E.f(x)), C.amber, 1, [3, 3]);
      if (i) line(ctx, v.X(st.pts[i - 1]), v.Y(0) - 5, v.X(x), v.Y(0) - 5, C.amber, 1.5);
      dot(ctx, v.X(x), v.Y(0), i === st.pts.length - 1 ? 6 : 4, C.amber);
      text(ctx, 'x' + sub(i + 1), v.X(x), v.Y(0) - 13, C.amber, 'center');
    }
    if (!st.pts.length && meth.value === 'newton') {
      dot(ctx, v.X(x0.value), v.Y(0), 6, C.amber);
      text(ctx, 'x₀', v.X(x0.value), v.Y(0) - 13, C.amber, 'center');
    }
    var last = st.pts[st.pts.length - 1];
    ui.note.textContent = st.msg || (st.pts.length
      ? '第 ' + st.pts.length + ' 步：x' + sub(st.pts.length) + ' = ' + last.toFixed(10) + '，误差 |x − r| = ' + sci(Math.abs(last - r))
        + (meth.value === 'bisect' ? '；新区间长度 = ' + sci(st.hi - st.lo) + '。' : '。')
      : '点击「单步」开始迭代。' + (meth.value === 'bisect' ? '二分法每次取区间中点，保留两端异号的那一半。' : '牛顿法：xₖ₊₁ = xₖ − f(xₖ)/f′(xₖ)。'));
  };
};

// 3×3 的 LU（列主元）与 QR（Householder）
function prod3(X, Y) {
  return X.map(function (row, i) {
    return row.map(function (_, j) { return X[i][0] * Y[0][j] + X[i][1] * Y[1][j] + X[i][2] * Y[2][j]; });
  });
}
function fro(A) {
  return Math.sqrt(A.reduce(function (s, r) { return s + r.reduce(function (t, x) { return t + x * x; }, 0); }, 0));
}
function lu3(A) {
  var n = 3, U = A.map(function (r) { return r.slice(); }), L = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], P = [0, 1, 2], i, j, k, piv, tmp;
  for (k = 0; k < n; k++) {
    piv = k;
    for (i = k + 1; i < n; i++) if (Math.abs(U[i][k]) > Math.abs(U[piv][k])) piv = i;
    if (piv !== k) {
      tmp = U[k]; U[k] = U[piv]; U[piv] = tmp;
      tmp = P[k]; P[k] = P[piv]; P[piv] = tmp;
      for (j = 0; j < k; j++) { tmp = L[k][j]; L[k][j] = L[piv][j]; L[piv][j] = tmp; }
    }
    for (i = k + 1; i < n; i++) {
      L[i][k] = U[i][k] / U[k][k];
      for (j = k; j < n; j++) U[i][j] -= L[i][k] * U[k][j];
    }
  }
  for (i = 0; i < n; i++) L[i][i] = 1;
  return { P: P, L: L, U: U };
}
function qr3(A) {
  var n = 3, R = A.map(function (r) { return r.slice(); }), Q = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], k, i, j, s, nx, v, vtv;
  for (k = 0; k < n - 1; k++) {
    nx = 0;
    for (i = k; i < n; i++) nx += R[i][k] * R[i][k];
    nx = Math.sqrt(nx);
    if (nx < 1e-300) continue;
    v = [0, 0, 0];
    for (i = k; i < n; i++) v[i] = R[i][k];
    v[k] += R[k][k] >= 0 ? nx : -nx;
    vtv = 0;
    for (i = 0; i < n; i++) vtv += v[i] * v[i];
    for (j = 0; j < n; j++) {                       // R ← H R，H = I − 2vvᵀ/(vᵀv)
      s = 0;
      for (i = 0; i < n; i++) s += v[i] * R[i][j];
      s = 2 * s / vtv;
      for (i = 0; i < n; i++) R[i][j] -= s * v[i];
    }
    for (i = 0; i < n; i++) {                       // Q ← Q H
      s = 0;
      for (j = 0; j < n; j++) s += Q[i][j] * v[j];
      s = 2 * s / vtv;
      for (j = 0; j < n; j++) Q[i][j] -= s * v[j];
    }
    for (i = k + 1; i < n; i++) R[i][k] = 0;
  }
  for (k = 0; k < n; k++) if (R[k][k] < 0) {        // 让 R 的对角元非负
    for (j = 0; j < n; j++) { R[k][j] = -R[k][j]; Q[j][k] = -Q[j][k]; }
  }
  return { Q: Q, R: R };
}
function matTxt(M) {
  return M.map(function (r) {
    return r.map(function (x) {
      x = Math.abs(x) < 5e-5 ? 0 : x;
      return (Math.abs(x) >= 1e5 || (Math.abs(x) < 1e-3 && x !== 0)) ? x.toExponential(1) : x.toFixed(4);
    }).join('   ');
  }).join('\n');
}

defs['lu-qr'] = function (ui) {
  var mats = {
    p1: { name: '常规矩阵', A: [[1, 2, 3], [4, 5, 6], [7, 8, 10]] },
    p2: { name: '零主元（必须换行）', A: [[0, 1, 1], [1, 0, 1], [1, 1, 0]] },
    p3: { name: '接近奇异', A: [[1, 1, 1], [1, 1.001, 1.001], [1, 1.001, 1.002]] },
    p4: { name: '对称三对角', A: [[2, -1, 0], [-1, 2, -1], [0, -1, 2]] }
  };
  var mk = select(ui, '矩阵', [['p1', '常规矩阵'], ['p2', '零主元（必须换行）'], ['p3', '接近奇异'], ['p4', '对称三对角']], 'p1');
  var eps = slider(ui, '给 a₁₁ 加上', -1, 1, 0.1, 0, function (v) { return (+v).toFixed(1); });
  ui.canvas.style.display = 'none';
  var box = el('div', 'demo-matrix', ui.mountEl);
  ui.mountEl.insertBefore(box, ui.note);
  function diff(X, Y) { return X.map(function (r, i) { return r.map(function (x, j) { return x - Y[i][j]; }); }); }
  ui.draw = function () {
    var A = mats[mk.value].A.map(function (r) { return r.slice(); });
    A[0][0] += eps.value;
    var r = lu3(A), q = qr3(A), PA = r.P.map(function (p) { return A[p]; });
    var rl = fro(diff(PA, prod3(r.L, r.U))), rq = fro(diff(A, prod3(q.Q, q.R)));
    box.textContent = [
      'A =', matTxt(A), '',
      'LU（列主元）：PA = LU，P 把 A 的行重排为第 ' + r.P.map(function (x) { return x + 1; }).join('、') + ' 行的顺序',
      'L =', matTxt(r.L), 'U =', matTxt(r.U), '',
      'QR（Householder）：A = QR', 'Q =', matTxt(q.Q), 'R =', matTxt(q.R), '',
      '残差：‖PA − LU‖F = ' + sci(rl) + '，‖A − QR‖F = ' + sci(rq)
    ].join('\n');
    ui.note.textContent = 'U 的对角元就是各步选出的主元：' + r.U[0][0].toFixed(4) + '、' + r.U[1][1].toFixed(4) + '、' + r.U[2][2].toFixed(4)
      + '。拖动滑块改变 a₁₁，看行排列 P 怎样跟着变；Q 的三列是单位正交向量，R 是上三角。';
  };
};

// ODE 数值解与步长
defs['ode-step'] = function (ui) {
  var T = 3;
  var eqs = {
    exp: { name: "y' = y", f: function (t, y) { return y; }, y0: 1, exact: function (t) { return Math.exp(t); } },
    lin: { name: "y' = −y + t", f: function (t, y) { return -y + t; }, y0: 0, exact: function (t) { return t - 1 + Math.exp(-t); } },
    inv: { name: "y' = −y²", f: function (t, y) { return -y * y; }, y0: 1, exact: function (t) { return 1 / (1 + t); } },
    log: { name: "y' = y(1 − y)", f: function (t, y) { return y * (1 - y); }, y0: 0.5, exact: function (t) { return 1 / (1 + Math.exp(-t)); } }
  };
  var methods = {
    euler: { name: '欧拉法', order: 1, step: function (f, t, y, hh) { return y + hh * f(t, y); } },
    heun: { name: '改进欧拉', order: 2, step: function (f, t, y, hh) { var k1 = f(t, y), k2 = f(t + hh, y + hh * k1); return y + hh / 2 * (k1 + k2); } },
    rk4: { name: 'RK4', order: 4, step: function (f, t, y, hh) {
      var k1 = f(t, y), k2 = f(t + hh / 2, y + hh / 2 * k1), k3 = f(t + hh / 2, y + hh / 2 * k2), k4 = f(t + hh, y + hh * k3);
      return y + hh / 6 * (k1 + 2 * k2 + 2 * k3 + k4);
    } }
  };
  var ek = [['exp', "y' = y"], ['lin', "y' = −y + t"], ['inv', "y' = −y²"], ['log', "y' = y(1 − y)"]];
  var eq = select(ui, '方程（初值 y(0) 已知，有精确解）', ek, 'exp');
  var me = select(ui, '数值方法', [['euler', '欧拉法'], ['heun', '改进欧拉'], ['rk4', 'RK4']], 'euler');
  var hi = slider(ui, '步长 h', 0, 7, 1, 2, function (v) { return '1/' + Math.pow(2, +v); });
  function solve(E, M, h) {
    var t = 0, y = E.y0, pts = [[0, y]], hh;
    while (t < T - 1e-12) {
      hh = Math.min(h, T - t);
      y = M.step(E.f, t, y, hh);
      t += hh;
      pts.push([Math.min(t, T), y]);
    }
    return { pts: pts, err: Math.abs(y - E.exact(T)) };
  }
  ui.ratio = 1.9;
  ui.draw = function (ctx, w, h) {
    var E = eqs[eq.value], M = methods[me.value], h = 1 / Math.pow(2, hi.value);
    var r = solve(E, M, h), r2 = solve(E, M, h / 2), i, ymin = 0, ymax = 0;
    for (i = 0; i <= 60; i++) { ymin = Math.min(ymin, E.exact(T * i / 60)); ymax = Math.max(ymax, E.exact(T * i / 60)); }
    for (i = 0; i < r.pts.length; i++) { ymin = Math.min(ymin, Math.min(r.pts[i][1], 1e6)); ymax = Math.max(ymax, Math.min(r.pts[i][1], 1e6)); }
    var v = view(w, h, 0, T, ymin - (ymax - ymin) * 0.08, ymax * 1.1 + (ymax - ymin) * 0.1);
    axes(ctx, v, { zero: true });
    curve(ctx, v, E.exact, 200, C['text-2'], 2.2);
    poly(ctx, v, r.pts.map(function (p) { return [p[0], Math.abs(p[1]) < 1e6 ? p[1] : NaN]; }), C.accent, 1.8);
    for (i = 0; i < r.pts.length && i <= 200; i++) if (Math.abs(r.pts[i][1]) < 1e6) dot(ctx, v.X(r.pts[i][0]), v.Y(r.pts[i][1]), 3.5, C.accent);
    legend(ctx, v.pad.l + v.pw - 4, v.pad.t + 14, [[C['text-2'], '精确解'], [C.accent, M.name]]);
    var extra = '';
    if (r.err > 1e-13 && r2.err > 0) extra = '；步长减半后误差缩小为原来的 1/' + fmt(r.err / r2.err, 2) + '（' + M.name + '的理论阶是 ' + M.order + '）';
    ui.note.textContent = 'h = 1/' + Math.pow(2, hi.value) + '，共 ' + (r.pts.length - 1) + ' 步；终点误差 |yₙ − y(' + T + ')| = ' + sci(r.err) + extra + '。';
  };
};

// 卷积与循环卷积
defs['convolution'] = function (ui) {
  var N = 12, i, n;
  var sig = {
    rect: { name: '矩形', v: [] }, tri: { name: '三角', v: [] }, exp: { name: '指数', v: [] }
  };
  for (n = 0; n < N; n++) {
    sig.rect.v.push(n < 4 ? 1 : 0);
    sig.tri.v.push(Math.max(0, 1 - Math.abs(n - 5) / 5));
    sig.exp.v.push(Math.pow(0.75, n));
  }
  var opts = [['rect', '矩形'], ['tri', '三角'], ['exp', '指数']];
  var fs = select(ui, 'f', opts, 'rect'), gs = select(ui, 'g', opts, 'exp');
  var mode = select(ui, '卷积类型', [['lin', '线性卷积'], ['cir', '循环卷积（N = 12 点）']], 'lin');
  var idx = slider(ui, '下标 n', 0, 2 * N - 2, 1, 5, function (v) { return v; });
  ui.ratio = 1.25;
  function stems(ctx, v, vals, color, hl, hlColor) {
    for (var k = 0; k < vals.length; k++) {
      line(ctx, v.X(k), v.Y(0), v.X(k), v.Y(vals[k]), k === hl ? hlColor : color, k === hl ? 3 : 1.6);
      dot(ctx, v.X(k), v.Y(vals[k]), k === hl ? 6 : 4, k === hl ? hlColor : color);
    }
  }
  ui.draw = function (ctx, w, h) {
    var f = sig[fs.value].v, g = sig[gs.value].v, circ = mode.value === 'cir', L = circ ? N : 2 * N - 1;
    var n = Math.min(idx.value, L - 1), res = [], terms = [], s, k;
    for (k = 0; k < L; k++) {
      s = 0;
      for (i = 0; i < N; i++) {
        var j = circ ? ((k - i) % N + N) % N : k - i;
        if (j >= 0 && j < N) s += f[i] * g[j];
      }
      res.push(s);
    }
    for (i = 0; i < N; i++) {
      var jj = circ ? ((idx.value - i) % N + N) % N : idx.value - i;
      if (idx.value < L && jj >= 0 && jj < N && f[i] * g[jj] !== 0) terms.push('f[' + i + ']·g[' + jj + '] = ' + fmt(f[i], 3) + '×' + fmt(g[jj], 3));
    }
    var s0 = strip(h, 3, 0), s1 = strip(h, 3, 1), s2 = strip(h, 3, 2), top = Math.max(1, Math.max.apply(null, res));
    var v01 = view(w, h, -0.6, N - 0.4, 0, top * 1.2, { l: 44, r: 14, t: s0.t, b: h - s0.b });
    var v1 = view(w, h, -0.6, N - 0.4, 0, top * 1.2, { l: 44, r: 14, t: s1.t, b: h - s1.b });
    var v2 = view(w, h, -0.6, L - 0.4, 0, top * 1.2, { l: 44, r: 14, t: s2.t, b: h - s2.b });
    axes(ctx, v01, { xfmt: function (t) { return String(Math.round(t)); } });
    axes(ctx, v1, { xl: false });
    axes(ctx, v2, { xfmt: function (t) { return String(Math.round(t)); } });
    text(ctx, 'f', v01.pad.l + 6, s0.t + 13, C.accent);
    text(ctx, 'g', v1.pad.l + 6, s1.t + 13, C.teal);
    text(ctx, circ ? '(f ∗ g)[n]，下标按 mod 12 循环' : '(f ∗ g)[n]，共 2N − 1 = 23 项', v2.pad.l + 6, s2.t + 13, C.violet);
    stems(ctx, v01, f, C.accent);
    for (i = 0; i < N; i++) {                           // 翻转平移后的 g[n − k]，对齐到 f[k] 的下方
      var jj2 = circ ? ((idx.value - i) % N + N) % N : idx.value - i;
      if (idx.value < L && jj2 >= 0 && jj2 < N) dot(ctx, v01.X(i), v01.Y(g[jj2]), 6, C.teal, true);
    }
    stems(ctx, v1, g, C.teal);
    stems(ctx, v2, res, C.violet, idx.value < L ? idx.value : -1, C.amber);
    ui.note.textContent = (idx.value >= L ? '循环卷积只有 N = 12 项，下标超出范围。' : '(' + (circ ? '循环' : '线性') + '卷积)[' + idx.value + '] = '
      + (terms.length ? terms.join('  +  ') + '  =  ' : '0  =  ') + fmt(res[Math.min(idx.value, L - 1)], 4)
      + '。第一行里的空心圆是翻转平移后的 g[n − k]，它与 f[k] 上下对齐，逐项相乘再相加。');
  };
};


/* ==========================================================================
   册 30 数据结构：bfs-dfs · sorting-race · binary-search
   ========================================================================== */
// 图的 BFS / DFS：先算出整段遍历过程，再逐步回放
defs['bfs-dfs'] = function (ui) {
  var NV = 11, NAME = 'ABCDEFGHIJK';
  var POS = [[0.5, 0.9], [0.2, 0.72], [0.8, 0.72], [0.4, 0.54], [0.66, 0.48], [0.16, 0.36], [0.88, 0.3], [0.5, 0.24], [0.7, 0.1], [0.28, 0.1], [0.06, 0.56]];
  var EDGES = [[0, 1], [0, 2], [1, 3], [2, 4], [3, 4], [3, 5], [4, 6], [5, 7], [6, 7], [6, 8], [7, 8], [8, 9], [9, 10], [1, 10]];
  var adj = [], i, k;
  for (i = 0; i < NV; i++) adj.push([]);
  for (k = 0; k < EDGES.length; k++) { adj[EDGES[k][0]].push(EDGES[k][1]); adj[EDGES[k][1]].push(EDGES[k][0]); }
  for (i = 0; i < NV; i++) adj[i].sort(function (x, y) { return x - y; });
  var st = { frames: [], pos: 0 };
  function compute() {
    var s = +start.value, algo = alg.value, frontier = [s], disc = [], seen = [], order = [], parent = [], u, v, j;
    disc[s] = true;
    st.frames = [{ cur: -1, frontier: frontier.slice(), seen: seen.slice(), order: order.slice(), parent: parent.slice() }];
    while (frontier.length) {
      u = algo === 'bfs' ? frontier.shift() : frontier.pop();
      seen[u] = true;
      order.push(u);
      st.frames.push({ cur: u, frontier: frontier.slice(), seen: seen.slice(), order: order.slice(), parent: parent.slice() });
      if (algo === 'bfs') {
        for (j = 0; j < adj[u].length; j++) {
          v = adj[u][j];
          if (!disc[v]) { disc[v] = true; parent[v] = u; frontier.push(v); }
        }
      } else {
        for (j = adj[u].length - 1; j >= 0; j--) {          // 倒序入栈，出栈时编号小的先出
          v = adj[u][j];
          if (!disc[v]) { disc[v] = true; parent[v] = u; frontier.push(v); }
        }
      }
      st.frames.push({ cur: u, frontier: frontier.slice(), seen: seen.slice(), order: order.slice(), parent: parent.slice() });
    }
    st.pos = 0;
  }
  var start = select(ui, '起点', NAME.split('').map(function (c, i) { return [String(i), c]; }), '0');
  var alg = select(ui, '算法', [['bfs', '广度优先（队列）'], ['dfs', '深度优先（栈）']], 'bfs');
  button(ui, '单步', function () { if (st.pos < st.frames.length - 1) { st.pos++; ui.redraw(); } });
  start.on(compute); alg.on(compute);
  ui.resetAll.push(compute);
  compute();
  ui.ratio = 1.55;
  ui.draw = function (ctx, w, h) {
    var f = st.frames[st.pos], e, j;
    function P(v) { return [w * 0.06 + POS[v][0] * w * 0.88, h * 0.04 + (1 - POS[v][1]) * h * 0.92]; }
    for (k = 0; k < EDGES.length; k++) {
      e = EDGES[k];
      var tree = f.parent[e[0]] === e[1] || f.parent[e[1]] === e[0];
      var known = (f.seen[e[0]] || f.frontier.indexOf(e[0]) >= 0) && (f.seen[e[1]] || f.frontier.indexOf(e[1]) >= 0);
      line(ctx, P(e[0])[0], P(e[0])[1], P(e[1])[0], P(e[1])[1], tree ? C.teal : known ? C['border-strong'] : C.border, tree ? 3 : 1.6);
    }
    for (i = 0; i < NV; i++) {
      var p = P(i), inFrontier = f.frontier.indexOf(i) >= 0, wasSeen = !!f.seen[i];
      dot(ctx, p[0], p[1], 15, f.cur === i ? C.accent : wasSeen ? C.teal : inFrontier ? C.amber : C['surface-2']);
      if (!(f.cur === i || wasSeen || inFrontier)) dot(ctx, p[0], p[1], 15, C['border-strong'], true);
      text(ctx, NAME[i], p[0], p[1], C.text, 'center', 'middle', 'bold 13px ' + SANS);
    }
    text(ctx, '已访问：' + f.order.map(function (v) { return NAME[v]; }).join(' → '), w * 0.06, h - 6, C.teal);
    var fr = f.frontier.map(function (v) { return NAME[v]; });
    text(ctx, (alg.value === 'bfs' ? '队列（左端先出）：' : '栈（右端先出）：') + (fr.length ? fr.join('  ') : '空'), w * 0.94, h - 6, C.amber, 'right');
    ui.note.textContent = '第 ' + st.pos + ' / ' + (st.frames.length - 1) + ' 步：' + (f.cur < 0 ? '起点 ' + NAME[+start.value] + ' 已发现，等待访问。'
      : '访问 ' + NAME[f.cur] + '，并把它尚未发现的邻居依次' + (alg.value === 'bfs' ? '入队。' : '入栈。'))
      + '绿色 = 已访问，黄色 = 已发现待访问，粗青色边 = 遍历树。';
  };
};

// 排序算法比较：先把算法跑一遍录下每一帧，再单步 / 播放
function sortFrames(algo, seed) {
  var n = 24, a = [], r = prng(seed), i, j, frames = [], cmp = 0, writes = 0, t;
  for (i = 1; i <= n; i++) a.push(i);
  for (i = n - 1; i > 0; i--) { j = Math.floor(r() * (i + 1)); t = a[i]; a[i] = a[j]; a[j] = t; }
  function snap(hi, kind) { frames.push({ a: a.slice(), hi: hi, kind: kind, cmp: cmp, writes: writes }); }
  function less(i1, i2) { cmp++; snap([i1, i2], 'cmp'); return a[i1] < a[i2]; }
  function lessV(v, i2) { cmp++; snap([i2], 'cmp'); return v < a[i2]; }
  function put(i1, v) { writes++; a[i1] = v; snap([i1], 'set'); }
  function sw(i1, i2) { if (i1 === i2) return; writes += 2; t = a[i1]; a[i1] = a[i2]; a[i2] = t; snap([i1, i2], 'swap'); }
  if (algo === 'bubble') {
    for (i = 0; i < n; i++) for (j = 0; j < n - 1 - i; j++) if (less(j + 1, j)) sw(j, j + 1);
  } else if (algo === 'select') {
    for (i = 0; i < n; i++) { var m = i; for (j = i + 1; j < n; j++) if (less(j, m)) m = j; sw(i, m); }
  } else if (algo === 'insert') {
    for (i = 1; i < n; i++) for (j = i; j > 0 && less(j, j - 1); j--) sw(j, j - 1);
  } else if (algo === 'quick') {
    (function qs(lo, hi) {
      if (lo >= hi) return;
      var p = a[hi], i2 = lo;
      for (j = lo; j < hi; j++) if (lessV(a[j], hi)) { sw(i2, j); i2++; }     // 以 a[hi] 为枢轴（Lomuto 划分）
      sw(i2, hi);
      qs(lo, i2 - 1);
      qs(i2 + 1, hi);
    })(0, n - 1);
  } else {                                                 // 归并（自底向上）
    var aux = a.slice(), width, lo, mid, hi2, k, x, y, takeLeft;
    for (width = 1; width < n; width *= 2) {
      for (lo = 0; lo < n; lo += 2 * width) {
        mid = Math.min(lo + width, n); hi2 = Math.min(lo + 2 * width, n);
        x = lo; y = mid;
        for (k = lo; k < hi2; k++) {
          if (x >= mid) takeLeft = false;
          else if (y >= hi2) takeLeft = true;
          else takeLeft = !lessV(a[y], x);
          aux[k] = takeLeft ? a[x++] : a[y++];
        }
        for (k = lo; k < hi2; k++) put(k, aux[k]);
      }
    }
  }
  frames.push({ a: a.slice(), hi: [], kind: 'done', cmp: cmp, writes: writes });
  return frames;
}
defs['sorting-race'] = function (ui) {
  var alg = select(ui, '算法', [['bubble', '冒泡'], ['select', '选择'], ['insert', '插入'], ['quick', '快速'], ['merge', '归并']], 'bubble');
  var st = { frames: [], pos: 0, seed: 7, timer: null };
  function load() {
    if (st.timer) { clearInterval(st.timer); st.timer = null; play.textContent = '播放'; }
    st.frames = sortFrames(alg.value, st.seed);
    st.pos = 0;
  }
  function tick(many) {
    var last = st.pos;
    st.pos = Math.min(st.frames.length - 1, st.pos + many);
    if (st.pos !== last) ui.redraw();
    if (st.pos >= st.frames.length - 1 && st.timer) { clearInterval(st.timer); st.timer = null; play.textContent = '播放'; }
  }
  button(ui, '重新生成', function () { st.seed = (st.seed * 7919 + 13) % 100003; load(); ui.redraw(); });
  button(ui, '单步', function () { tick(1); });
  var play = button(ui, '播放', function () {
    if (st.timer) { clearInterval(st.timer); st.timer = null; play.textContent = '播放'; return; }
    if (st.pos >= st.frames.length - 1) st.pos = 0;
    play.textContent = '暂停';
    st.timer = setInterval(function () { tick(6); }, 60);
  });
  alg.on(load);
  ui.resetAll.push(function () { st.seed = 7; load(); play.textContent = '播放'; });
  load();
  ui.ratio = 1.9;
  ui.draw = function (ctx, w, h) {
    var f = st.frames[st.pos], n = f.a.length, i, bw = (w - 28) / n, x, y, hh;
    for (i = 0; i < n; i++) {
      x = 14 + i * bw; hh = (h - 44) * f.a[i] / n; y = h - 24 - hh;
      ctx.fillStyle = f.kind === 'done' ? C.teal : f.hi.indexOf(i) >= 0 ? (f.kind === 'cmp' ? C.amber : C.rose) : C.accent;
      ctx.fillRect(x + 1, y, Math.max(1, bw - 2), hh);
      text(ctx, f.a[i], x + bw / 2, y - 4, C.muted, 'center');
    }
    ui.note.textContent = '第 ' + st.pos + ' / ' + (st.frames.length - 1) + ' 帧的比较次数 ' + f.cmp + '，写入次数 ' + f.writes
      + (f.kind === 'done' ? ' —— 排序完成。' : '。黄色 = 正在比较，红色 = 正在交换或写入。');
  };
};

// 二分查找
defs['binary-search'] = function (ui) {
  var A = [], i;
  for (i = 0; i < 31; i++) A.push(3 * i + 1);
  var target = slider(ui, '目标值', 0, 94, 1, 52, function (v) { return v; });
  var st = { lo: 0, hi: 30, mid: -1, count: 0, done: false, found: false };
  function reset() { st.lo = 0; st.hi = 30; st.mid = -1; st.count = 0; st.done = false; st.found = false; }
  button(ui, '单步', function () {
    if (st.done) return;
    st.mid = (st.lo + st.hi) >> 1;
    st.count++;
    if (A[st.mid] === target.value) { st.done = true; st.found = true; }
    else if (A[st.mid] < target.value) st.lo = st.mid + 1;
    else st.hi = st.mid - 1;
    if (st.lo > st.hi) st.done = true;
    ui.redraw();
  });
  target.on(reset);
  ui.resetAll.push(reset);
  ui.ratio = 3.2;
  ui.draw = function (ctx, w, h) {
    var n = A.length, cw = (w - 28) / n, x, y, active, i;
    for (i = 0; i < n; i++) {
      x = 14 + i * cw;
      active = st.done ? (st.found && i === st.mid) : i >= st.lo && i <= st.hi;
      if (st.found && i === st.mid) ctx.fillStyle = C.green;
      else if (!active) ctx.fillStyle = C['border-strong'];
      else if (i === st.mid) ctx.fillStyle = C.amber;
      else ctx.fillStyle = C.accent;
      ctx.fillRect(x + 1, h - 52, Math.max(1, cw - 2), 22);
      if (cw >= 20) text(ctx, A[i], x + cw / 2, h - 24, active ? C['text-2'] : C.muted, 'center');
    }
    ui.note.textContent = st.mid < 0 ? '在 31 个元素里找 ' + target.value + '：点击「单步」。'
      : '第 ' + st.count + ' 次比较：lo = ' + st.lo + '，hi = ' + st.hi + '，mid = ' + st.mid + '，a[mid] = ' + A[st.mid]
        + (st.found ? ' —— 找到了。' : st.done ? ' —— lo > hi，区间为空：' + target.value + ' 不在数组里。' : '；' + (A[st.mid] < target.value ? 'a[mid] < 目标，丢掉左半。' : 'a[mid] > 目标，丢掉右半。'))
        + ' 31 个元素最多比较 ⌊log₂ 31⌋ + 1 = 5 次。';
  };
};


})();
