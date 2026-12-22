'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync, execFileSync } = require('child_process');

const KIT = path.join(__dirname, '..');
const DEFAULT_VENDOR = path.join(__dirname, 'vendor', 'language-pack');
const DEFAULT_DICT = path.join(__dirname, 'i18n', 'cursor-ko.json');

function fail(message) {
  process.exitCode = 1;
  throw new Error(message);
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function readText(file) {
  const buf = fs.readFileSync(file);
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { bom: true, text: buf.slice(3).toString('utf8'), buf };
  }
  return { bom: false, text: buf.toString('utf8'), buf };
}

function writeAtomic(file, data) {
  const tmp = file + '.writing';
  fs.writeFileSync(tmp, data);
  fs.copyFileSync(tmp, file);
  fs.rmSync(tmp, { force: true });
}

function writeText(file, text, bom) {
  const body = Buffer.from(text, 'utf8');
  writeAtomic(file, bom ? Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), body]) : body);
}

function placeholders(text) {
  return [...String(text).matchAll(/\{(\d+)\}/g)].map((m) => m[1]).sort().join(',');
}

function icons(text) {
  return [...String(text).matchAll(/\$\([^)]*\)/g)].map((m) => m[0]).sort().join('|');
}

function safeKo(en, ko) {
  if (typeof ko !== 'string' || ko.length === 0) return null;
  if (placeholders(en) !== placeholders(ko)) return null;
  if (icons(en) !== icons(ko)) return null;
  const enLines = String(en).split('\n').length;
  if (enLines !== ko.split('\n').length) return null;
  return ko;
}

function loadJson(file) {
  const { text } = readText(file);
  return JSON.parse(text);
}

function cursorRunning() {
  if (process.platform !== 'win32') return false;
  try {
    const out = execSync('tasklist /FI "IMAGENAME eq Cursor.exe" /NH', { encoding: 'utf8' });
    return /Cursor\.exe/i.test(out);
  } catch {
    return false;
  }
}

function parseArgs(argv) {
  const out = {
    cmd: argv[2] || 'help',
    root: process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'cursor') : '',
    home: require('os').homedir(),
    appdata: process.env.APPDATA || '',
    vendor: DEFAULT_VENDOR,
    dict: DEFAULT_DICT,
    backup: process.env.CURSOR_KO_BACKUP || path.join(__dirname, 'backup'),
    allowRunning: false,
  };
  for (let i = 3; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') out.root = argv[++i];
    else if (a === '--home') out.home = argv[++i];
    else if (a === '--appdata') out.appdata = argv[++i];
    else if (a === '--vendor') out.vendor = argv[++i];
    else if (a === '--dict') out.dict = argv[++i];
    else if (a === '--backup') out.backup = argv[++i];
    else if (a === '--allow-running') out.allowRunning = true;
    else fail('알 수 없는 인자: ' + a);
  }
  out.root = path.resolve(out.root);
  out.home = path.resolve(out.home);
  out.appdata = path.resolve(out.appdata);
  return out;
}


function checksumOf(buf) {
  return crypto.createHash('sha256').update(buf).digest('base64').replace(/=+$/, '');
}

function usageTargets(p) {
  return [
    {
      file: path.join(p.app, 'out', 'vs', 'workbench', 'workbench.glass.main.js'),
      backup: path.join(p.usageBackup, 'workbench.glass.main.js'),
    },
    {
      file: path.join(p.app, 'out', 'vs', 'workbench', 'workbench.desktop.main.js'),
      backup: path.join(p.usageBackup, 'workbench.desktop.main.js'),
      checksumKey: 'vs/workbench/workbench.desktop.main.js',
    },
  ];
}

function checkJsSyntax(file) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
}

function patchUsageBundle(text, boot) {
  if (text.includes('__grokUsageBarInstalled')) return { ok: true, text };

  const usageRe = /this\.setPlanUsageData\(([A-Za-z_$][\w$]*)\)/;
  if (!usageRe.test(text)) {
    return { ok: false, reason: 'setPlanUsageData 위치를 찾지 못했습니다.' };
  }
  text = text.replace(usageRe, (_, v) => `(globalThis.__grokUsageBar&&globalThis.__grokUsageBar.usage(${v}),this.setPlanUsageData(${v}))`);

  const planRe = /this\.setPlanInfoData\(\{planName:([A-Za-z_$][\w$]*)\.planInfo\.planName,([\s\S]{0,1200}?)isMerged:\1\.isMerged\}\)/;
  if (!planRe.test(text)) {
    return { ok: false, reason: 'setPlanInfoData 위치를 찾지 못했습니다.' };
  }
  text = text.replace(planRe, (_, v, mid) => `this.setPlanInfoData((d=>globalThis.__grokUsageBar?globalThis.__grokUsageBar.plan(d):d)({planName:${v}.planInfo.planName,${mid}isMerged:${v}.isMerged}))`);

  const serviceRe = /this\.refreshInterval=300\*1e3,this\.retryInterval/;
  if (!serviceRe.test(text)) {
    return { ok: false, reason: '사용량 서비스 위치를 찾지 못했습니다.' };
  }
  text = text.replace(serviceRe, 'this.refreshInterval=300*1e3,globalThis.__grokUsageService=this,this.retryInterval');

  return { ok: true, text: text + '\n' + boot };
}

function applyUsageBar(p) {
  const bootPath = path.join(__dirname, 'usage-bar-boot.js');
  const targets = usageTargets(p).filter((target) => fs.existsSync(target.file));
  if (!targets.length) return;
  if (!fs.existsSync(bootPath)) {
    console.warn('경고: usage-bar-boot.js가 없어 사용량 바 패치를 건너뜁니다.');
    return;
  }
  const boot = fs.readFileSync(bootPath, 'utf8');
  fs.mkdirSync(p.usageBackup, { recursive: true });
  let desktopUpdated = false;
  for (const target of targets) {
    const name = path.basename(target.file);
    const current = fs.readFileSync(target.file);
    const patchedAlready = current.toString('utf8').includes('__grokUsageBarInstalled');
    if (!fs.existsSync(target.backup) || !patchedAlready) fs.copyFileSync(target.file, target.backup);
    const original = fs.readFileSync(target.backup, 'utf8');
    const result = patchUsageBundle(original, boot);
    if (!result.ok) {
      console.warn(`경고: ${name} 사용량 바 패치 건너뜀 (${result.reason})`);
      continue;
    }
    const tmp = target.file.replace(/\.js$/, '.usage-check.js');
    try {
      fs.writeFileSync(tmp, Buffer.from(result.text, 'utf8'));
      checkJsSyntax(tmp);
      fs.renameSync(tmp, target.file);
      if (target.checksumKey) desktopUpdated = true;
    } catch (err) {
      try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {}
      console.warn(`경고: ${name} 구문 검증 실패로 원본 유지 (${err.message.split('\n')[0]})`);
    }
  }
  if (desktopUpdated) {
    const product = loadJson(p.product);
    if (product.checksums && product.checksums['vs/workbench/workbench.desktop.main.js']) {
      const desktop = path.join(p.app, 'out', 'vs', 'workbench', 'workbench.desktop.main.js');
      if (fs.existsSync(desktop)) {
        product.checksums['vs/workbench/workbench.desktop.main.js'] = checksumOf(fs.readFileSync(desktop));
        writeText(p.product, JSON.stringify(product, null, '\t') + '\n', false);
      }
    }
  }
}

function restoreUsageBar(p) {
  for (const target of usageTargets(p)) {
    if (fs.existsSync(target.backup) && fs.existsSync(path.dirname(target.file))) {
      fs.copyFileSync(target.backup, target.file);
    }
  }
  const productBackup = path.join(p.usageBackup, 'product.json');
  if (fs.existsSync(productBackup)) fs.copyFileSync(productBackup, p.product);
  else if (fs.existsSync(p.product)) {
    const product = loadJson(p.product);
    const desktop = path.join(p.app, 'out', 'vs', 'workbench', 'workbench.desktop.main.js');
    if (product.checksums && fs.existsSync(desktop)) {
      product.checksums['vs/workbench/workbench.desktop.main.js'] = checksumOf(fs.readFileSync(desktop));
      writeText(p.product, JSON.stringify(product, null, '\t') + '\n', false);
    }
  }
}


const GLASS_SHORT_OK = ['Automations', 'Customize', 'Loading…', 'Copying…', 'Moving…', 'Search…'];
const GLASS_SKIP = ['Search', 'SSH', 'WSL', 'is'];
// 비교식이나 case에 쓰인 문자열은 번역하면 동작이 깨지므로 그 키는 통째로 건너뛴다.
const GLASS_UNSAFE_BEFORE = /(?:[=!]=|case|[gs]etData\()$/;

// 번들이 30~40MB라 키마다 전체를 훑으면 파일당 2분이 걸린다. 정규식 하나로 두 번만 훑는다.
function translateGlass(text, map) {
  const pairs = new Map();
  for (const key of Object.keys(map)) {
    if (GLASS_SKIP.includes(key)) continue;
    if (key.length < 10 && !key.includes(' ') && !GLASS_SHORT_OK.includes(key)) continue;
    pairs.set(JSON.stringify(key), JSON.stringify(map[key]));
  }
  if (!pairs.size) return text;
  const bodies = [...pairs.keys()].map((lit) => lit.slice(1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp('"(?:' + bodies.join('|') + ')', 'g');
  const unsafe = new Set();
  for (const m of text.matchAll(pattern)) {
    if (GLASS_UNSAFE_BEFORE.test(text.slice(Math.max(0, m.index - 8), m.index))) unsafe.add(m[0]);
  }
  return text.replace(pattern, (lit) => (unsafe.has(lit) ? lit : pairs.get(lit)));
}
// 설정 화면의 짧은 문구("General", "Open")는 화면에 보이는 속성 자리에서만 바꾼다. 키는 번들에 적힌 그대로다.
function translateSettings(text, map) {
  const keys = Object.keys(map);
  if (!keys.length) return text;
  const bodies = keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const prop = new RegExp(`\\b(label|description|title|children):(\\[?)(["'])(${bodies})\\3`, 'g');
  text = text.replace(prop, (_, name, open, q, en) => `${name}:${open}${JSON.stringify(map[en])}`);
  // 왼쪽 목록은 { id: "이름" } 객체라 따로 바꾼다.
  return text.replace(/\{general:"General","vscode-settings":[^}]*\}/, (obj) =>
    obj.replace(/:"([^"]*)"/g, (all, en) => (Object.prototype.hasOwnProperty.call(map, en) ? ':' + JSON.stringify(map[en]) : all)));
}
function updateDesktopChecksum(p) {
  if (!fs.existsSync(p.product)) return;
  const product = loadJson(p.product);
  const desktop = path.join(p.app, 'out', 'vs', 'workbench', 'workbench.desktop.main.js');
  if (product.checksums && product.checksums['vs/workbench/workbench.desktop.main.js'] && fs.existsSync(desktop)) {
    product.checksums['vs/workbench/workbench.desktop.main.js'] = checksumOf(fs.readFileSync(desktop));
    writeText(p.product, JSON.stringify(product, null, '\t') + '\n', false);
  }
}
function applyGlassKorean(p) {
  const mapPath = path.join(__dirname, 'i18n', 'glass-ko.json');
  if (!fs.existsSync(mapPath)) return;
  const map = loadJson(mapPath);
  const settingsPath = path.join(__dirname, 'i18n', 'settings-ko.json');
  const settings = fs.existsSync(settingsPath) ? loadJson(settingsPath) : {};
  const files = [
    path.join(p.app, 'out', 'vs', 'workbench', 'workbench.glass.main.js'),
    path.join(p.app, 'out', 'vs', 'workbench', 'workbench.desktop.main.js'),
  ].filter((file) => fs.existsSync(file));
  if (!files.length) return;
  const extras = [
    ['label:"Search"', 'label:"검색"'],
    ['placeholder:"Search"', 'placeholder:"검색"'],
    ['"aria-label":"Search"', '"aria-label":"검색"'],
    ['title:"Search"', 'title:"검색"'],
    ['No commit scored', '채점된 커밋 없음'],
    ['No commit has been scored yet', '아직 채점된 커밋이 없습니다'],
    ['Tab Stats:', '탭 통계:'],
    ['Agent Stats:', '에이전트 통계:'],
    ['"Importing":"Import"', '"가져오는 중":"가져오기"'],
    ['?"Hide":"Show"', '?"숨기기":"표시"'],
    ['=\'Reset "Don\\u2019t Ask Again" Dialogs\'', '="\'다시 묻지 않기\' 대화 상자 초기화"'],
    ['{docs:"Docs",contact:"Contact"}', '{docs:"문서",contact:"문의"}'],
    ['} submits chat, Enter inserts a newline, and primary actions move to ${', '}로 채팅을 보내고, Enter는 줄 바꿈, 주요 동작 키는 ${'],
    ['`Submit with ${', '`보내기 키: ${'],
    ['"Search settings":`Search settings ${', '"설정 검색":`설정 검색 ${'],
    ['return"Plan, Build, / for skills, @ for context"', 'return"계획, 빌드, /로 스킬, @로 컨텍스트"'],
    ['return"Plan, search, build anything"', 'return"무엇이든 계획, 검색, 빌드"'],
    ['return"Ask, learn, brainstorm"', 'return"질문, 학습, 아이디어 정리"'],
    ['return"Work on explicitly added files (no tools)"', 'return"직접 추가한 파일만 작업 (도구 없음)"'],
    ['return"Ask follow-ups in the worktree"', 'return"워크트리에서 후속 요청"'],
    ['return"Add a follow-up"', 'return"후속 메시지 추가"'],
    ['return"Continue locally"', 'return"로컬에서 계속"'],
    ['return"Reject, suggest, follow up?"', 'return"거절, 제안, 후속 요청?"'],
    ['return"Enter additional context about the issue"', 'return"문제에 대한 추가 설명 입력"'],
  ];
  for (const file of files) {
    let text = fs.readFileSync(file, 'utf8');
    text = translateSettings(translateGlass(text, map), settings);
    for (const [from, to] of extras) text = text.split(from).join(to);
    fs.writeFileSync(file, text);
  }
  updateDesktopChecksum(p);
}
function moltenKoPath(p) {
  return path.join(p.app, 'molten', 'dist', 'renderer', 'i18n-locales', 'ko.json');
}
function applyMoltenKorean(p) {
  const overlayPath = path.join(__dirname, 'i18n', 'molten-ko-overlay.json');
  const koPath = moltenKoPath(p);
  if (!fs.existsSync(overlayPath) || !fs.existsSync(koPath)) return;
  fs.mkdirSync(p.usageBackup, { recursive: true });
  const backup = path.join(p.usageBackup, 'molten-ko.json');
  const current = loadJson(koPath);
  if (!fs.existsSync(backup) || !Object.prototype.hasOwnProperty.call(current, 'New Agent')) {
    if (!Object.prototype.hasOwnProperty.call(current, 'New Agent')) fs.copyFileSync(koPath, backup);
    else if (!fs.existsSync(backup)) fs.copyFileSync(koPath, backup);
  }
  const base = fs.existsSync(backup) ? loadJson(backup) : current;
  const overlay = loadJson(overlayPath);
  const next = Object.assign({}, base, overlay);
  writeText(koPath, JSON.stringify(next), false);
}
function restoreMoltenKorean(p) {
  const backup = path.join(p.usageBackup, 'molten-ko.json');
  const koPath = moltenKoPath(p);
  if (fs.existsSync(backup) && fs.existsSync(path.dirname(koPath))) fs.copyFileSync(backup, koPath);
}
function pathsOf(opt) {
  const app = path.join(opt.root, 'resources', 'app');
  return {
    root: path.resolve(opt.root),
    app,
    product: path.join(app, 'product.json'),
    messages: path.join(app, 'out', 'nls.messages.json'),
    keys: path.join(app, 'out', 'nls.keys.json'),
    extensions: path.join(app, 'extensions'),
    argv: path.join(opt.home, '.cursor', 'argv.json'),
    prefs: path.join(opt.appdata, 'Cursor', 'molten', 'prefs.json'),
    userExtensions: path.join(opt.home, '.cursor', 'extensions'),
    languagepacks: path.join(opt.appdata, 'Cursor', 'languagepacks.json'),
    clp: path.join(opt.appdata, 'Cursor', 'clp'),
    state: path.join(opt.backup, 'state.json'),
    messagesBackup: path.join(opt.backup, 'nls.messages.json'),
    usageBackup: path.join(opt.backup, 'usage'),
  };
}

function readState(file) {
  if (!fs.existsSync(file)) return null;
  return loadJson(file);
}

function writeState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeText(file, JSON.stringify(state, null, 2), false);
}

function loadDict(file) {
  if (!fs.existsSync(file)) return { byEnglish: {}, byKey: {} };
  const data = loadJson(file);
  return { byEnglish: data.byEnglish || {}, byKey: data.byKey || {} };
}

function loadPack(vendor) {
  const file = path.join(vendor, 'translations', 'main.i18n.json');
  if (!fs.existsSync(file)) fail('언어팩이 없습니다: ' + file);
  const data = loadJson(file);
  const pkg = loadJson(path.join(vendor, 'package.json'));
  const extDir = path.join(vendor, 'translations', 'extensions');
  const packIds = new Set(
    fs.readdirSync(extDir)
      .filter((name) => name.endsWith('.i18n.json'))
      .map((name) => name.slice(0, -'.i18n.json'.length))
  );
  return { contents: data.contents || {}, version: pkg.version, publisher: pkg.publisher, name: pkg.name, packIds };
}

function buildReuse(keys, messages, contents) {
  const counters = new Map();
  let index = 0;
  for (const [mod, ks] of keys) {
    const block = contents[mod] || {};
    for (const key of ks) {
      const en = messages[index++];
      if (Object.prototype.hasOwnProperty.call(block, key)) {
        const ko = safeKo(en, block[key]);
        if (ko !== null) {
          if (!counters.has(en)) counters.set(en, new Map());
          const bucket = counters.get(en);
          bucket.set(ko, (bucket.get(ko) || 0) + 1);
        }
      }
    }
  }
  const reuse = new Map();
  for (const [en, bucket] of counters) {
    let best = null;
    let count = -1;
    for (const [ko, n] of bucket) {
      if (n > count) {
        best = ko;
        count = n;
      }
    }
    reuse.set(en, best);
  }
  return reuse;
}

function translateMessages(keys, messages, contents, dict) {
  if (keys.reduce((sum, pair) => sum + pair[1].length, 0) !== messages.length) {
    fail('nls.keys.json과 nls.messages.json 개수가 다릅니다.');
  }
  const reuse = buildReuse(keys, messages, contents);
  const stats = { pack: 0, dict: 0, reuse: 0, english: 0 };
  const out = [];
  let index = 0;
  for (const [mod, ks] of keys) {
    const block = contents[mod] || {};
    for (const key of ks) {
      const en = messages[index++];
      const keyed = dict.byKey[mod + '\n' + key];
      const fromKey = keyed === undefined ? null : safeKo(en, keyed);
      if (fromKey !== null) {
        out.push(fromKey);
        stats.dict++;
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(block, key)) {
        const fromPack = safeKo(en, block[key]);
        if (fromPack !== null) {
          out.push(fromPack);
          stats.pack++;
          continue;
        }
      }
      if (Object.prototype.hasOwnProperty.call(dict.byEnglish, en)) {
        const fromDict = safeKo(en, dict.byEnglish[en]);
        if (fromDict !== null) {
          out.push(fromDict);
          stats.dict++;
          continue;
        }
      }
      if (reuse.has(en)) {
        out.push(reuse.get(en));
        stats.reuse++;
        continue;
      }
      out.push(en);
      stats.english++;
    }
  }
  return { messages: out, stats };
}

function readStringField(text, key) {
  const re = new RegExp(`"${key}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`);
  const match = text.match(re);
  if (!match) return null;
  return JSON.parse('"' + match[1] + '"');
}

function setStringField(text, key, value) {
  const encoded = `"${key}": ${JSON.stringify(value)}`;
  const re = new RegExp(`"${key}"\\s*:\\s*"(?:\\\\.|[^"\\\\])*"`);
  if (re.test(text)) return text.replace(re, encoded);
  const at = text.lastIndexOf('}');
  if (at < 0) fail('JSON 형식이 아닙니다: ' + key);
  const head = text.slice(0, at).replace(/\s*$/, '');
  const comma = head.endsWith('{') ? '' : ',';
  return head + comma + `\n  "${key}": ${JSON.stringify(value)}\n` + text.slice(at);
}

function removeStringField(text, key) {
  let next = text.replace(new RegExp(`,(\\s*)"${key}"\\s*:\\s*"(?:\\\\.|[^"\\\\])*"`), '');
  next = next.replace(new RegExp(`"${key}"\\s*:\\s*"(?:\\\\.|[^"\\\\])*"\\s*,\\s*`), '');
  next = next.replace(new RegExp(`\\n[ \\t]*"${key}"\\s*:\\s*"(?:\\\\.|[^"\\\\])*"\\s*,?`), '');
  return next;
}

function setLocale(text, locale) {
  const encoded = `"locale": ${JSON.stringify(locale)}`;
  if (/"locale"\s*:/.test(text)) {
    return text.replace(/"locale"\s*:\s*"(?:\\.|[^"\\])*"/, encoded);
  }
  const at = text.indexOf('{');
  if (at < 0) return `{\n\t${encoded}\n}\n`;
  return text.slice(0, at + 1) + `\n\t${encoded},` + text.slice(at + 1);
}

function removeLocale(text) {
  let next = text.replace(/\n[ \t]*"locale"\s*:\s*"(?:\\.|[^"\\])*"\s*,?/, '');
  next = next.replace(/"locale"\s*:\s*"(?:\\.|[^"\\])*"\s*,\s*/, '');
  return next;
}

function clearLanguageCache(p) {
  if (fs.existsSync(p.languagepacks)) fs.rmSync(p.languagepacks, { force: true });
  if (fs.existsSync(p.clp)) fs.rmSync(p.clp, { recursive: true, force: true });
}

function installLanguagePack(opt, p, pack, state) {
  fs.mkdirSync(p.userExtensions, { recursive: true });
  const dirName = `${pack.publisher}.${pack.name}-${pack.version}`;
  const dest = path.join(p.userExtensions, dirName);
  const existing = fs.readdirSync(p.userExtensions).filter((name) => name.startsWith(`${pack.publisher}.${pack.name}-`));
  if (existing.length > 0 && !state.installedExtension) {
    console.log('이미 설치된 한글 언어팩을 사용합니다: ' + existing[0]);
    return state;
  }
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(opt.vendor, dest, { recursive: true });
  state.installedExtension = true;
  state.extensionDir = dirName;
  console.log('한글 언어팩 설치: ' + dirName);
  return state;
}

function removeLanguagePack(p, state) {
  if (!state.installedExtension || !state.extensionDir) return;
  fs.rmSync(path.join(p.userExtensions, state.extensionDir), { recursive: true, force: true });
}

function writeExtensionOverlays(p, pack, dict, state) {
  const created = [];
  if (!fs.existsSync(p.extensions)) return created;
  for (const name of fs.readdirSync(p.extensions)) {
    const dir = path.join(p.extensions, name);
    const nlsPath = path.join(dir, 'package.nls.json');
    const pkgPath = path.join(dir, 'package.json');
    if (!fs.existsSync(nlsPath) || !fs.existsSync(pkgPath)) continue;
    const pkg = loadJson(pkgPath);
    const id = `${pkg.publisher}.${pkg.name}`;
    if (pack.packIds.has(id)) continue;
    const nls = loadJson(nlsPath);
    const ko = {};
    let changed = false;
    for (const [key, en] of Object.entries(nls)) {
      const translated = safeKo(en, dict.byEnglish[en]);
      ko[key] = translated === null ? en : translated;
      if (ko[key] !== en) changed = true;
    }
    if (!changed) continue;
    const rel = path.join('extensions', name, 'package.nls.ko.json');
    writeText(path.join(p.app, rel), JSON.stringify(ko, null, 2), false);
    created.push(rel.replace(/\\/g, '/'));
  }
  state.createdNlsKo = created;
  return created;
}

function removeExtensionOverlays(p, state) {
  for (const rel of state.createdNlsKo || []) {
    fs.rmSync(path.join(p.app, rel), { force: true });
  }
}

function looksTranslated(messages) {
  const texts = messages.filter((text) => typeof text === 'string');
  return texts.length > 0 && texts.filter((text) => /[가-힣]/.test(text)).length / texts.length > 0.1;
}

function hasUsageBar(file) {
  return fs.existsSync(file) && fs.readFileSync(file).includes('__grokUsageBarInstalled');
}

// 이미 패치된 파일은 영어 원본 백업이 있어야만 다시 만들 수 있다.
// 백업이 없거나 다른 버전의 것이면, 패치본을 원본으로 저장하거나 남의 파일로 덮어쓰기 전에 멈춘다.
function assertOriginals(p, state, version, messages, backupIsOriginal) {
  const sameVersion = Boolean(state) && (!state.productVersion || state.productVersion === version);
  const messagesOk = !looksTranslated(messages) || (sameVersion && backupIsOriginal);
  const bundlesOk = usageTargets(p).every((target) => !hasUsageBar(target.file)
    || (sameVersion && fs.existsSync(target.backup) && !hasUsageBar(target.backup)));
  if (messagesOk && bundlesOk) return;
  fail([
    '이미 한글 패치가 적용된 Cursor인데, 이 폴더에는 맞는 영어 원본 백업이 없습니다. 아무것도 바꾸지 않고 멈췄습니다.',
    '',
    '해결 방법 (둘 중 하나):',
    '  1. 처음 패치할 때 쓴 폴더가 있으면, 새 파일을 그 폴더에 덮어쓴 뒤 거기서 실행하세요.',
    '     (02_유지보수\\backup 폴더는 그 PC의 것을 그대로 두세요.)',
    '  2. 그 폴더가 없으면, Cursor를 같은 위치에 다시 설치한 뒤 이 폴더의 backup 폴더를 지우고 실행하세요.',
  ].join('\n'));
}

function apply(opt) {
  if (!opt.allowRunning && cursorRunning()) {
    fail('Cursor가 실행 중입니다. 트레이까지 종료한 뒤 다시 실행하세요.');
  }
  const p = pathsOf(opt);
  for (const file of [p.product, p.messages, p.keys]) {
    if (!fs.existsSync(file)) fail('Cursor 설치를 찾지 못했습니다: ' + file);
  }
  const product = loadJson(p.product);
  const dict = loadDict(opt.dict);
  const pack = loadPack(opt.vendor);
  let state = readState(p.state);
  if (state && path.resolve(state.installRoot) !== p.root) {
    fail('백업이 다른 설치 경로입니다: ' + state.installRoot);
  }

  const current = readText(p.messages);
  const currentSha = sha256(current.buf);
  const currentMessages = JSON.parse(current.buf.toString('utf8').replace(/^\uFEFF/, ''));
  const backupSha = fs.existsSync(p.messagesBackup) ? sha256(fs.readFileSync(p.messagesBackup)) : null;
  const backupIsOriginal = Boolean(state && state.originalSha) && backupSha === state.originalSha;
  assertOriginals(p, state, product.version, currentMessages, backupIsOriginal);
  if (!state) {
    state = {
      installRoot: path.resolve(opt.root),
      prefsLanguageBefore: null,
      prefsHadLanguage: false,
      argvCreated: false,
      argvLocaleBefore: null,
      argvHadLocale: false,
      installedExtension: false,
      createdNlsKo: [],
    };
    if (fs.existsSync(p.prefs)) {
      const prefs = readText(p.prefs);
      const language = readStringField(prefs.text, 'language');
      state.prefsHadLanguage = language !== null;
      state.prefsLanguageBefore = language;
    }
    if (fs.existsSync(p.argv)) {
      const argvFile = readText(p.argv);
      const locale = readStringField(argvFile.text, 'locale');
      state.argvHadLocale = locale !== null;
      state.argvLocaleBefore = locale;
    } else {
      state.argvCreated = true;
    }
  }

  fs.mkdirSync(opt.backup, { recursive: true });
  let englishBuf;
  if (backupIsOriginal && (currentSha === state.originalSha || looksTranslated(currentMessages))) {
    englishBuf = fs.readFileSync(p.messagesBackup);
  } else {
    fs.copyFileSync(p.messages, p.messagesBackup);
    englishBuf = current.buf;
    state.originalSha = currentSha;
    writeState(p.state, state);
  }

  const english = JSON.parse(englishBuf.toString('utf8').replace(/^\uFEFF/, ''));
  const keys = loadJson(p.keys);
  const translated = translateMessages(keys, english, pack.contents, dict);
  const body = Buffer.from(JSON.stringify(translated.messages), 'utf8');
  // 중간에 끊겨도 다음 실행이 백업을 알아보도록 먼저 기록한다. pending은 끝까지 마치면 지운다.
  state.productVersion = product.version;
  state.patchedSha = sha256(body);
  state.stats = translated.stats;
  state.pending = true;
  writeState(p.state, state);
  writeAtomic(p.messages, body);

  if (fs.existsSync(p.prefs)) {
    const prefs = readText(p.prefs);
    writeText(p.prefs, setStringField(prefs.text, 'language', 'ko'), prefs.bom);
  } else {
    fs.mkdirSync(path.dirname(p.prefs), { recursive: true });
    writeText(p.prefs, '{\n  "language": "ko"\n}\n', false);
    state.prefsCreated = true;
  }

  if (fs.existsSync(p.argv)) {
    const argvFile = readText(p.argv);
    writeText(p.argv, setLocale(argvFile.text, 'ko'), argvFile.bom);
  } else {
    fs.mkdirSync(path.dirname(p.argv), { recursive: true });
    writeText(p.argv, '{\n\t"locale": "ko"\n}\n', false);
    state.argvCreated = true;
  }

  if (fs.existsSync(p.product) && !fs.existsSync(path.join(p.usageBackup, "product.json"))) {
    fs.mkdirSync(p.usageBackup, { recursive: true });
    fs.copyFileSync(p.product, path.join(p.usageBackup, "product.json"));
  }
  applyUsageBar(p);
  applyGlassKorean(p);
  applyMoltenKorean(p);
  installLanguagePack(opt, p, pack, state);
  writeExtensionOverlays(p, pack, dict, state);
  clearLanguageCache(p);
  delete state.pending;
  writeState(p.state, state);

  const s = translated.stats;
  console.log(`Cursor ${product.version} 한글 패치를 적용했습니다.`);
  console.log(`워크벤치 문장 ${s.pack + s.dict + s.reuse + s.english}개: 언어팩 ${s.pack}, 사전 ${s.dict}, 동일문장 ${s.reuse}, 영어 유지 ${s.english}`);
  console.log('Grok Build 언어를 한국어로 바꿨습니다. 상단에 플랜, 사용량, 초기화 시각을 표시합니다. Cursor를 다시 실행하세요.');
}

// 로그온 시 예약 작업이 호출: Cursor 업데이트로 패치가 풀렸을 때만 다시 적용한다.
function autoApply(opt) {
  const p = pathsOf(opt);
  const state = readState(p.state);
  if (!state) { console.log('적용 기록이 없어 자동 재적용을 건너뜁니다.'); return; }
  if (cursorRunning()) { console.log('Cursor가 실행 중이라 자동 재적용을 건너뜁니다.'); return; }
  const product = loadJson(p.product);
  const currentSha = fs.existsSync(p.messages) ? sha256(fs.readFileSync(p.messages)) : '';
  if (!state.pending && currentSha === state.patchedSha && product.version === state.productVersion) {
    console.log('패치가 그대로 유지되어 있습니다. 변경 없음.');
    return;
  }
  console.log('Cursor 업데이트를 감지했습니다. 한글 패치를 다시 적용합니다.');
  apply(opt);
}

function restore(opt) {
  if (!opt.allowRunning && cursorRunning()) {
    fail('Cursor가 실행 중입니다. 트레이까지 종료한 뒤 다시 실행하세요.');
  }
  const p = pathsOf(opt);
  const state = readState(p.state);
  if (!state) fail('적용된 패치 기록이 없습니다.');
  if (path.resolve(state.installRoot) !== path.resolve(opt.root)) {
    fail('백업이 다른 설치 경로입니다: ' + state.installRoot);
  }
  if (fs.existsSync(p.messages) && state.patchedSha) {
    const currentSha = sha256(fs.readFileSync(p.messages));
    if (currentSha === state.patchedSha && fs.existsSync(p.messagesBackup)) {
      fs.copyFileSync(p.messagesBackup, p.messages);
    } else if (currentSha !== state.originalSha) {
      console.log('nls.messages.json이 패치 이후 바뀌었습니다. 그 파일은 되돌리지 않습니다.');
    }
  }
  restoreUsageBar(p);
  restoreMoltenKorean(p);
  removeExtensionOverlays(p, state);
  if (fs.existsSync(p.prefs)) {
    const prefs = readText(p.prefs);
    let text = prefs.text;
    if (state.prefsCreated) {
      fs.rmSync(p.prefs, { force: true });
    } else if (state.prefsHadLanguage) {
      text = setStringField(text, 'language', state.prefsLanguageBefore);
      writeText(p.prefs, text, prefs.bom);
    } else {
      writeText(p.prefs, removeStringField(text, 'language'), prefs.bom);
    }
  }
  if (state.argvCreated) {
    fs.rmSync(p.argv, { force: true });
  } else if (fs.existsSync(p.argv)) {
    const argvFile = readText(p.argv);
    const text = state.argvHadLocale
      ? setLocale(argvFile.text, state.argvLocaleBefore)
      : removeLocale(argvFile.text);
    writeText(p.argv, text, argvFile.bom);
  }
  removeLanguagePack(p, state);
  clearLanguageCache(p);
  fs.rmSync(p.state, { force: true });
  console.log('영문 원본으로 되돌렸습니다. Cursor를 다시 실행하세요.');
}

function report(opt) {
  const p = pathsOf(opt);
  if (!fs.existsSync(p.messages)) fail('Cursor 설치를 찾지 못했습니다: ' + p.messages);
  const product = loadJson(p.product);
  const dict = loadDict(opt.dict);
  const pack = loadPack(opt.vendor);
  const state = readState(p.state);
  const englishBuf = state && state.patchedSha && sha256(fs.readFileSync(p.messages)) === state.patchedSha
    ? fs.readFileSync(p.messagesBackup)
    : fs.readFileSync(p.messages);
  const english = JSON.parse(englishBuf.toString('utf8').replace(/^\uFEFF/, ''));
  const translated = translateMessages(loadJson(p.keys), english, pack.contents, dict);
  const s = translated.stats;
  let language = '(파일 없음)';
  if (fs.existsSync(p.prefs)) language = readStringField(readText(p.prefs).text, 'language') || 'system';
  let locale = '(파일 없음)';
  if (fs.existsSync(p.argv)) locale = readStringField(readText(p.argv).text, 'locale') || '(설정 없음)';
  console.log(`Cursor ${product.version}`);
  console.log(`Grok Build 언어: ${language}`);
  console.log(`워크벤치 locale: ${locale}`);
  console.log(`문장: 언어팩 ${s.pack}, 사전 ${s.dict}, 동일문장 ${s.reuse}, 영어 유지 ${s.english}`);
  console.log(state ? '패치 기록 있음' : '패치 기록 없음');
}

// 이미 패치된 설치본을 임시 폴더에서 재현해, 막아야 할 때 막고 파일을 건드리지 않는지 확인한다.
function checkGuards(opt, messages) {
  const p = pathsOf(opt);
  const mustStop = (label, options) => {
    const before = sha256(fs.readFileSync(p.messages));
    let stopped = false;
    try { apply(options); } catch (error) { stopped = error.message.startsWith('이미 한글 패치가 적용된'); }
    process.exitCode = 0;
    if (!stopped) fail(label + ': 멈춰야 합니다.');
    if (sha256(fs.readFileSync(p.messages)) !== before) fail(label + ': 파일이 바뀌었습니다.');
  };
  const fresh = Object.assign({}, opt, { backup: opt.backup + '-fresh' });
  mustStop('백업 없는 새 폴더', fresh);
  if (fs.existsSync(fresh.backup)) fail('막았는데 백업 폴더를 만들었습니다.');

  const state = readState(p.state);
  writeState(p.state, Object.assign({}, state, { productVersion: '1.0.0' }));
  mustStop('다른 버전의 백업', opt);
  writeState(p.state, state);

  const bundle = usageTargets(p)[0];
  fs.mkdirSync(path.dirname(bundle.file), { recursive: true });
  fs.writeFileSync(bundle.file, '/* __grokUsageBarInstalled */');
  mustStop('사용량 바 원본 없음', opt);
  fs.rmSync(bundle.file, { force: true });

  writeState(p.state, Object.assign({}, state, { pending: true, patchedSha: 'interrupted' }));
  apply(opt);
  if (JSON.stringify(loadJson(p.messages)) !== JSON.stringify(messages)) fail('중단 후 재적용 결과가 다릅니다.');
}

function selfCheck() {
  const shown = translateSettings('label:"Open",id:"Open",children:"Openx"', { Open: '열기' });
  if (shown !== 'label:"열기",id:"Open",children:"Openx"') fail('설정 번역 실패: ' + shown);
  const root = fs.mkdtempSync(path.join(require('os').tmpdir(), 'cursor-ko-'));
  const home = path.join(root, 'home');
  const appdata = path.join(root, 'appdata');
  const vendor = path.join(root, 'vendor');
  const backup = path.join(root, 'backup');
  const dict = path.join(root, 'cursor-ko.json');
  const app = path.join(root, 'install', 'resources', 'app');
  fs.mkdirSync(path.join(app, 'out'), { recursive: true });
  fs.mkdirSync(path.join(app, 'extensions', 'cursor-always-local'), { recursive: true });
  fs.mkdirSync(path.join(vendor, 'translations', 'extensions'), { recursive: true });
  fs.mkdirSync(path.join(home, '.cursor'), { recursive: true });
  fs.mkdirSync(path.join(appdata, 'Cursor', 'molten'), { recursive: true });
  writeText(path.join(app, 'product.json'), JSON.stringify({ version: '9.9.9' }), false);
  writeText(path.join(app, 'out', 'nls.keys.json'), JSON.stringify([['mod/a', ['k1', 'k2', 'k3']]]), false);
  const original = ['Hello {0}', 'Save', 'Only English'];
  writeText(path.join(app, 'out', 'nls.messages.json'), JSON.stringify(original), false);
  writeText(path.join(app, 'extensions', 'cursor-always-local', 'package.json'), JSON.stringify({ publisher: 'anysphere', name: 'cursor-always-local' }), false);
  writeText(path.join(app, 'extensions', 'cursor-always-local', 'package.nls.json'), JSON.stringify({ displayName: 'Save' }), false);
  writeText(path.join(vendor, 'package.json'), JSON.stringify({ publisher: 'MS-CEINTL', name: 'vscode-language-pack-ko', version: '1.2.3' }), false);
  writeText(path.join(vendor, 'translations', 'main.i18n.json'), JSON.stringify({ contents: { 'mod/a': { k1: '안녕 {0}', k2: '저장하면안됨 {9}' } } }), false);
  writeText(path.join(vendor, 'translations', 'extensions', 'vscode.git.i18n.json'), '{}', false);
  writeText(dict, JSON.stringify({ byEnglish: { Save: '저장', 'Only English': '영어만' } }), false);
  writeText(path.join(appdata, 'Cursor', 'molten', 'prefs.json'), '{\n  "zoom": 1\n}\n', false);
  writeText(path.join(home, '.cursor', 'argv.json'), '// keep\n{\n\t"enable-crash-reporter": true\n}\n', false);

  const opt = {
    root: path.join(root, 'install'),
    home,
    appdata,
    vendor,
    dict,
    backup,
    allowRunning: true,
  };
  if (safeKo('Hello {0}', '안녕') !== null) fail('자리표시자 검사가 실패해야 합니다.');
  if (safeKo('A $(icon)', '가') !== null) fail('아이콘 검사가 실패해야 합니다.');
  apply(opt);
  const messages = loadJson(pathsOf(opt).messages);
  if (JSON.stringify(messages) !== JSON.stringify(['안녕 {0}', '저장', '영어만'])) {
    fail('번역 결과가 다릅니다: ' + JSON.stringify(messages));
  }
  const prefs = readText(pathsOf(opt).prefs).text;
  if (readStringField(prefs, 'language') !== 'ko' || !prefs.includes('"zoom": 1')) fail('설정 병합 실패');
  const argvText = readText(pathsOf(opt).argv).text;
  if (readStringField(argvText, 'locale') !== 'ko' || !argvText.includes('// keep')) fail('argv 병합 실패');
  if (!fs.existsSync(path.join(app, 'extensions', 'cursor-always-local', 'package.nls.ko.json'))) fail('확장 한글 파일 없음');
  apply(opt);
  if (JSON.stringify(loadJson(pathsOf(opt).messages)) !== JSON.stringify(messages)) fail('재적용 결과가 달라졌습니다.');
  checkGuards(opt, messages);
  restore(opt);
  if (JSON.stringify(loadJson(pathsOf(opt).messages)) !== JSON.stringify(original)) fail('복원 실패');
  const prefsAfter = readText(pathsOf(opt).prefs).text;
  if (prefsAfter.includes('language') || !prefsAfter.includes('"zoom": 1')) fail('설정 복원 실패: ' + prefsAfter);
  const argvAfter = readText(pathsOf(opt).argv).text;
  if (argvAfter.includes('locale') || !argvAfter.includes('// keep')) fail('argv 복원 실패: ' + argvAfter);
  if (fs.existsSync(path.join(home, '.cursor', 'extensions', 'MS-CEINTL.vscode-language-pack-ko-1.2.3'))) fail('언어팩 폴더가 남았습니다.');
  if (fs.existsSync(path.join(app, 'extensions', 'cursor-always-local', 'package.nls.ko.json'))) fail('확장 한글 파일이 남았습니다.');
  fs.rmSync(root, { recursive: true, force: true });
  console.log('self-check ok');
}

function help() {
  console.log('사용: node patch.js apply | auto | restore | report | self-check');
}

function main() {
  const opt = parseArgs(process.argv);
  try {
    if (opt.cmd === 'apply') apply(opt);
    else if (opt.cmd === 'auto') autoApply(opt);
    else if (opt.cmd === 'restore') restore(opt);
    else if (opt.cmd === 'report') report(opt);
    else if (opt.cmd === 'self-check') selfCheck();
    else help();
  } catch (error) {
    if (!process.exitCode) process.exitCode = 1;
    if (process.env.CURSOR_KO_DEBUG) console.error(error.stack);
    else if (error.message) console.error(error.message);
    if (error && (error.code === 'EPERM' || error.code === 'EACCES')) {
      console.error('\n[안내] Cursor 설치 폴더(out)에 쓰기가 차단되었습니다. Cursor를 완전히 종료하고,');
      console.error('V3(안랩) 등 백신의 실시간 보호/행위 차단을 잠시 끄거나 Cursor 설치 폴더를 예외 등록한 뒤 다시 실행하세요.');
    }
  }
}

if (require.main === module) main();

module.exports = { translateGlass, patchUsageBundle, safeKo, translateMessages, setStringField, removeStringField, setLocale, removeLocale };
