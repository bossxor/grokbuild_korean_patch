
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
  };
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
  function resetText(ms) {
    if (!ms) return '';
    const date = new Date(ms);
    const stamp = `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    const diff = ms - Date.now();
    if (diff <= 0) return stamp + ' 초기화';
    const minutes = Math.max(1, Math.ceil(diff / 60000));
    if (minutes < 60) return `${minutes}분 후 초기화`;
    const hours = Math.ceil(diff / 3600000);
    if (hours < 48) return `${hours}시간 후 초기화 · ${stamp}`;
    return `${Math.ceil(diff / 86400000)}일 후 초기화 · ${stamp}`;
  }
  function findTitlebarHost() {
    return (
      document.querySelector('.part.titlebar .titlebar-right') ||
      document.querySelector('.part.titlebar .titlebar-center') ||
      document.querySelector('.titlebar-right') ||
      document.querySelector('.titlebar-center')
    );
  }
  function ensureBar() {
    const host = findTitlebarHost();
    if (!host) return null;
    let bar = document.getElementById('grok-usage-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'grok-usage-bar';
      bar.setAttribute('aria-live', 'polite');
      bar.style.cssText = 'display:inline-flex;align-items:center;flex:0 0 auto;align-self:center;margin:0 8px;height:20px;padding:0 8px;border-radius:6px;font:11.5px/18px "Malgun Gothic","맑은 고딕",sans-serif;letter-spacing:-0.01em;background:rgba(128,128,128,.16);border:1px solid rgba(128,128,128,.24);color:var(--vscode-titleBar-activeForeground,#f4f4f5);white-space:nowrap;-webkit-app-region:no-drag;pointer-events:auto;cursor:default;overflow:hidden;text-overflow:ellipsis;';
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
  function buildTooltip() {
    const lines = [];
    if (state.planName) lines.push(`플랜: ${state.planName}`);
    if (state.autoPercent !== null || state.autoUsed !== null) {
      const pct = state.autoPercent !== null ? `${state.autoPercent.toFixed(1)}%` : '-';
      const usd = state.autoUsed !== null ? ` ($${state.autoUsed.toFixed(2)})` : '';
      lines.push(`커서 모델: ${pct}${usd}`);
    }
    if (state.apiPercent !== null || state.apiUsed !== null) {
      const pct = state.apiPercent !== null ? `${state.apiPercent.toFixed(1)}%` : '-';
      const usd = state.apiUsed !== null ? ` ($${state.apiUsed.toFixed(2)})` : '';
      lines.push(`그외 모델: ${pct}${usd}`);
    }
    if (state.totalUsed !== null && state.limit !== null && state.limit > 0) {
      lines.push(`총 사용: $${state.totalUsed.toFixed(2)} / $${state.limit.toFixed(2)}`);
    }
    const reset = resetText(state.resetsAt);
    if (reset) lines.push(`초기화: ${reset}`);
    return lines.join('\n');
  }
  function render() {
    if (!document.body) return;
    const bar = ensureBar();
    if (!bar) return;
    const parts = [];
    if (state.planName) parts.push(state.planName);
    const hasSplit = state.autoPercent !== null || state.apiPercent !== null;
    if (hasSplit) {
      if (state.autoPercent !== null) parts.push('커서 ' + Math.round(state.autoPercent) + '%');
      if (state.apiPercent !== null) parts.push('그외 ' + Math.round(state.apiPercent) + '%');
    } else if (state.percent !== null) {
      parts.push('사용 ' + Math.round(state.percent) + '%');
    }
    const reset = resetText(state.resetsAt);
    if (reset) parts.push(reset);
    bar.textContent = parts.length ? parts.join(' · ') : '사용량 확인 중';
    bar.title = buildTooltip();
    const peak = Math.max(
      state.autoPercent ?? -1,
      state.apiPercent ?? -1,
      hasSplit ? -1 : (state.percent ?? -1)
    );
    if (peak >= 80) bar.style.color = '#fca5a5';
    else if (peak >= 50) bar.style.color = '#fcd34d';
    else bar.style.color = 'var(--vscode-titleBar-activeForeground, #f4f4f5)';
  }
  globalThis.__grokUsageBar = {
    usage(data) {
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
  setInterval(() => { pull(); render(); }, 30000);
  setInterval(() => { pull(); ensureBar(); }, 1000);
})();
