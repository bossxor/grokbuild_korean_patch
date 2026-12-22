
;(() => {
  if (globalThis.__grokUsageBarInstalled) return;
  globalThis.__grokUsageBarInstalled = true;
  const state = {
    planName: '',
    percent: null,
    autoPercent: null,
    apiPercent: null,
    autoUsed: null,
    apiUsed: null,
    totalUsed: null,
    limit: null,
    resetsAt: 0,
    refreshing: false,
    lastManualRefresh: 0,
  };
  const PREF_KEY = 'grokUsageBarPrefs';
  const ALERT_KEY = 'grokUsageBarAlerted';
  const LOW_REMAIN = 10;
  const defaults = { mode: 'remain', hideAuto: false, hideApi: false, hidePlan: false, alert: true };
  function loadPrefs() {
    try { return Object.assign({}, defaults, JSON.parse(localStorage.getItem(PREF_KEY) || '{}')); } catch (_) { return Object.assign({}, defaults); }
  }
  let prefs = loadPrefs();
  function savePrefs() {
    try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (_) {}
  }
  const COLOR = {
    good: '#22c55e', warn: '#f59e0b', bad: '#ef4444',
    auto: '#a5d8ff', api: '#e0c3ff', total: '#a78bfa', mute: 'rgba(160,160,160,.95)',
  };
  const FONT = '"Malgun Gothic","맑은 고딕",sans-serif';
  function toNum(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  function toMs(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return n < 1e12 ? n * 1000 : n;
  }
  function resetText(ms, compact) {
    if (!ms) return '';
    const date = new Date(ms);
    const stamp = `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    const diff = ms - Date.now();
    if (diff <= 0) return compact ? '초기화됨' : stamp + ' 초기화';
    const minutes = Math.max(1, Math.ceil(diff / 60000));
    if (minutes < 60) return compact ? `${minutes}분` : `${minutes}분 후 초기화`;
    const hours = Math.ceil(diff / 3600000);
    if (hours < 48) return compact ? `${hours}시간` : `${hours}시간 후 초기화 · ${stamp}`;
    const days = Math.ceil(diff / 86400000);
    return compact ? `${days}일` : `${days}일 후 초기화 · ${stamp}`;
  }
  // 남은 비율이 적을수록 경고색 (<=10% 빨강, <=30% 주황)
  function remainColor(remain) {
    return remain <= 10 ? COLOR.bad : remain <= 30 ? COLOR.warn : COLOR.good;
  }
  function findTitlebarHost() {
    return (
      document.querySelector('.part.titlebar .titlebar-right') ||
      document.querySelector('.part.titlebar .titlebar-center') ||
      document.querySelector('.titlebar-right') ||
      document.querySelector('.titlebar-center')
    );
  }
  function refreshNow() {
    const now = Date.now();
    if (now - state.lastManualRefresh < 1500) return;
    state.lastManualRefresh = now;
    const service = globalThis.__grokUsageService;
    if (!service) return;
    state.refreshing = true;
    render();
    try {
      if (typeof service.refetch === 'function') service.refetch(true);
      if (typeof service.fetchPlanInfo === 'function') service.fetchPlanInfo(true);
    } catch (_) {}
    setTimeout(() => {
      state.refreshing = false;
      render();
    }, 1200);
  }
  function ensureBar() {
    const host = findTitlebarHost();
    if (!host) return null;
    let bar = document.getElementById('grok-usage-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'grok-usage-bar';
      bar.setAttribute('aria-live', 'polite');
      bar.setAttribute('role', 'button');
      bar.style.cssText = `display:inline-flex;align-items:center;gap:6px;flex:0 0 auto;align-self:center;margin:0 8px;height:22px;font:11.5px/18px ${FONT};letter-spacing:-0.01em;color:var(--vscode-titleBar-activeForeground,#f4f4f5);white-space:nowrap;-webkit-app-region:no-drag;pointer-events:auto;cursor:pointer;user-select:none;transition:opacity .15s ease;`;
      bar.addEventListener('click', refreshNow);
      bar.addEventListener('contextmenu', openMenu);
    }
    if (bar.parentElement !== host) {
      if (host.classList.contains('titlebar-right') && host.firstChild) {
        host.insertBefore(bar, host.firstChild);
      } else {
        host.appendChild(bar);
      }
    }
    return bar;
  }
  // ---- 마우스 오버 툴팁 (타이틀바 overflow에 잘리지 않도록 body에 붙임)
  let tipPill = null;
  function hideTip() {
    tipPill = null;
    const tip = document.getElementById('grok-usage-tip');
    if (!tip || tip.style.display === 'none') return;
    try { if (tip.hidePopover) tip.hidePopover(); } catch (_) {}
    tip.style.display = 'none';
  }
  // Cursor가 mouseover를 가로채거나 다른 요소가 덮어도 동작하도록, 창 전체의 포인터 좌표로 알약을 찾는다.
  function trackPointer(e) {
    const bar = document.getElementById('grok-usage-bar');
    if (!bar) return;
    let hit = null;
    if (e.clientY <= 60) {
      for (const pill of bar.querySelectorAll('[data-tip]')) {
        const r = pill.getBoundingClientRect();
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) { hit = pill; break; }
      }
    }
    if (hit === tipPill) return;
    if (hit && !document.getElementById('grok-usage-menu')) {
      tipPill = hit;
      showTip(hit, hit.getAttribute('data-tip').split('\n'));
    } else hideTip();
  }
  function showTip(anchor, lines) {
    let tip = document.getElementById('grok-usage-tip');
    if (!tip) {
      tip = document.createElement('div');
      tip.id = 'grok-usage-tip';
      tip.setAttribute('role', 'tooltip');
      tip.setAttribute('popover', 'manual');
      tip.style.cssText = `position:fixed;inset:auto;margin:0;z-index:2147483647;max-width:320px;padding:8px 12px;border-radius:6px;font:12px/1.6 ${FONT};white-space:pre-line;pointer-events:none;background:var(--vscode-editorHoverWidget-background,#252526);color:var(--vscode-editorHoverWidget-foreground,#e5e5e5);border:1px solid var(--vscode-editorHoverWidget-border,#454545);box-shadow:0 4px 14px rgba(0,0,0,.35);`;
      document.body.appendChild(tip);
    }
    tip.textContent = lines.join('\n');
    tip.style.display = 'block';
    try { if (tip.showPopover && !tip.matches(':popover-open')) tip.showPopover(); } catch (_) {}
    const r = anchor.getBoundingClientRect();
    const w = tip.offsetWidth;
    tip.style.top = r.bottom + 6 + 'px';
    tip.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
  }
  function span(css, text) {
    const s = document.createElement('span');
    s.style.cssText = css;
    s.textContent = text;
    return s;
  }
  function makePill(color, children, tipLines, css) {
    const pill = document.createElement('div');
    pill.className = 'grok-usage-pill';
    pill.style.cssText = css || `display:inline-flex;align-items:center;gap:5px;height:20px;padding:0 10px;border-radius:10px;background:${color}24;border:1px solid ${color}99;-webkit-app-region:no-drag;`;
    children.forEach((c) => pill.appendChild(c));
    if (tipLines) pill.setAttribute('data-tip', tipLines.join('\n'));
    return pill;
  }
  // 단계색(초록/주황/빨강)과 겹치지 않는 하늘색/연보라. 밝은 테마에서는 진한 색으로 바꾼다.
  function labelColor(model) {
    if (!document.querySelector('.monaco-workbench.vs')) return model.color;
    return model.key === 'api' ? '#7048e8' : '#1971c2';
  }
  function modelPill(model, width) {
    const remain = Math.max(0, Math.min(100, 100 - model.used));
    const rc = remainColor(remain);
    const narrow = width < 1000;
    const kids = [
      span(`color:${labelColor(model)};font-weight:700;`, narrow ? model.short : model.label),
      span(`color:${rc};font-weight:700;`, prefs.mode === 'used' ? `사용 ${Math.round(model.used)}%` : `${Math.round(remain)}%`),
    ];
    if (width >= 860 && state.resetsAt) {
      kids.push(span(`color:${COLOR.mute};`, '|'));
      kids.push(span(`color:${COLOR.mute};`, resetText(state.resetsAt, true)));
    }
    const tip = [`[${model.label}]`, `• 남은 한도: ${Math.round(remain)}%`];
    tip.push(`• 사용: ${model.used.toFixed(1)}%${model.usd !== null ? ` ($${model.usd.toFixed(2)})` : ''}`);
    if (state.resetsAt) tip.push(`• 초기화: ${resetText(state.resetsAt, false)}`);
    if (state.totalUsed !== null && state.limit) tip.push(`• 총 사용: $${state.totalUsed.toFixed(2)} / $${state.limit.toFixed(2)}`);
    tip.push('', '클릭: 즉시 새로고침 · 우클릭: 표시 설정');
    return makePill(rc, kids, tip);
  }
  let lastSignature = '';
  function render() {
    if (!document.body) return;
    const bar = ensureBar();
    if (!bar) return;
    const width = window.innerWidth || 1280;
    bar.style.opacity = state.refreshing ? '0.65' : '1';
    // 내용이 같으면 다시 그리지 않는다 (툴팁이 꺼지지 않고 불필요한 작업도 없음)
    const signature = JSON.stringify([state, prefs, width, resetText(state.resetsAt, false), bar.childElementCount > 0], (k, v) => (k === 'refreshing' || k === 'lastManualRefresh' ? undefined : v));
    if (signature === lastSignature) return;
    lastSignature = signature;
    hideTip();
    const models = [];
    if (state.autoPercent !== null) models.push({ key: 'auto', label: '커서 모델', short: '커서', color: COLOR.auto, used: state.autoPercent, usd: state.autoUsed });
    if (state.apiPercent !== null) models.push({ key: 'api', label: '그외 모델', short: '그외', color: COLOR.api, used: state.apiPercent, usd: state.apiUsed });
    if (!models.length && state.percent !== null) models.push({ key: 'total', label: '사용량', short: '사용량', color: COLOR.total, used: state.percent, usd: state.totalUsed });
    bar.textContent = '';
    const shown = models.filter((m) => !(m.key === 'auto' && prefs.hideAuto) && !(m.key === 'api' && prefs.hideApi));
    if (state.planName && width >= 760 && !prefs.hidePlan) {
      const planTip = [`[플랜] ${state.planName}`];
      if (state.resetsAt) planTip.push(`• 초기화: ${resetText(state.resetsAt, false)}`);
      if (state.totalUsed !== null && state.limit) planTip.push(`• 총 사용: $${state.totalUsed.toFixed(2)} / $${state.limit.toFixed(2)}`);
      planTip.push('', '클릭: 즉시 새로고침 · 우클릭: 표시 설정');
      bar.appendChild(makePill('#8b5cf6', [span('color:#fff;font-weight:800;letter-spacing:.02em;', '★ ' + state.planName)], planTip,
        'display:inline-flex;align-items:center;height:20px;padding:0 11px;border-radius:10px;background:linear-gradient(135deg,#8b5cf6,#6366f1);border:1px solid #a78bfa;box-shadow:0 0 6px rgba(139,92,246,.45);-webkit-app-region:no-drag;'));
    }
    if (!models.length) {
      bar.appendChild(makePill(COLOR.mute, [span(`color:${COLOR.mute};`, '사용량 확인 중')], null));
    } else {
      shown.forEach((m) => bar.appendChild(modelPill(m, width)));
    }
    checkAlerts(models);
  }
  // ---- 한도 임박 알림 (사이클당 모델별 1회)
  function toast(text) {
    const el = document.createElement('div');
    el.style.cssText = `position:fixed;right:16px;bottom:40px;z-index:2147483647;max-width:340px;padding:10px 14px;border-radius:8px;font:12.5px/1.5 ${FONT};background:var(--vscode-editorWidget-background,#252526);color:var(--vscode-editorWidget-foreground,#e5e5e5);border:1px solid ${COLOR.bad};box-shadow:0 6px 18px rgba(0,0,0,.4);`;
    el.textContent = text;
    el.addEventListener('click', () => el.remove());
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 9000);
  }
  function checkAlerts(models) {
    if (!prefs.alert || !state.resetsAt) return;
    let seen = {};
    try { seen = JSON.parse(localStorage.getItem(ALERT_KEY) || '{}'); } catch (_) {}
    let changed = false;
    models.forEach((m) => {
      const remain = 100 - m.used;
      const id = m.key + '@' + state.resetsAt;
      if (remain <= LOW_REMAIN && !seen[id]) {
        seen[id] = 1;
        changed = true;
        toast(`${m.label} 남은 한도가 ${Math.round(Math.max(0, remain))}%입니다. ${resetText(state.resetsAt, false)}`);
      }
    });
    if (changed) { try { localStorage.setItem(ALERT_KEY, JSON.stringify(seen)); } catch (_) {} }
  }
  // ---- 우클릭 설정 메뉴
  function closeMenu() {
    const m = document.getElementById('grok-usage-menu');
    if (m) m.remove();
  }
  function openMenu(ev) {
    ev.preventDefault();
    closeMenu();
    hideTip();
    const menu = document.createElement('div');
    menu.id = 'grok-usage-menu';
    menu.style.cssText = `position:fixed;z-index:2147483647;min-width:190px;padding:4px;border-radius:6px;font:12px/1.5 ${FONT};background:var(--vscode-menu-background,#252526);color:var(--vscode-menu-foreground,#e5e5e5);border:1px solid var(--vscode-menu-border,#454545);box-shadow:0 6px 18px rgba(0,0,0,.4);`;
    const items = [
      [(prefs.mode === 'remain' ? '● ' : '○ ') + '남은 % 로 표시', () => { prefs.mode = 'remain'; }],
      [(prefs.mode === 'used' ? '● ' : '○ ') + '사용 % 로 표시', () => { prefs.mode = 'used'; }],
      null,
      [(prefs.hideAuto ? '☐ ' : '☑ ') + '커서 모델 표시', () => { prefs.hideAuto = !prefs.hideAuto; }],
      [(prefs.hideApi ? '☐ ' : '☑ ') + '그외 모델 표시', () => { prefs.hideApi = !prefs.hideApi; }],
      [(prefs.hidePlan ? '☐ ' : '☑ ') + '플랜 표시', () => { prefs.hidePlan = !prefs.hidePlan; }],
      [(prefs.alert ? '☑ ' : '☐ ') + '한도 임박(10%) 알림', () => { prefs.alert = !prefs.alert; }],
      null,
      ['지금 새로고침', () => { refreshNow(); }],
    ];
    items.forEach((it) => {
      if (!it) {
        const hr = document.createElement('div');
        hr.style.cssText = 'height:1px;margin:4px 2px;background:rgba(128,128,128,.35);';
        menu.appendChild(hr);
        return;
      }
      const row = document.createElement('div');
      row.textContent = it[0];
      row.style.cssText = 'padding:4px 10px;border-radius:4px;cursor:pointer;white-space:nowrap;';
      row.addEventListener('mouseenter', () => { row.style.background = 'rgba(128,128,128,.28)'; });
      row.addEventListener('mouseleave', () => { row.style.background = ''; });
      row.addEventListener('click', (e) => { e.stopPropagation(); it[1](); savePrefs(); closeMenu(); render(); });
      menu.appendChild(row);
    });
    document.body.appendChild(menu);
    menu.style.top = Math.min(ev.clientY + 4, window.innerHeight - menu.offsetHeight - 8) + 'px';
    menu.style.left = Math.min(ev.clientX, window.innerWidth - menu.offsetWidth - 8) + 'px';
    setTimeout(() => document.addEventListener('click', closeMenu, { once: true }), 0);
  }
  globalThis.__grokUsageBar = {
    usage(data) {
      state.refreshing = false;
      if (!data) {
        state.percent = null;
        state.autoPercent = null;
        state.apiPercent = null;
        state.autoUsed = null;
        state.apiUsed = null;
        state.totalUsed = null;
        state.limit = null;
        render();
        return;
      }
      state.percent = toNum(data.totalPercentUsed ?? data.usedPercentage);
      state.autoPercent = toNum(data.autoPercentUsed);
      state.apiPercent = toNum(data.apiPercentUsed);
      state.autoUsed = toNum(data.autoUsed);
      state.apiUsed = toNum(data.apiUsed);
      state.totalUsed = toNum(data.used ?? data.total);
      state.limit = toNum(data.limit);
      if (!state.resetsAt) state.resetsAt = toMs(data.billingCycleEnd);
      render();
    },
    plan(data) {
      state.refreshing = false;
      if (!data) { state.planName = ''; state.resetsAt = 0; render(); return data; }
      state.planName = data.planName ? String(data.planName) : '';
      const reset = toMs(data.includedUsageResetsAt) || toMs(data.billingCycleEnd);
      if (reset) state.resetsAt = reset;
      render();
      return data;
    },
  };
  function pull() {
    const service = globalThis.__grokUsageService;
    if (!service || service.__grokUsageBound) return;
    service.__grokUsageBound = true;
    try {
      service.addConsumer();
      if (typeof service.refetch === 'function') service.refetch(true);
      if (typeof service.fetchPlanInfo === 'function') service.fetchPlanInfo(true);
    } catch (_) {}
  }
  const start = () => { render(); pull(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
  window.addEventListener('resize', render);
  window.addEventListener('pointermove', trackPointer, true);
  window.addEventListener('mousemove', trackPointer, true);
  document.addEventListener('mouseleave', hideTip);
  window.addEventListener('blur', hideTip);
  setInterval(() => { pull(); render(); }, 1000);
})();
