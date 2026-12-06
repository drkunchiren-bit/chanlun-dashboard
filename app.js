
/* 四级别缠论交易系统 · 前端 */
var DATA = null;
var FILTER = 'all';
var WL = null;

/* ------------------------------------------------------------ 部署配置 */
var CFG = window.APP_CONFIG || {};
var API_BASE = (CFG.apiBase || '').replace(/\/+$/, '');

// 支持首访问用 ?t=<密钥> 自动登录（随后从地址栏抹掉，改存本机）
(function captureToken(){
  var m = (location.search || '').match(/[?&]t=([^&]+)/);
  if (!m) return;
  localStorage.setItem('chanlun_token', decodeURIComponent(m[1]));
  history.replaceState(null, '', location.pathname + location.hash);
})();

var TOKEN = CFG.token || localStorage.getItem('chanlun_token') || '';

/* 每次启动都现查后端地址：backend.txt 带时间戳请求，绕开浏览器/CDN 缓存。
   quick tunnel 换地址后，页面不会因为 config.js 被缓存而指向死地址。 */
function discoverBackend(){
  return new Promise(function(resolve){
    var done = false;
    var fin = function(){ if (!done) { done = true; resolve(); } };
    setTimeout(fin, 3000);
    fetch('backend.txt?_=' + Date.now(), { cache: 'no-store' })
      .then(function(r){ return r.ok ? r.text() : ''; })
      .then(function(t){
        t = String(t || '').trim().split('\n')[0];
        if (/^https?:\/\//.test(t)) API_BASE = t.replace(/\/+$/, '');
        fin();
      })
      .catch(fin);
  });
}

function apiUrl(path){
  var u = API_BASE + path;
  if (TOKEN) u += (u.indexOf('?') >= 0 ? '&' : '?') + 't=' + encodeURIComponent(TOKEN);
  return u;
}
function apiFetch(path, opts){
  opts = opts || {};
  var h = opts.headers || {};
  if (TOKEN) h['X-API-Token'] = TOKEN;
  opts.headers = h;
  return fetch(apiUrl(path), opts).then(function(r){
    if (r.status === 401) { showUnlock(); throw new Error('需要访问密钥'); }
    return r;
  });
}
function showUnlock(){
  if (!$('umodal').classList.contains('hidden')) return;
  $('uToken').value = '';
  $('umodal').classList.remove('hidden');
  setTimeout(function(){ $('uToken').focus(); }, 50);
}
function submitUnlock(){
  var v = ($('uToken').value || '').trim();
  if (!v) return;
  localStorage.setItem('chanlun_token', v);
  TOKEN = v;
  $('umodal').classList.add('hidden');
  loadWatchlist();
  load({ force: true });
}

function $(id){ return document.getElementById(id); }

function esc(s){
  return String(s == null ? '' : s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;');
}
function pct(x, d){
  if (x == null) return '—';
  var v = Number(x) * 100;
  if (v === 0) return '0.0%';
  return v.toFixed(d == null ? 1 : d) + '%';
}
function stateCls(s){ return s === 'OK' ? 'ok' : (s === 'HALF' ? 'half' : 'no'); }
function stateCn(s){ return s === 'OK' ? '通过' : (s === 'HALF' ? '半过' : '否决'); }

function wTag(w){
  var map = { 'W-A':'a', 'W-B':'b', 'W-C':'c', 'W-D':'d' };
  var lab = { 'W-A':'W-A 涨', 'W-B':'W-B 盘', 'W-C':'W-C 跌', 'W-D':'W-D 转' };
  return '<span class="wtag ' + (map[w] || 'b') + '">' + esc(lab[w] || w) + '</span>';
}
function actionShort(s){
  if (!s) return '—';
  if (s.indexOf('可下单') === 0) return '可下单';
  if (s.indexOf('挂单等') === 0) return '挂单等';
  if (s.indexOf('不下单') === 0) return '不下单';
  return s;
}
function actionCls(s){
  if (!s) return 'plain';
  if (s.indexOf('可下单') === 0) return 'ok';
  if (s.indexOf('挂单等') === 0) return 'half';
  return 'plain';
}

/* ------------------------------------------------------------ 反馈 */
function toast(msg, kind){
  var box = $('toasts');
  var el = document.createElement('div');
  el.className = 'toast ' + (kind || '');
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(function(){
    el.style.transition = 'opacity .3s';
    el.style.opacity = '0';
    setTimeout(function(){ if (el.parentNode) el.parentNode.removeChild(el); }, 320);
  }, kind === 'bad' ? 6000 : 3800);
}
function setStatus(txt, busy){
  var s = $('status');
  if (!txt) { s.innerHTML = ''; return; }
  s.innerHTML = (busy ? '<span class="dot"></span>' : '') + esc(txt);
}
function setBusy(b){
  $('btnUpdate').disabled = b;
  $('btnNet').disabled = b;
  $('btnUpdate').classList[b ? 'add' : 'remove']('busy');
}
function showLoading(text){
  $('loadingText').textContent = text;
  $('loading').classList.remove('hidden');
}
function hideLoading(){ $('loading').classList.add('hidden'); }
function showError(msg){
  var e = $('error'); e.textContent = msg; e.classList.remove('hidden');
}
function clearError(){ $('error').classList.add('hidden'); }

/* ------------------------------------------------------------ 扫描 */
function load(opts){
  opts = opts || {};
  var silent = !!opts.silent;
  var url = '/api/scan';
  var q = [];
  if (opts.force) q.push('force=1');
  if (opts.net) q.push('net=1');
  if (q.length) url += '?' + q.join('&');

  if (silent) {
    setStatus('数据更新中…', true);
    setBusy(true);
  } else {
    showLoading(opts.net ? '正在联网抓取最新行情…（1~3 分钟）'
               : (opts.force ? '正在重新计算结构…（约 20 秒）' : '正在扫描自选股…'));
    setBusy(true);
  }
  clearError();

  return apiFetch(url, { cache: 'no-store' })
    .then(function(r){
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function(d){
      if (!d.ok) throw new Error(d.error || '扫描失败');
      DATA = d;
      render(d);
      hideLoading();
      setBusy(false);
      setStatus('');
      if (silent) {
        toast('数据已更新：共 ' + d.summary.total + ' 只', 'ok');
      }
      return d;
    })
    .catch(function(e){
      hideLoading();
      setBusy(false);
      setStatus('');
      showError('加载失败：' + String(e.message).split('\n')[0] +
        '　后端地址：' + (API_BASE || '同源') +
        '　—　可先强制刷新（Cmd+Shift+R），或在终端跑 bash web/online.sh 重开隧道。');
      if (silent) toast('更新失败：' + e.message, 'bad');
    });
}

/* ------------------------------------------------------------ 渲染 */
function render(d){
  $('genTime').textContent = '生成于 ' + (d.generated_at || '—').replace('T', ' ') +
    '　·　耗时 ' + (d.elapsed != null ? d.elapsed : '—') + 's' +
    (d.cached ? '（缓存）' : '');
  $('footMeta').textContent = '共 ' + d.summary.total + ' 只 · 级别 ' + (d.levels || []).join(' / ');
  renderFails(d);
  renderMarket(d.market);
  renderKpis(d);
  renderPool(d);
  renderFilters();
  renderTable();
  openFromHash();
}

function renderFails(d){
  var el = $('fails');
  var f = d.fails || [];
  if (!f.length) { el.classList.add('hidden'); el.textContent = ''; return; }
  el.classList.remove('hidden');
  el.textContent = '有 ' + f.length + ' 只标的取数失败，未进入统计：' +
    f.map(function(x){ return (x.name || '') + '(' + x.code + ') ' + x.error; }).join('；');
}

function renderMarket(m){
  $('g0Pill').innerHTML = '<span class="pill ' + stateCls(m.state) + '">' + esc(m.label) + '</span>' +
    (m.factor !== 1 ? '<span class="pill plain" style="margin-left:6px">仓位系数 ×' +
      Number(m.factor).toFixed(2) + '</span>' : '');
  $('g0Note').textContent = m.note || '';
  var rows = (m.rows || []).map(function(r){
    return '<div class="g0-row">' + esc(r.trim()) + '</div>';
  }).join('');
  $('g0Rows').innerHTML = rows || '<div class="muted">无市场基准数据</div>';
}

function renderKpis(d){
  var s = d.summary;
  var items = [
    { n: s.can_trade, l: '可下单', c: 'g' },
    { n: s.waiting,   l: '挂单等', c: 'a' },
    { n: s.no_trade,  l: '不下单', c: 'r' },
    { n: s.w_a, l: '周线 W-A 上涨', c: 'g' },
    { n: s.w_b, l: '周线 W-B 盘整', c: '' },
    { n: s.w_c, l: '周线 W-C 下跌', c: 'r' }
  ];
  $('kpis').innerHTML = items.map(function(it){
    return '<div class="kpi ' + it.c + '"><div class="num">' + it.n +
           '</div><div class="lab">' + it.l + '</div></div>';
  }).join('');
}

function renderPool(d){
  var pool = d.stocks.filter(function(s){ return s.recovery > 0; })
    .sort(function(a, b){ return b.recovery - a.recovery; })
    .slice(0, 8);

  if (!pool.length) {
    $('pool').innerHTML = '<div class="empty">没有可跟踪的标的（所有票都被某道闸门否决）</div>';
    return;
  }
  $('pool').innerHTML = pool.map(function(s, i){
    var w = Math.max(2, Math.min(100, s.recovery / 0.2 * 100));
    var stop = s.stop && s.stop.price
      ? '止损 ' + s.stop.price.toFixed(2) + '（-' + Number(s.stop.pct).toFixed(1) + '%）'
      : '无有效止损位';
    return '<div class="pcard" data-code="' + esc(s.code) + '">' +
      '<div class="rank">#' + (i + 1) + '</div>' +
      '<div class="nm">' + esc(s.name) + '</div>' +
      '<div class="cd">' + esc(s.code) + '</div>' +
      '<div class="px">' + s.price.toFixed(2) + '</div>' +
      '<div class="bar"><i style="width:' + w + '%"></i></div>' +
      '<div class="row"><span>G0 转好后额度</span><b class="mono">' + pct(s.recovery) + '</b></div>' +
      '<div class="row"><span>60分 ' + Number(s.g3.score) + '/8</span><span>' + esc(stop) + '</span></div>' +
      '<div class="row"><span>15分</span><span class="pill ' + stateCls(s.g4.state) + '">' +
        esc(s.g4.state === 'OK' ? (s.g4.kinds.join('/') || '买点') :
            (s.g4.state === 'HALF' ? '等确认' : '无点')) + '</span></div>' +
      '</div>';
  }).join('');
  bindAll($('pool').querySelectorAll('.pcard'), function(el){
    el.addEventListener('click', function(){ openDetail(el.getAttribute('data-code')); });
  });
}

function renderFilters(){
  var defs = [
    { k:'all', t:'全部' }, { k:'ok', t:'可下单' }, { k:'half', t:'挂单等' }, { k:'no', t:'不下单' }
  ];
  $('filters').innerHTML = defs.map(function(f){
    return '<button class="fbtn ' + (FILTER === f.k ? 'on' : '') + '" data-f="' + f.k + '">' +
      f.t + '</button>';
  }).join('');
  bindAll($('filters').querySelectorAll('.fbtn'), function(el){
    el.addEventListener('click', function(){
      FILTER = el.getAttribute('data-f');
      renderFilters();
      renderTable();
    });
  });
}

function renderTable(){
  if (!DATA) return;
  var rows = DATA.stocks.filter(function(s){
    return FILTER === 'all' || s.g4.state === FILTER.toUpperCase();
  });
  $('tblHint').textContent = '显示 ' + rows.length + ' / ' + DATA.stocks.length + ' 只';

  if (!rows.length) {
    $('tbody').innerHTML = '<tr><td colspan="10"><div class="empty">该分类下没有标的</div></td></tr>';
    return;
  }

  $('tbody').innerHTML = rows.map(function(s){
    var qw = Math.max(0, Math.min(100, s.quota / 0.2 * 100));
    var rw = Math.max(0, Math.min(100, s.recovery / 0.2 * 100));
    var g4t = s.g4.state === 'OK' ? (s.g4.kinds.join('/') || '买点')
            : (s.g4.state === 'HALF' ? '等确认' : '无点');
    return '<tr data-code="' + esc(s.code) + '">' +
      '<td><div class="name">' + esc(s.name) + '</div><div class="code">' + esc(s.code) + '</div></td>' +
      '<td class="num">' + s.price.toFixed(2) + '</td>' +
      '<td>' + wTag(s.g1.w) + ' <span class="muted">' + esc(s.g1.pos) + '</span></td>' +
      '<td><span class="muted">' + esc(s.g2.pos) + '</span> <span class="mono">' +
        Math.round(s.g2.cap * 100) + '%</span></td>' +
      '<td><span class="pill ' + stateCls(s.g3.state) + '">' + stateCn(s.g3.state) +
        ' ' + Number(s.g3.score) + '/8</span></td>' +
      '<td><span class="pill ' + stateCls(s.g4.state) + '">' + esc(g4t) + '</span></td>' +
      '<td class="num">' + (s.quota > 0
        ? '<span class="qbar"><i style="width:' + qw + '%"></i></span>' + pct(s.quota)
        : '<span class="muted">0.0%</span>') + '</td>' +
      '<td class="num">' + (s.recovery > 0
        ? '<span class="qbar"><i style="width:' + rw + '%"></i></span>' + pct(s.recovery)
        : '<span class="muted">—</span>') + '</td>' +
      '<td><span class="pill ' + actionCls(s.action) + '">' + esc(actionShort(s.action)) + '</span></td>' +
      '<td class="act"><button class="rowdel" title="从自选股删除">×</button></td>' +
      '</tr>';
  }).join('');

  bindAll($('tbody').querySelectorAll('tr[data-code]'), function(el){
    el.addEventListener('click', function(){ openDetail(el.getAttribute('data-code')); });
  });
  bindAll($('tbody').querySelectorAll('.rowdel'), function(btn){
    btn.addEventListener('click', function(e){
      e.stopPropagation();
      var tr = btn.closest('tr');
      delStock(tr.getAttribute('data-code'));
    });
  });
}

function bindAll(list, fn){
  Array.prototype.forEach.call(list, fn);
}

/* ------------------------------------------------------------ 详情 */
function findStock(code){
  if (!DATA) return null;
  for (var i = 0; i < DATA.stocks.length; i++) {
    if (DATA.stocks[i].code === code) return DATA.stocks[i];
  }
  return null;
}

function gateBlock(title, g, extra){
  var note = g.note ? '\n→ ' + g.note : '';
  return '<div class="gate">' +
    '<div class="gate-h"><b>' + title + '</b>' +
      '<span class="pill ' + stateCls(g.state) + '">' + stateCn(g.state) + '</span>' +
    '</div>' +
    '<pre>' + esc((g.rows || []).join('\n') + (extra ? '\n' + extra : '') + note) + '</pre></div>';
}

/* ------------------------------------------------------------ 四级别走势图 */
var CHART_LEVELS = [['wk', '周线', '定势'], ['d', '日线', '定舱'],
                    ['h60', '60分', '定启动'], ['m15', '15分', '开枪']];
var CUR_LEVEL = 'wk';
var CUR_CODE = null;

function renderChartTabs(){
  $('ctabs').innerHTML = CHART_LEVELS.map(function(l){
    return '<button class="ctab ' + (CUR_LEVEL === l[0] ? 'on' : '') + '" data-l="' + l[0] + '">' +
      l[1] + '<i>' + l[2] + '</i></button>';
  }).join('');
  bindAll($('ctabs').querySelectorAll('.ctab'), function(b){
    b.addEventListener('click', function(){ selectChart(b.getAttribute('data-l')); });
  });
}

function selectChart(level, refresh){
  CUR_LEVEL = level;
  renderChartTabs();
  var img = $('cimg');
  img.classList.remove('ready');
  $('cloadTxt').textContent = '正在生成图表…';
  $('cload').classList.remove('hidden');
  var v = (DATA && DATA.generated_at) || '';
  var qs = '.png?v=' + encodeURIComponent(v);
  if (refresh) qs += '&force=1&r=' + Date.now();
  img.src = apiUrl('/api/chart/' + encodeURIComponent(CUR_CODE) + '/' + level + qs);
}

function openDetail(code, keepView){
  var s = findStock(code);
  if (!s) return;
  CUR_CODE = code;
  $('mName').textContent = s.name;
  $('mSub').textContent = s.code + '　·　现价 ' + s.price.toFixed(2) +
    '　·　市场闸：' + DATA.market.label + '（G0）' +
    '　·　' + s.g1.wlabel + ' / 日线' + s.g2.pos +
    (s.updated_at ? '　·　本股更新 ' + s.updated_at : '');
  $('mAction').className = 'pill ' + actionCls(s.action);
  $('mAction').textContent = s.action;

  var stopTxt = s.stop && s.stop.price
    ? s.stop.price.toFixed(2) + '（-' + Number(s.stop.pct).toFixed(1) + '%）'
    : '无有效位';
  $('mQuota').innerHTML = [
    { k:'计划额度（占总资金）', v: pct(s.quota) },
    { k:'首笔试仓（1/3）', v: pct(s.tranche) },
    { k:'G0 转好后额度', v: pct(s.recovery) },
    { k:'止损参考', v: stopTxt }
  ].map(function(x){
    return '<div class="qitem"><div class="k">' + x.k + '</div><div class="v">' + x.v + '</div></div>';
  }).join('');

  var html = '';
  html += gateBlock('G1 周线闸 · 定势', s.g1,
    '类型 ' + s.g1.wlabel + '　周线系数 ×' + Number(s.g1.coef || 0).toFixed(2) +
    (s.g1.hard ? '　硬否决：' + s.g1.hard : ''));
  html += gateBlock('G2 日线闸 · 定舱', s.g2);
  html += gateBlock('G3 60分闸 · 定启动', s.g3);
  html += gateBlock('G4 15分闸 · 开枪', s.g4);
  if (s.reasons && s.reasons.length) {
    html += '<div class="gate"><div class="gate-h"><b>否决理由</b></div><pre>' +
      esc(s.reasons.join('；')) + '</pre></div>';
  }
  $('mGates').innerHTML = html;
  $('mRaw').textContent = s.card_text || '';
  document.querySelector('.raw').open = false;

  if (!keepView) CUR_LEVEL = 'wk';
  renderChartTabs();
  selectChart(CUR_LEVEL, !!keepView);

  $('modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  if (location.hash !== '#/stock/' + encodeURIComponent(code)) {
    history.replaceState(null, '', '#/stock/' + encodeURIComponent(code));
  }
}

function closeModal(){
  $('modal').classList.add('hidden');
  document.body.style.overflow = '';
  if (location.hash) history.replaceState(null, '', location.pathname);
}

function openFromHash(){
  var h = location.hash || '';
  if (h === '#/watchlist') { openWatchlist(); return; }
  var m = h.match(/^#\/stock\/(.+)$/);
  if (m) openDetail(decodeURIComponent(m[1]));
}

/* ------------------------------------------------------------ 自选股管理 */
function openWatchlist(){
  $('wmodal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  loadWatchlist();
  if (location.hash !== '#/watchlist') history.replaceState(null, '', '#/watchlist');
}
function closeWatchlist(){
  $('wmodal').classList.add('hidden');
  document.body.style.overflow = '';
  if (location.hash === '#/watchlist') history.replaceState(null, '', location.pathname);
}
function wmsg(text, bad){
  var el = $('wMsg');
  if (!text) { el.classList.add('hidden'); return; }
  el.className = 'wmsg ' + (bad ? 'bad' : 'ok');
  el.textContent = text;
  el.classList.remove('hidden');
}

function loadWatchlist(){
  return apiFetch('/api/watchlist', { cache: 'no-store' })
    .then(function(r){ return r.json(); })
    .then(function(d){
      WL = d.items || [];
      renderWatchlist();
    })
    .catch(function(e){ wmsg('读取自选股失败：' + e.message, true); });
}

function renderWatchlist(){
  if (!WL) return;
  $('wCount').textContent = '共 ' + WL.length + ' 只（' +
    WL.filter(function(x){ return !x.index; }).length + ' 只个股 / ' +
    WL.filter(function(x){ return x.index; }).length + ' 只指数）';
  if (!WL.length) {
    $('wlist').innerHTML = '<div class="empty">自选股为空</div>';
    return;
  }
  $('wlist').innerHTML = WL.map(function(x){
    return '<div class="wrow" data-code="' + esc(x.code) + '">' +
      '<span class="c">' + esc(x.code) + '</span>' +
      '<span class="n">' + esc(x.name || '—') + '</span>' +
      (x.index ? '<span class="tag">指数</span>' : '') +
      '<button class="del" title="删除">×</button>' +
      '</div>';
  }).join('');
  bindAll($('wlist').querySelectorAll('.wrow'), function(row){
    row.querySelector('.del').addEventListener('click', function(){
      delStock(row.getAttribute('data-code'), true);
    });
  });
}

function addStock(){
  var code = ($('wCode').value || '').trim();
  var name = ($('wName').value || '').trim();
  if (!code) { wmsg('请先填代码', true); return; }
  var btn = $('wAdd');
  btn.disabled = true;
  btn.textContent = '添加中…';
  wmsg('正在查询「' + code + '」…', false);

  apiFetch('/api/watchlist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: code, name: name })
  })
    .then(function(r){ return r.json().then(function(d){ return { ok: r.ok, d: d }; }); })
    .then(function(x){
      btn.disabled = false;
      btn.textContent = '添加';
      if (!x.d.ok) { wmsg(x.d.error || '添加失败', true); toast(x.d.error || '添加失败', 'bad'); return; }
      $('wCode').value = '';
      $('wName').value = '';
      wmsg('已添加 ' + x.d.code + ' ' + x.d.name + '，正在更新数据…', false);
      toast('已添加 ' + x.d.name + '（' + x.d.code + '），正在更新…', 'ok');
      loadWatchlist();
      load({ force: true, silent: true }).then(function(){ loadWatchlist(); });
    })
    .catch(function(e){
      btn.disabled = false;
      btn.textContent = '添加';
      wmsg('添加失败：' + e.message, true);
    });
}

function delStock(code, fromModal){
  var item = null;
  if (WL) {
    for (var i = 0; i < WL.length; i++) { if (WL[i].code === code) item = WL[i]; }
  }
  var label = item ? (item.name || code) : code;
  if (!confirm('从自选股删除「' + label + '」（' + code + '）？')) return;

  apiFetch('/api/watchlist?code=' + encodeURIComponent(code), { method: 'DELETE' })
    .then(function(r){ return r.json().then(function(d){ return { ok: r.ok, d: d }; }); })
    .then(function(x){
      if (!x.d.ok) { toast(x.d.error || '删除失败', 'bad'); if (fromModal) wmsg(x.d.error, true); return; }
      toast('已删除 ' + (x.d.name || x.d.code), 'ok');
      if (fromModal) wmsg('已删除 ' + (x.d.name || x.d.code) + '，正在更新…', false);
      loadWatchlist();
      load({ force: true, silent: true }).then(function(){ loadWatchlist(); });
    })
    .catch(function(e){ toast('删除失败：' + e.message, 'bad'); });
}

/* ------------------------------------------------------------ 单只更新 */
var UPDATING = false;

function recountSummary(d){
  var s = d.stocks;
  var m = { total: s.length, can_trade: 0, waiting: 0, no_trade: 0,
            w_a: 0, w_b: 0, w_c: 0, w_d: 0 };
  for (var i = 0; i < s.length; i++) {
    var x = s[i];
    if (x.quota > 0 && x.g4.state === 'OK') m.can_trade++;
    if (x.g4.state === 'HALF') m.waiting++;
    if (x.g1.w === 'W-A') m.w_a++;
    else if (x.g1.w === 'W-B') m.w_b++;
    else if (x.g1.w === 'W-C') m.w_c++;
    else if (x.g1.w === 'W-D') m.w_d++;
  }
  m.no_trade = m.total - m.can_trade - m.waiting;
  d.summary = m;
}

function updateStock(ev){
  if (UPDATING || !CUR_CODE) return;
  var forceNet = !!(ev && ev.shiftKey);
  UPDATING = true;
  var btn = $('mUpd');
  var label = btn.textContent;
  btn.disabled = true;
  btn.textContent = '更新中…';
  setStatus('正在更新 ' + CUR_CODE + ' …', true);

  // 默认用当日行情缓存重算：快、稳。勾住 Shift 再点 = 强制联网抓这一只
  apiFetch('/api/stock/' + encodeURIComponent(CUR_CODE) + (forceNet ? '?net=1' : ''))
    .then(function(r){ return r.json(); })
    .then(function(d){
      if (!d.ok) throw new Error(d.error || '更新失败');
      var s = d.stock;
      var idx = -1;
      for (var i = 0; i < DATA.stocks.length; i++) {
        if (DATA.stocks[i].code === s.code) { idx = i; break; }
      }
      if (idx >= 0) DATA.stocks[idx] = s; else DATA.stocks.push(s);
      recountSummary(DATA);
      renderKpis(DATA);
      renderPool(DATA);
      renderTable();
      openDetail(s.code, true);
      toast('已更新 ' + s.name + ' · ' + (s.updated_at || '') +
            (d.net ? '（联网）' : '（缓存）'), 'ok');
    })
    .catch(function(e){
      var m = String(e.message || '').replace(/\s+/g, ' ').slice(0, 90);
      toast('更新失败：' + m, 'bad');
    })
    .then(function(){
      UPDATING = false;
      btn.disabled = false;
      btn.textContent = label;
      setStatus('');
    });
}

/* ------------------------------------------------------------ 绑定 */
$('cimg').addEventListener('load', function(){
  $('cload').classList.add('hidden');
  $('cimg').classList.add('ready');
});
$('cimg').addEventListener('error', function(){
  $('cload').classList.remove('hidden');
  $('cloadTxt').textContent = '图表生成失败（稍后重试）';
});

$('mClose').addEventListener('click', closeModal);
$('mUpd').addEventListener('click', updateStock);
$('modal').addEventListener('click', function(e){
  if (e.target === $('modal')) closeModal();
});
$('wClose').addEventListener('click', closeWatchlist);
$('wmodal').addEventListener('click', function(e){
  if (e.target === $('wmodal')) closeWatchlist();
});
$('wAdd').addEventListener('click', addStock);
$('wCode').addEventListener('keydown', function(e){ if (e.key === 'Enter') addStock(); });
$('wName').addEventListener('keydown', function(e){ if (e.key === 'Enter') addStock(); });
document.addEventListener('keydown', function(e){
  if (e.key !== 'Escape') return;
  if (!$('modal').classList.contains('hidden')) closeModal();
  else if (!$('wmodal').classList.contains('hidden')) closeWatchlist();
});

$('btnUpdate').addEventListener('click', function(){ load({ force: true }); });
$('btnNet').addEventListener('click', function(){
  if (confirm('将联网重新抓取全部行情（约 1~3 分钟），确定吗？')) load({ net: true });
});
$('btnWatchlist').addEventListener('click', openWatchlist);
$('uOk').addEventListener('click', submitUnlock);
$('uToken').addEventListener('keydown', function(e){ if (e.key === 'Enter') submitUnlock(); });

window.addEventListener('hashchange', openFromHash);

discoverBackend().then(function(){
  loadWatchlist();
  load({});
});
