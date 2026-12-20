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
    if (minutes < 60) return `${minutes}분 후 · ${stamp}`;
    const hours = Math.ceil(diff / 3600000);
    if (hours < 48) return `${hours}시간 후 · ${stamp}`;
    return `${Math.ceil(diff / 86400000)}일 후 · ${stamp}`;
  }
  function remaining(used) {
    if (used === null || used === undefined) return null;
    return Math.max(0, Math.min(100, 100 - used));
  }
  function remainColor(pct) {
    if (pct === null || pct === undefined) return '#94a3b8';
    if (pct >= 50) return '#10b981';
    if (pct >= 20) return '#f59e0b';
    return '#ef4444';
  }
  function svg(path, size) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    node.setAttribute('width', String(size));
    node.setAttribute('height', String(size));
    node.setAttribute('viewBox', '0 0 24 24');
    node.setAttribute('fill', 'none');
    node.setAttribute('stroke', 'currentColor');
    node.setAttribute('stroke-width', '2.2');
    node.setAttribute('stroke-linecap', 'round');
    node.setAttribute('stroke-linejoin', 'round');
    node.style.flex = '0 0 auto';
    const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    shape.setAttribute('d', path);
    node.appendChild(shape);
    return node;
  }
  const ICONS = {
    plan: 'M12 3l2.2 4.6L19 9l-3.5 3.4.8 4.8L12 15.2 7.7 17.2l.8-4.8L5 9l4.8-1.4L12 3z',
    cursor: 'M5 4l6.5 16 1.7-6.2L19.5 12 5 4z',
    other: 'M4 7h16M4 12h16M4 17h10',
    clock: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
    refresh: 'M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67',
  };
  function pill() {
    const node = document.createElement('div');
    node.style.cssText = 'display:inline-flex;align-items:center;gap:4px;background:rgba(128,128,128,.12);border:1px solid rgba(128,128,128,.22);padding:2px 7px;border-radius:12px;height:20px;box-sizing:border-box;';
    return node;
  }
  function label(text, color, weight) {
    const node = document.createElement('span');
    node.textContent = text;
    node.style.cssText = `color:${color};font-weight:${weight || 500};opacity:${weight ? 1 : 0.78};`;
    return node;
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
      bar.style.cssText = 'display:inline-flex;align-items:center;gap:6px;flex:0 0 auto;align-self:center;margin:0 8px;height:22px;font:11px/1 "Malgun Gothic","맑은 고딕",sans-serif;letter-spacing:-0.01em;color:var(--vscode-titleBar-activeForeground,#f4f4f5);white-space:nowrap;-webkit-app-region:no-drag;pointer-events:auto;';
    }
    if (bar.parentElement !== host) {
      if (host.classList.contains('titlebar-right') && host.firstChild) host.insertBefore(bar, host.firstChild);
      else host.appendChild(bar);
    }
    return bar;
  }
  function buildTooltip() {
    const lines = [];
    if (state.planName) lines.push(`플랜: ${state.planName}`);
    if (state.autoPercent !== null || state.autoUsed !== null) {
      const left = remaining(state.autoPercent);
      const pct = left !== null ? `${left.toFixed(1)}% 남음` : '-';
      const used = state.autoPercent !== null ? ` (사용 ${state.autoPercent.toFixed(1)}%)` : '';
      const usd = state.autoUsed !== null ? ` $${state.autoUsed.toFixed(2)}` : '';
      lines.push(`커서 모델: ${pct}${used}${usd}`);
    }
    if (state.apiPercent !== null || state.apiUsed !== null) {
      const left = remaining(state.apiPercent);
      const pct = left !== null ? `${left.toFixed(1)}% 남음` : '-';
      const used = state.apiPercent !== null ? ` (사용 ${state.apiPercent.toFixed(1)}%)` : '';
      const usd = state.apiUsed !== null ? ` $${state.apiUsed.toFixed(2)}` : '';
      lines.push(`그외 모델: ${pct}${used}${usd}`);
    }
    if (state.totalUsed !== null && state.limit !== null && state.limit > 0) {
      lines.push(`총 사용: $${state.totalUsed.toFixed(2)} / $${state.limit.toFixed(2)}`);
    }
    const reset = resetText(state.resetsAt);
    if (reset) lines.push(`초기화: ${reset}`);
    return lines.join('\n');
  }
  function meter(icon, name, used) {
    const pct = remaining(used);
    const wrap = document.createElement('span');
    wrap.style.cssText = 'display:inline-flex;align-items:center;gap:3px;';
    const mark = svg(icon, 11);
    mark.style.color = remainColor(pct);
    wrap.appendChild(mark);
    wrap.appendChild(label(name, 'currentColor'));
    const value = document.createElement('b');
    value.textContent = pct === null ? '--' : `${Math.round(pct)}%`;
    value.style.cssText = `color:${remainColor(pct)};font-weight:700;`;
    wrap.appendChild(value);
    return wrap;
  }
  function render() {
    if (!document.body) return;
    const bar = ensureBar();
    if (!bar) return;
    bar.replaceChildren();
    bar.title = buildTooltip();
    if (state.planName) {
      const plan = pill();
      const mark = svg(ICONS.plan, 11);
      mark.style.color = '#60a5fa';
      plan.appendChild(mark);
      plan.appendChild(label(state.planName, '#93c5fd', 700));
      bar.appendChild(plan);
    }
    const usage = pill();
    const hasSplit = state.autoPercent !== null || state.apiPercent !== null;
    if (hasSplit) {
      if (state.autoPercent !== null) usage.appendChild(meter(ICONS.cursor, '커서', state.autoPercent));
      if (state.autoPercent !== null && state.apiPercent !== null) {
        const sep = document.createElement('span');
        sep.textContent = '|';
        sep.style.opacity = '0.35';
        usage.appendChild(sep);
      }
      if (state.apiPercent !== null) usage.appendChild(meter(ICONS.other, '그외', state.apiPercent));
    } else {
      usage.appendChild(meter(ICONS.cursor, '남음', state.percent));
    }
    bar.appendChild(usage);
    const reset = resetText(state.resetsAt);
    if (reset) {
      const when = pill();
      const mark = svg(ICONS.clock, 11);
      mark.style.opacity = '0.8';
      when.appendChild(mark);
      when.appendChild(label(reset, 'currentColor'));
      bar.appendChild(when);
    }
    const refresh = document.createElement('button');
    refresh.type = 'button';
    refresh.title = '사용량 새로고침';
    refresh.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border:0;border-radius:50%;background:transparent;color:rgba(180,180,180,.9);cursor:pointer;padding:0;';
    refresh.appendChild(svg(ICONS.refresh, 11));
    refresh.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const service = globalThis.__grokUsageService;
      try {
        if (service && typeof service.refetch === 'function') service.refetch(true);
        if (service && typeof service.fetchPlanInfo === 'function') service.fetchPlanInfo(true);
      } catch (_) {}
    });
    bar.appendChild(refresh);
    if (!state.planName && state.percent === null && state.autoPercent === null && state.apiPercent === null) {
      bar.title = '사용량 확인 중';
    }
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

  const uiText = {
    'Search': '검색',
    'Planning next moves': '다음 작업 계획 중',
    'Review': '리뷰',
    'Stop': '중지',
    'Agent': '에이전트',
    'Auto': '자동',
    'Exploring': '탐색 중',
    'Explored': '탐색함',
    'Thinking': '생각 중',
    'Thought': '생각함',
    'Reading': '읽는 중',
    'Searching': '검색 중',
    'Grok Build Tab': 'Grok Build 탭',
    'Chat context summarized': '채팅 컨텍스트 요약됨',
    'Summarizing chat context': '채팅 컨텍스트 요약 중',
    'Waiting for response': '응답 대기 중',
    'Waiting for approval': '승인 대기 중',
    'Running command': '명령 실행 중',
    'Editing file': '파일 편집 중',
    'Show more': '더 보기',
    'Show less': '접기',
  };
  function translateUi(value) {
    const text = value.trim();
    if (!text) return null;
    if (Object.prototype.hasOwnProperty.call(uiText, text)) return value.replace(text, uiText[text]);
    let match = text.match(/^Exploring (.+)$/);
    if (match) return value.replace(text, `${match[1]} 탐색 중`);
    match = text.match(/^Explored (.+)$/);
    if (match) return value.replace(text, `${match[1]} 탐색함`);
    match = text.match(/^Running (.+)$/);
    if (match) return value.replace(text, `${match[1]} 실행 중`);
    match = text.match(/^(\d+) Files$/);
    if (match) return value.replace(text, `파일 ${match[1]}개`);
    match = text.match(/^(\d+) File$/);
    if (match) return value.replace(text, `파일 ${match[1]}개`);
    match = text.match(/^(\d+) tools$/);
    if (match) return value.replace(text, `도구 ${match[1]}개`);
    match = text.match(/^(\d+) tool$/);
    if (match) return value.replace(text, `도구 ${match[1]}개`);
    return null;
  }
  function translateNode(node) {
    if (!node) return;
    if (node.nodeType === 3) {
      const parent = node.parentElement;
      if (parent && (parent.closest('textarea, input, [contenteditable="true"], .monaco-editor, #grok-usage-bar'))) return;
      const next = translateUi(node.nodeValue || '');
      if (next !== null && next !== node.nodeValue) node.nodeValue = next;
      return;
    }
    if (node.nodeType !== 1) return;
    if (node.matches && node.matches('textarea, input, script, style, [contenteditable="true"], .monaco-editor, #grok-usage-bar')) return;
    for (const child of node.childNodes) translateNode(child);
    if (node.shadowRoot) translateNode(node.shadowRoot);
    if (node.tagName === 'IFRAME') {
      try {
        if (node.contentDocument) translateNode(node.contentDocument.body);
      } catch (_) {}
    }
  }
  function translateDocument(doc) {
    if (!doc || !doc.body) return;
    translateNode(doc.body);
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT);
    let element = walker.nextNode();
    while (element) {
      if (element.shadowRoot) translateNode(element.shadowRoot);
      if (element.tagName === 'IFRAME') {
        try {
          if (element.contentDocument && element.contentDocument.body) {
            translateNode(element.contentDocument.body);
            if (!element.contentDocument.__grokKoObserved) {
              element.contentDocument.__grokKoObserved = true;
              new MutationObserver(() => translateDocument(element.contentDocument)).observe(element.contentDocument.body, { childList: true, subtree: true, characterData: true });
            }
          }
        } catch (_) {}
      }
      element = walker.nextNode();
    }
  }
  function startUiTranslation() {
    translateDocument(document);
    if (!globalThis.__grokKoObserver && document.body) {
      let pending = false;
      globalThis.__grokKoObserver = new MutationObserver(() => {
        if (pending) return;
        pending = true;
        setTimeout(() => {
          pending = false;
          translateDocument(document);
        }, 80);
      });
      globalThis.__grokKoObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startUiTranslation);
  else startUiTranslation();
  setInterval(startUiTranslation, 1500);
})();
