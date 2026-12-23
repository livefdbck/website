// 사이트에서 바로 고치기 (편집 모드)
// - 로그인(GitHub 토큰)한 브라우저에서만 동작합니다. 방문자에게는 불러오지도 않아요.
// - [data-src][data-field] 가 달린 글자·사진을 화면에서 바로 고치고, '저장'을 누르면
//   GitHub 저장소의 원본 파일(content/…)을 고쳐 커밋합니다. 1~2분 뒤 사이트에 반영돼요.
import { parseDocument, isCollection } from 'yaml';
import TurndownService from 'turndown';
import { marked } from 'marked';

const REPO = 'livefdbck/website';
const BRANCH = 'main';
const API = `https://api.github.com/repos/${REPO}`;
const TOKEN_KEY = 'site-editor-token';
const ADMIN = import.meta.env.BASE_URL.replace(/\/$/, '') + '/admin/';
const lang = (document.documentElement.lang === 'ko' ? 'ko' : 'en') as 'ko' | 'en';

export function savedToken(): string | null {
  const own = localStorage.getItem(TOKEN_KEY);
  if (own) return own;
  try {
    const sv = JSON.parse(localStorage.getItem('sveltia-cms.user') ?? 'null');
    if (sv?.token) return sv.token;
  } catch {}
  return null;
}

// ───────── GitHub ─────────
const b64encode = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const b64decodeText = (b64: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\n/g, '')), (c) => c.charCodeAt(0)));

async function gh(token: string, path: string, init: RequestInit = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', ...(init.headers ?? {}) },
    cache: 'no-store',
  });
  if (!res.ok) throw Object.assign(new Error(`GitHub ${res.status}`), { status: res.status, body: await res.text() });
  return res.json();
}
const encPath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

async function getFile(token: string, path: string) {
  const j = await gh(token, `/contents/${encPath(path)}?ref=${BRANCH}`);
  return { sha: j.sha as string, text: b64decodeText(j.content) };
}
async function putFile(token: string, path: string, contentB64: string, message: string, sha?: string) {
  return gh(token, `/contents/${encPath(path)}`, {
    method: 'PUT',
    body: JSON.stringify({ message, content: contentB64, branch: BRANCH, ...(sha ? { sha } : {}) }),
  });
}

// ───────── 고친 내용 모으기 ─────────
type Path = (string | number)[];
type Op =
  | { t: 'set'; path: Path; value: unknown }
  | { t: 'move'; arr: Path; from: number; to: number }
  | { t: 'del'; arr: Path; index: number }
  | { t: 'ins'; arr: Path; index: number; value: unknown };
const ops = new Map<string, Op[]>(); // 파일 → 바꿀 것들 (순서대로)
const DESIGN = 'content/pages/design.md';

const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', emDelimiter: '*' });
td.keep(['span', 'font', 'u', 'mark'] as any); // 색을 입힌 글자 등은 그대로 남김

function fieldPath(el: HTMLElement): Path {
  const parts: Path = el.dataset.field!.split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p));
  if (el.dataset.bi) parts.push(el.dataset.lang ?? lang); // 다른 언어 칸은 data-lang 으로
  return parts;
}
function valueOf(el: HTMLElement) {
  if (el.dataset.kind === 'md') return td.turndown(el.innerHTML).trim() + '\n';
  if (el.dataset.kind === 'number') {
    const n = parseInt((el.innerText ?? '').replace(/[^0-9-]/g, ''), 10);
    return Number.isFinite(n) ? n : null;
  }
  return (el.innerText ?? '').replace(/\s*\n\s*/g, ' ').trim();
}
function setValue(src: string, path: Path, value: unknown) {
  const list = ops.get(src) ?? [];
  const key = path.join('.');
  const i = list.findIndex((o) => o.t === 'set' && o.path.join('.') === key);
  if (i >= 0) list.splice(i, 1);
  list.push({ t: 'set', path, value });
  ops.set(src, list);
  refresh();
}
function mark(el: HTMLElement) {
  setValue(el.dataset.src!, fieldPath(el), valueOf(el));
  syncBlockText(el);
  el.classList.add('ed-dirty');
}
const count = () => [...ops.values()].reduce((n, l) => n + l.length, 0);

/** 비어 있는 칸을 지울 때, 위 칸(예: dimensions)이 아예 없으면 그냥 넘어가요. 지우고 나서 빈 묶음이 남으면 그것도 지워요. */
function safeDelete(doc: any, path: Path) {
  for (let n = 1; n < path.length; n++) {
    const parent = doc.getIn(path.slice(0, n), true);
    if (!parent || !isCollection(parent)) return;
  }
  doc.deleteIn(path);
  for (let n = path.length - 1; n > 0; n--) {
    const parent: any = doc.getIn(path.slice(0, n), true);
    if (isCollection(parent) && parent.items.length === 0 && typeof path[n - 1] === 'string') doc.deleteIn(path.slice(0, n));
    else break;
  }
}
/** 값 쓰기: 위 칸이 글자 하나(예: dimensions: 가변크기)로 되어 있으면 묶음으로 바꿔서 써요 */
function safeSet(doc: any, path: Path, value: unknown) {
  for (let n = 1; n < path.length; n++) {
    const parent = doc.getIn(path.slice(0, n), true);
    if (parent != null && !isCollection(parent)) {
      const old = String((parent as any).value ?? '').trim();
      const keep = old ? { [/[가-힣]/.test(old) ? 'ko' : 'en']: old } : {};
      doc.setIn(path.slice(0, n), doc.createNode(keep));
      break;
    }
  }
  doc.setIn(path, value);
}
async function saveAll(token: string): Promise<boolean> {
  if (!count()) return true;
  status('저장하는 중…');
  try {
    for (const [src, list] of ops) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const { sha, text } = await getFile(token, src);
          const m = text.match(/^---\n([\s\S]*?)\n?---\n?([\s\S]*)$/);
          if (!m) throw new Error(`${src}: 머리말(---)을 찾을 수 없어요`);
          const doc = parseDocument(m[1]);
          for (const o of list) {
            if (o.t === 'set') {
              if (o.value === '' || o.value === '\n' || o.value === null) safeDelete(doc, o.path);
              else safeSet(doc, o.path, o.value);
            } else {
              const seq: any = doc.getIn(o.arr, true);
              if (!seq?.items) continue;
              if (o.t === 'del') seq.items.splice(o.index, 1);
              else if (o.t === 'ins') seq.items.splice(o.index, 0, doc.createNode(o.value));
              else {
                const [item] = seq.items.splice(o.from, 1);
                seq.items.splice(o.to, 0, item);
              }
            }
          }
          const out = `---\n${doc.toString({ lineWidth: 0 })}---\n${m[2]}`;
          await putFile(token, src, b64encode(new TextEncoder().encode(out)), `사이트에서 수정: ${src}`, sha);
          break;
        } catch (e: any) {
          if (e.status === 409 && attempt === 0) continue; // 그사이 다른 저장이 있었으면 한 번 더
          throw e;
        }
      }
    }
    ops.clear();
    clearHistory();
    document.querySelectorAll('.ed-dirty').forEach((el) => el.classList.remove('ed-dirty'));
    refresh();
    status('저장했어요. 1~2분 뒤 사이트에 반영돼요.', 6000);
    return true;
  } catch (e: any) {
    console.error(e);
    status(e.status === 401 ? '로그인이 만료됐어요. 다시 로그인해 주세요.' : `저장하지 못했어요 (${e.message}).`, 8000);
    return false;
  }
}
/** 순서 바꾸기·지우기처럼 번호가 바뀌는 일은 바로 저장해요 (뒤섞이지 않게). */
async function structural(token: string, src: string, op: Op) {
  ops.set(src, [...(ops.get(src) ?? []), op]);
  return saveAll(token);
}
/** 사진 번호가 바뀐 뒤 화면 속 표시를 맞춰요. */
function renumber(src: string, map: (i: number) => number) {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-src="${src}"][data-field^="images."]`)) {
    el.dataset.field = el.dataset.field!.replace(/^images\.(\d+)/, (_, n) => `images.${map(Number(n))}`);
  }
  for (const f of document.querySelectorAll<HTMLElement>(`figure[data-img-src="${src}"]`)) {
    if (!f.dataset.imgBase?.startsWith('images.')) continue;
    const n = map(Number(f.dataset.img));
    f.dataset.img = String(n);
    f.dataset.imgBase = `images.${n}`;
  }
}

// ───────── 사진 ─────────
async function toWebp(file: File, max = 2000, quality = 0.85): Promise<Uint8Array> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/webp', quality));
  return new Uint8Array(await blob.arrayBuffer());
}
const pickFiles = () =>
  new Promise<File[]>((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true });
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.click();
  });
const pickFile = () =>
  new Promise<File | null>((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
async function uploadImage(token: string, mdPath: string, file: File, sub?: string) {
  const dir = mdPath.replace(/\/[^/]+$/, '') + (sub ? `/${sub}` : '');
  const base = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'image';
  const name = `${base}-${Date.now().toString(36)}.webp`;
  status('사진을 줄여서 올리는 중…');
  const bytes = await toWebp(file);
  await putFile(token, `${dir}/${name}`, b64encode(bytes), `사진 올림: ${dir}/${name}`);
  return { name, preview: URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/webp' })) };
}

// ───────── 되돌리기 (⌘Z / ⌘⇧Z) ─────────
// 저장하기 전까지의 바꾼 것을 되돌려요. 저장하면 기록이 비워져요.
type Item = { el: HTMLElement; style: string | null; pair?: string | null; w?: string | null; al?: string | null; gap?: string | null; html?: string };
type Snap = { ops: string; items: Item[]; root?: string | null; after?: () => void };
const undoStack: Snap[] = [];
const redoStack: Snap[] = [];
const opsJson = () => JSON.stringify([...ops.entries()]);
function snapshot(els: Iterable<HTMLElement>, o: { html?: boolean; root?: boolean; after?: () => void } = {}): Snap {
  return {
    ops: opsJson(),
    items: [...els].map((el) => ({
      el,
      style: el.getAttribute('style'),
      pair: el.matches('figure') ? el.getAttribute('data-pair') : undefined,
      w: el.matches('figure') ? el.getAttribute('data-w') : undefined,
      al: el.matches('figure') ? el.getAttribute('data-al') : undefined,
      gap: el.matches('figure') ? el.getAttribute('data-gap') : undefined,
      html: o.html ? el.innerHTML : undefined,
    })),
    root: o.root ? document.documentElement.getAttribute('style') : undefined,
    after: o.after,
  };
}
function applySnap(s: Snap) {
  ops.clear();
  for (const [k, v] of JSON.parse(s.ops)) ops.set(k, v);
  for (const it of s.items) {
    it.style == null ? it.el.removeAttribute('style') : it.el.setAttribute('style', it.style);
    for (const [k, v] of [['data-pair', it.pair], ['data-w', it.w], ['data-al', it.al], ['data-gap', it.gap]] as const) {
      if (v !== undefined) v == null ? it.el.removeAttribute(k) : it.el.setAttribute(k, v);
    }
    if (it.html !== undefined) it.el.innerHTML = it.html;
  }
  if (s.root !== undefined) s.root == null ? document.documentElement.removeAttribute('style') : document.documentElement.setAttribute('style', s.root);
  s.after?.();
  refresh();
}
let lastRecord = { key: '', time: 0 };
/** 바꾸기 직전에 불러요. 같은 것을 연달아 바꾸면(색 고르기 등) 한 번으로 묶어요. */
function record(els: Iterable<HTMLElement>, o: { html?: boolean; root?: boolean; after?: () => void; key?: string } = {}) {
  const now = Date.now();
  if (o.key && o.key === lastRecord.key && now - lastRecord.time < 1200) {
    lastRecord.time = now;
    return;
  }
  lastRecord = { key: o.key ?? '', time: now };
  undoStack.push(snapshot(els, o));
  if (undoStack.length > 200) undoStack.shift();
  redoStack.length = 0;
}
function undoRedo(redo: boolean) {
  endBurst();
  const from = redo ? redoStack : undoStack;
  const to = redo ? undoStack : redoStack;
  const s = from.pop();
  if (!s) return status(redo ? '다시 할 것이 없어요.' : '되돌릴 것이 없어요.', 2500);
  to.push(snapshot(s.items.map((i) => i.el), { html: s.items.some((i) => i.html !== undefined), root: s.root !== undefined, after: s.after }));
  applySnap(s);
  lastRecord = { key: '', time: 0 };
}
// 글자 입력은 잠깐 멈출 때마다 한 묶음으로 기록
let burstEl: HTMLElement | null = null;
let burstTimer = 0;
let stable: Snap | null = null;
function textFocus(el: HTMLElement) {
  endBurst();
  stable = snapshot([el], { html: true });
}
function textInput(el: HTMLElement) {
  if (burstEl !== el) {
    endBurst();
    if (stable && stable.items[0]?.el === el) undoStack.push(stable);
    else undoStack.push(snapshot([el], { html: true }));
    redoStack.length = 0;
    burstEl = el;
  }
  clearTimeout(burstTimer);
  burstTimer = window.setTimeout(endBurst, 800);
}
function endBurst() {
  clearTimeout(burstTimer);
  if (burstEl) stable = snapshot([burstEl], { html: true });
  burstEl = null;
}
function clearHistory() {
  undoStack.length = 0;
  redoStack.length = 0;
  stable = null;
}

// ───────── 화면 ─────────
let bar: HTMLDivElement;
let statusTimer = 0;
function status(msg: string, ms = 0) {
  const s = bar.querySelector<HTMLElement>('.ed-status')!;
  s.textContent = msg;
  clearTimeout(statusTimer);
  if (ms) statusTimer = window.setTimeout(() => (s.textContent = ''), ms);
}
function refresh() {
  const n = count();
  const btn = bar.querySelector<HTMLButtonElement>('.ed-save')!;
  btn.disabled = n === 0;
  btn.textContent = n ? `저장 (${n})` : '저장';
}
const h = (html: string) => {
  const d = document.createElement('div');
  d.innerHTML = html.trim();
  return d.firstElementChild as HTMLElement;
};
function blockLink(e: Event) {
  if (document.body.classList.contains('editing')) e.preventDefault();
}

// ───── 글자 꾸미기 상자 ─────
let panel: HTMLElement;
let target: HTMLElement | null = null;
// 머리글처럼 data-scope 가 있는 곳은 본문과 따로 꾸며요
const styleKey = (el: HTMLElement) => `${el.dataset.src}#${el.dataset.field}${el.dataset.scope ? '@' + el.dataset.scope : ''}`;
function sameEls(el: HTMLElement) {
  const scope = el.dataset.scope ? `[data-scope="${el.dataset.scope}"]` : ':not([data-scope])';
  return document.querySelectorAll<HTMLElement>(`[data-src="${el.dataset.src}"][data-field="${el.dataset.field}"]${scope}`);
}
function setStyle(prop: string, value: unknown, css: Record<string, string>) {
  if (!target) return;
  record(sameEls(target), { key: `style:${styleKey(target)}:${prop}` });
  for (const el of sameEls(target)) Object.assign(el.style, css);
  setValue(DESIGN, ['elements', styleKey(target), prop], value);
}
const rgbToHex = (c: string, fallback = '#111111') => {
  c = c.trim();
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  if (/^#[0-9a-f]{3}$/i.test(c)) return '#' + [...c.slice(1)].map((x) => x + x).join('');
  const m = c.match(/[\d.]+/g);
  if (!m || (m.length > 3 && Number(m[3]) === 0)) return fallback;
  return '#' + m.slice(0, 3).map((n) => Math.round(Number(n)).toString(16).padStart(2, '0')).join('');
};
function buildPanel() {
  panel = h(`
    <div class="ed-panel" hidden>
      <div class="ed-row"><b>글자</b>
        <button data-a="size-">A−</button><input type="number" class="ed-size" min="8" max="120" title="크기(px)"><button data-a="size+">A+</button>
        <input type="color" class="ed-color" title="글자색">
        <button data-a="bold" title="굵게"><b>B</b></button>
        <button data-a="italic" title="기울임"><i>I</i></button>
        <button data-a="left" title="왼쪽">⟸</button><button data-a="center" title="가운데">≡</button><button data-a="right" title="오른쪽">⟹</button>
        <select class="ed-font" title="글꼴"><option value="">글꼴</option><option value="sans">고딕</option><option value="serif">명조</option><option value="mono">고정폭</option></select>
        <button data-a="reset" title="이 글자의 꾸밈 지우기">초기화</button>
      </div>
      <div class="ed-row ed-sel"><b>고른 글자만</b>
        <button data-s="bold"><b>B</b></button><button data-s="italic"><i>I</i></button><button data-s="underline"><u>U</u></button>
        <input type="color" class="ed-selcolor" title="고른 글자 색">
        <button data-s="link">링크</button><button data-s="removeFormat">지우기</button>
      </div>
    </div>`);
  document.body.append(panel);
  panel.addEventListener('mousedown', (e) => {
    // 상자를 눌러도 글자 선택이 풀리지 않게 (입력칸 제외)
    if (!(e.target as HTMLElement).matches('input, select')) e.preventDefault();
  });
  panel.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((b) => {
    b.onclick = () => {
      if (!target) return;
      const cs = getComputedStyle(target);
      const size = parseFloat(cs.fontSize);
      switch (b.dataset.a) {
        case 'size-': case 'size+': {
          const v = Math.max(8, Math.round(size + (b.dataset.a === 'size+' ? 2 : -2)));
          setStyle('size', v, { fontSize: v + 'px' });
          break;
        }
        case 'bold': {
          const bold = Number(cs.fontWeight) >= 600;
          setStyle('weight', bold ? 'normal' : 'bold', { fontWeight: bold ? '400' : '700' });
          break;
        }
        case 'italic': {
          const it = cs.fontStyle === 'italic';
          setStyle('italic', !it, { fontStyle: it ? 'normal' : 'italic' });
          break;
        }
        case 'left': case 'center': case 'right':
          setStyle('align', b.dataset.a, { textAlign: b.dataset.a! });
          break;
        case 'reset':
          record(sameEls(target));
          for (const el of sameEls(target)) el.removeAttribute('style');
          setValue(DESIGN, ['elements', styleKey(target)], null);
          break;
      }
      syncPanel();
    };
  });
  panel.querySelector<HTMLInputElement>('.ed-size')!.onchange = (e) => {
    const v = Number((e.target as HTMLInputElement).value);
    if (v) setStyle('size', v, { fontSize: v + 'px' });
  };
  panel.querySelector<HTMLInputElement>('.ed-color')!.oninput = (e) => {
    const v = (e.target as HTMLInputElement).value;
    setStyle('color', v, { color: v });
  };
  panel.querySelector<HTMLSelectElement>('.ed-font')!.onchange = (e) => {
    const v = (e.target as HTMLSelectElement).value as keyof typeof FONTS;
    if (v) setStyle('font', v, { fontFamily: FONTS[v] });
  };
  // 고른 글자만 꾸미기 (문단 글에서)
  panel.querySelectorAll<HTMLButtonElement>('[data-s]').forEach((b) => {
    b.onclick = () => {
      if (!target) return;
      const cmd = b.dataset.s!;
      endBurst();
      record([target], { html: true });
      if (cmd === 'link') {
        const href = prompt('링크 주소', 'https://');
        if (href) document.execCommand('createLink', false, href);
      } else document.execCommand(cmd);
      mark(target);
    };
  });
  panel.querySelector<HTMLInputElement>('.ed-selcolor')!.onchange = (e) => {
    if (!target) return;
    endBurst();
    record([target], { html: true });
    document.execCommand('styleWithCSS', false, 'true');
    document.execCommand('foreColor', false, (e.target as HTMLInputElement).value);
    document.execCommand('styleWithCSS', false, 'false');
    mark(target);
  };
}
const FONTS = {
  sans: "system-ui, -apple-system, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif",
  serif: "'Nanum Myeongjo', 'AppleMyungjo', 'Noto Serif KR', Georgia, 'Times New Roman', serif",
  mono: "ui-monospace, 'SF Mono', Menlo, Consolas, 'D2Coding', monospace",
};
function syncPanel() {
  if (!target) return;
  const cs = getComputedStyle(target);
  panel.querySelector<HTMLInputElement>('.ed-size')!.value = String(Math.round(parseFloat(cs.fontSize)));
  panel.querySelector<HTMLInputElement>('.ed-color')!.value = rgbToHex(cs.color);
  panel.querySelector<HTMLElement>('.ed-sel')!.hidden = target.dataset.kind !== 'md';
}
function showPanelFor(el: HTMLElement) {
  target = el;
  panel.hidden = false;
  syncPanel();
}

// ───── 사이트 전체 디자인 ─────
function buildDesignPanel() {
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const dp = h(`
    <div class="ed-panel ed-design" hidden>
      <div class="ed-row"><b>사이트 전체</b>
        <label>글꼴 <select data-g="font"><option value="sans">고딕</option><option value="serif">명조</option><option value="mono">고정폭</option></select></label>
        <label>기본 크기 <input type="number" data-g="size" min="10" max="24" value="${parseFloat(cs.fontSize)}"></label>
        <label>글자색 <input type="color" data-g="color" value="${rgbToHex(cs.getPropertyValue('--fg'), '#111111')}"></label>
        <label>흐린 글자 <input type="color" data-g="muted" value="${rgbToHex(cs.getPropertyValue('--muted'), '#777777')}"></label>
        <label>배경색 <input type="color" data-g="background" value="${rgbToHex(cs.getPropertyValue('--bg'), '#fafaf8')}"></label>
        <button class="ed-close">닫기</button>
      </div>
      <div class="ed-row"><b>작업 구분선</b>
        <label>굵기 <input type="number" data-g="sep_width" min="0" max="20" step="0.5" value="${parseFloat(cs.getPropertyValue('--sep-w')) || 1}"></label>
        <label>색 <input type="color" data-g="sep_color" value="${rgbToHex(cs.getPropertyValue('--sep-c'), '#cfcfcf')}"></label>
        <label>모양 <select data-g="sep_style"><option value="solid">실선</option><option value="dashed">긴 점선</option><option value="dotted">점선</option><option value="double">두 줄</option></select></label>
        <label>길이 <input type="number" data-g="sep_length" min="5" max="100" step="5" value="${parseFloat(cs.getPropertyValue('--sep-len')) || 100}">%</label>
        <label>위아래 여백 <input type="number" data-g="sep_space" min="0" max="20" step="0.5" value="${parseFloat(cs.getPropertyValue('--sep-space')) || 4}"></label>
      </div>
    </div>`);
  document.body.append(dp);
  const sepStyle = dp.querySelector<HTMLSelectElement>('[data-g="sep_style"]')!;
  sepStyle.value = cs.getPropertyValue('--sep-s').trim() || 'solid';
  dp.querySelectorAll<HTMLInputElement>('input[type=number]').forEach((i) => i.addEventListener('keydown', (e) => e.stopPropagation()));
  dp.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-g]').forEach((inp) => {
    inp.addEventListener(inp.type === 'color' ? 'input' : 'change', () => {
      const k = inp.dataset.g!;
      const v = inp.type === 'number' ? Number(inp.value) : inp.value;
      record([], { root: true, key: `global:${k}` });
      if (k === 'font') root.style.fontFamily = FONTS[v as keyof typeof FONTS];
      if (k === 'size') root.style.fontSize = v + 'px';
      if (k === 'color') root.style.setProperty('--fg', String(v));
      if (k === 'muted') root.style.setProperty('--muted', String(v));
      if (k === 'background') root.style.setProperty('--bg', String(v));
      const sepVar: Record<string, [string, string]> = { sep_width: ['--sep-w', 'px'], sep_color: ['--sep-c', ''], sep_style: ['--sep-s', ''], sep_space: ['--sep-space', 'rem'], sep_length: ['--sep-len', '%'] };
      if (sepVar[k]) root.style.setProperty(sepVar[k][0], v + sepVar[k][1]);
      setValue(DESIGN, ['global', k], v);
    });
  });
  dp.querySelector<HTMLButtonElement>('.ed-close')!.onclick = () => (dp.hidden = true);
  return dp;
}

// ───── 사진 도구 ─────
const blockOf = (fig: HTMLElement) => fig.closest<HTMLElement>('[data-img-block]')!;
const figsOf = (block: HTMLElement) => [...block.querySelectorAll<HTMLElement>('figure[data-img-src]')];
/** data-pair 표시대로 사진 줄을 다시 짜요. */
function relayout(block: HTMLElement) {
  if (block.dataset.blocks != null) return regroup();
  const containers = [...block.querySelectorAll<HTMLElement>('[data-rows]')];
  if (!containers.length) return;
  const rows: HTMLElement[][] = [];
  for (const f of figsOf(block)) {
    if (f.dataset.pair && rows.length) rows[rows.length - 1].push(f);
    else rows.push([f]);
  }
  containers.forEach((c) => c.replaceChildren());
  rows.forEach((row, k) => {
    const div = document.createElement('div');
    div.className = 'imgrow';
    const g = row.slice(1).find((f) => f.dataset.gap != null);
    if (g) div.style.gap = g.dataset.gap + 'px';
    div.append(...row);
    (containers.length > 1 && k > 0 ? containers[1] : containers[0]).append(div);
  });
  for (const f of figsOf(block)) syncPairBtn(f);
}
function syncPairBtn(fig: HTMLElement) {
  const btn = fig.querySelector<HTMLButtonElement>('[data-pairbtn]');
  if (!btn) return;
  const isFirst = figsOf(blockOf(fig))[0] === fig;
  btn.hidden = isFirst;
  btn.textContent = fig.dataset.pair ? '따로 두기' : '앞 사진과 나란히';
  const gap = fig.querySelector<HTMLElement>('.ed-gap');
  if (gap) gap.hidden = !fig.dataset.pair || isFirst;
}
/** 사진 칸의 원본 위치: 작품 사진은 images.N, 첫 화면 참고 이미지는 flow.N */
const basePath = (fig: HTMLElement): Path => fig.dataset.imgBase!.split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p));
const isRef = (fig: HTMLElement) => blockOf(fig)?.dataset.ref != null;
/** 지금 화면에서 가장 크게 늘릴 수 있는 크기 (화면 폭 가득) */
const maxWidthFor = (fig: HTMLElement) => {
  const row = fig.parentElement!.getBoundingClientRect().width || 1;
  return Math.max(100, Math.floor((document.documentElement.clientWidth / row) * 100));
};
/** 지금 보이는 크기 (본문 폭 대비 %) */
const currentWidth = (fig: HTMLElement) => {
  if (fig.dataset.w) return Number(fig.dataset.w);
  const row = fig.parentElement!.getBoundingClientRect().width || 1;
  return Math.round((fig.getBoundingClientRect().width / row) * 100) || 100;
};
function applyWidth(fig: HTMLElement, w: number, al?: string) {
  fig.dataset.w = String(w);
  if (w > 100) {
    const size = `min(${w}%, 100vw)`;
    Object.assign(fig.style, { flex: `0 0 ${size}`, maxWidth: 'none', marginLeft: `calc(50% - ${size} / 2)`, marginRight: '0' });
    return;
  }
  fig.style.flex = `0 1 ${w}%`;
  fig.style.maxWidth = `${w}%`;
  const a = al ?? fig.dataset.al ?? 'center';
  fig.dataset.al = a;
  fig.style.marginLeft = a === 'left' ? '0' : 'auto';
  fig.style.marginRight = a === 'right' ? '0' : 'auto';
}
/** 첫 화면 흐름(flow) 번호가 바뀐 뒤 화면 속 표시를 맞춰요. */
function renumberFlow(src: string, map: (i: number) => number) {
  for (const hr of document.querySelectorAll<HTMLElement>(`hr[data-sep-src="${src}"]`)) hr.dataset.sep = String(map(Number(hr.dataset.sep)));
  const re = /^flow\.(\d+)/;
  for (const el of document.querySelectorAll<HTMLElement>(`[data-src="${src}"][data-field^="flow."]`)) {
    el.dataset.field = el.dataset.field!.replace(re, (_, n) => `flow.${map(Number(n))}`);
  }
  for (const f of document.querySelectorAll<HTMLElement>(`figure[data-img-src="${src}"][data-img-base^="flow."]`)) {
    const n = map(Number(f.dataset.img));
    f.dataset.img = String(n);
    f.dataset.imgBase = `flow.${n}`;
    const b = f.closest<HTMLElement>('[data-ref]');
    if (b) b.dataset.ref = String(n);
  }
}
let dragFig: HTMLElement | null = null;

function addImageTools(token: string, fig: HTMLElement) {
  const ref = isRef(fig);
  const tools = h(`
    <div class="ed-imgtools">
      <span class="ed-grip" title="끌어서 순서 바꾸기">⠿</span>
      <label title="크기 (본문 폭 대비 %, 100을 넘으면 화면 폭까지)">크기 <input type="range" min="10" max="100" step="1"> <input type="number" min="10" max="100" step="1" class="ed-wnum">%</label>
      <button data-al="left" title="왼쪽">⇤</button><button data-al="center" title="가운데">↔</button><button data-al="right" title="오른쪽">⇥</button>
      <button data-full title="화면 폭 가득">가득</button>
      <button data-pairbtn></button>
      <label class="ed-gap" title="앞 사진과의 간격 (px)">간격 <input type="number" min="0" max="400" step="2" class="ed-gapnum">px</label>
      <button data-cover title="작업 목록에 보일 썸네일로 정하기">썸네일로</button>
      <button data-rep>바꾸기</button><button data-del title="이 사진 빼기">삭제</button>
    </div>`);
  fig.prepend(tools);
  const coverBtn = tools.querySelector<HTMLButtonElement>('[data-cover]')!;
  if (!fig.closest('[data-blocks]')) coverBtn.remove();
  else {
    const mark = () => (coverBtn.textContent = fig.dataset.cover ? '썸네일 ✓' : '썸네일로');
    mark();
    coverBtn.onclick = () => {
      const on = !fig.dataset.cover;
      for (const f of document.querySelectorAll<HTMLElement>('[data-blocks] figure[data-img-base^="images."]')) {
        if (f.dataset.cover && f !== fig) {
          delete f.dataset.cover;
          setValue(f.dataset.imgSrc!, [...basePath(f), 'cover'], null);
          const b = f.querySelector<HTMLButtonElement>('[data-cover]'); if (b) b.textContent = '썸네일로';
        }
      }
      if (on) fig.dataset.cover = '1'; else delete fig.dataset.cover;
      setValue(fig.dataset.imgSrc!, [...basePath(fig), 'cover'], on ? true : null);
      mark();
    };
  }
  const grip = tools.querySelector<HTMLElement>('.ed-grip')!;
  const inBlocks = !!fig.closest('[data-blocks]');
  if (inBlocks) grip.hidden = true; // 작품 페이지에서는 ↑↓ 로 순서를 바꿔요
  if (ref) {
    grip.hidden = true;
    tools.querySelector<HTMLElement>('[data-pairbtn]')!.remove();
    tools.querySelector<HTMLElement>('.ed-gap')!.remove();
  } else {
    // 손잡이(⠿)를 잡았을 때만 끌 수 있게 (캡션 글자 선택과 겹치지 않게)
    grip.addEventListener('pointerdown', () => (fig.draggable = !inBlocks));
    grip.addEventListener('pointerup', () => (fig.draggable = false));
    syncPairBtn(fig);
  }
  const range = tools.querySelector<HTMLInputElement>('input[type=range]')!;
  const num = tools.querySelector<HTMLInputElement>('.ed-wnum')!;
  const sync = () => {
    const max = String(maxWidthFor(fig));
    range.max = num.max = max;
    const w = String(currentWidth(fig));
    range.value = num.value = w;
  };
  sync();
  fig.addEventListener('pointerenter', sync);
  for (const el of [range, num]) {
    el.draggable = false;
    el.addEventListener('dragstart', (e) => e.preventDefault());
  }
  const src = () => fig.dataset.imgSrc!;
  const at = (k: string): Path => [...basePath(fig), k];
  const setW = (w: number) => {
    w = Math.max(10, Math.min(Number(range.max), Math.round(w)));
    record([fig], { key: `w:${src()}:${fig.dataset.imgBase}` });
    applyWidth(fig, w);
    range.value = num.value = String(w);
    // 작품 사진은 100이면 기본값이라 지워요. 참고 이미지는 기본이 더 작아서 숫자를 남겨요.
    setValue(src(), at('width'), w === 100 && !ref ? null : w);
  };
  range.oninput = () => setW(Number(range.value));
  num.onchange = () => setW(Number(num.value));
  num.onkeydown = (e) => e.stopPropagation();
  const gapNum = tools.querySelector<HTMLInputElement>('.ed-gapnum');
  if (gapNum) {
    gapNum.value = String(parseFloat(getComputedStyle(fig.parentElement!).columnGap) || 4);
    gapNum.onkeydown = (e) => e.stopPropagation();
    gapNum.oninput = () => {
      const v = Number(gapNum.value);
      if (gapNum.value === '' || Number.isNaN(v)) return;
      const rowFigs = [...fig.parentElement!.querySelectorAll<HTMLElement>(':scope > figure')];
      record(rowFigs, { key: `gap:${src()}:${fig.dataset.imgBase}`, after: () => relayout(blockOf(fig)) });
      // 한 줄의 간격은 하나라서, 같은 줄의 나란히 사진 모두에 같은 값을 적어요
      for (const f of rowFigs.slice(1)) {
        f.dataset.gap = String(v);
        setValue(src(), [...basePath(f), 'gap'], v);
      }
      fig.parentElement!.style.gap = v + 'px';
    };
  }
  tools.querySelector<HTMLButtonElement>('[data-full]')!.onclick = () => setW(Number(range.max));
  tools.querySelectorAll<HTMLButtonElement>('[data-al]').forEach((b) => {
    b.onclick = () => {
      record([fig]);
      const w = Math.min(100, currentWidth(fig));
      applyWidth(fig, w, b.dataset.al);
      range.value = num.value = String(w);
      if (ref || w !== 100) setValue(src(), at('width'), w === 100 && !ref ? null : w);
      setValue(src(), at('align'), b.dataset.al === 'center' ? null : b.dataset.al);
    };
  });
  tools.querySelector<HTMLButtonElement>('[data-pairbtn]')?.addEventListener('click', () => {
    const block = blockOf(fig);
    record(figsOf(block), { after: () => relayout(block) });
    if (fig.dataset.pair) delete fig.dataset.pair;
    else fig.dataset.pair = '1';
    setValue(src(), at('pair'), fig.dataset.pair ? true : null);
    relayout(block);
  });
  tools.querySelector<HTMLButtonElement>('[data-rep]')!.onclick = async () => {
    const img = fig.querySelector('img')!;
    const file = await pickFile();
    if (!file) return;
    try {
      const sub = fig.dataset.uploadSub;
      const { name, preview } = await uploadImage(token, src(), file, sub);
      record([fig], { html: false });
      img.srcset = '';
      img.src = preview;
      setValue(src(), at(fig.dataset.imgField ?? 'file'), sub ? `./${sub}/${name}` : name);
      img.classList.add('ed-dirty');
      status('사진을 올렸어요. 저장을 누르면 반영돼요.', 6000);
    } catch (err: any) {
      status(`사진을 올리지 못했어요 (${err.message}).`, 8000);
    }
  };
  tools.querySelector<HTMLButtonElement>('[data-del]')!.onclick = async () => {
    if (inBlocks) return blockDelete(token, Number(fig.dataset.blk));
    if (!confirm(ref ? '이 참고 이미지를 첫 화면에서 뺄까요? (사진 파일은 저장소에 남아요)' : '이 사진을 작품에서 뺄까요? (사진 파일은 저장소에 남아요)')) return;
    const i = Number(fig.dataset.img);
    const block = blockOf(fig);
    if (ref) {
      if (!(await structural(token, src(), { t: 'del', arr: ['flow'], index: i }))) return;
      block.nextElementSibling?.matches('.ed-addref') && block.nextElementSibling.remove();
      block.remove();
      renumberFlow(src(), (n) => (n > i ? n - 1 : n));
      return;
    }
    if (!(await structural(token, src(), { t: 'del', arr: ['images'], index: i }))) return;
    fig.remove();
    renumber(src(), (n) => (n > i ? n - 1 : n));
    document.querySelectorAll<HTMLElement>(`[data-add-image="${src()}"]`).forEach((b) => (b.dataset.count = String(Number(b.dataset.count) - 1)));
    relayout(block);
  };
  if (ref) return;

  // 끌어서 순서 바꾸기: 다른 사진 위에 놓으면 그 자리(같은 줄)로 가요
  fig.addEventListener('dragstart', (e) => {
    dragFig = fig;
    fig.classList.add('ed-dragging');
    e.dataTransfer?.setData('text/plain', '');
  });
  fig.addEventListener('dragend', () => {
    fig.draggable = false;
    fig.classList.remove('ed-dragging');
    document.querySelectorAll('.ed-drop-before, .ed-drop-after').forEach((x) => x.classList.remove('ed-drop-before', 'ed-drop-after'));
    dragFig = null;
  });
  fig.addEventListener('dragover', (e) => {
    if (!dragFig || dragFig === fig || blockOf(dragFig) !== blockOf(fig)) return;
    e.preventDefault();
    const r = fig.getBoundingClientRect();
    const after = e.clientX > r.left + r.width / 2;
    fig.classList.toggle('ed-drop-after', after);
    fig.classList.toggle('ed-drop-before', !after);
  });
  fig.addEventListener('dragleave', () => fig.classList.remove('ed-drop-before', 'ed-drop-after'));
  fig.addEventListener('drop', async (e) => {
    e.preventDefault();
    const moving = dragFig;
    const after = fig.classList.contains('ed-drop-after');
    fig.classList.remove('ed-drop-before', 'ed-drop-after');
    if (!moving || moving === fig) return;
    // 순서를 바꾸기 전에 지금까지 고친 것을 먼저 저장해요 (번호가 섞이지 않게)
    if (count() && !(await saveAll(token))) return;
    const block = blockOf(fig);
    const s = moving.dataset.imgSrc!;
    const before = figsOf(block).map((f) => ({ f, pair: f.dataset.pair ?? null }));
    // 화면에서 옮기기: 놓은 사진과 같은 줄로
    if (after) fig.after(moving);
    else fig.before(moving);
    // 새 순서대로 번호 매기기 (이 묶음 안의 번호들만 서로 바뀜)
    const oldIdx = before.map((b) => Number(b.f.dataset.img));
    const sorted = [...oldIdx].sort((a, b) => a - b);
    const newOrder = figsOf(block);
    const map = new Map<number, number>();
    newOrder.forEach((f, k) => map.set(Number(f.dataset.img), sorted[k]));
    // 같은 줄 정보 다시 계산
    for (const f of newOrder) {
      const row = f.parentElement!;
      const first = row.querySelector('figure') === f;
      if (first) delete f.dataset.pair;
      else f.dataset.pair = '1';
    }
    // 저장할 것: 사진 목록을 새 순서로 다시 쓰고, 나란히 표시를 맞춤
    const from = Number(moving.dataset.img);
    const to = map.get(from)!;
    ops.set(s, [...(ops.get(s) ?? []), { t: 'move', arr: ['images'], from, to }]);
    renumber(s, (i) => (i === from ? to : from < to && i > from && i <= to ? i - 1 : to < from && i >= to && i < from ? i + 1 : i));
    for (const f of newOrder) setValue(s, ['images', Number(f.dataset.img), 'pair'], f.dataset.pair ? true : null);
    relayout(block);
    await saveAll(token);
  });
}

// ───── 첫 화면 참고 이미지 추가 ─────
function addRefButton(token: string, block: HTMLElement) {
  const btn = Object.assign(document.createElement('button'), { className: 'ed-addimg ed-addref', textContent: '＋ 참고 이미지 추가' });
  btn.onclick = async () => {
    const fig = block.querySelector<HTMLElement>('figure[data-img-src]');
    if (!fig) return;
    const file = await pickFile();
    if (!file) return;
    if (count() && !(await saveAll(token))) return;
    const src = fig.dataset.imgSrc!;
    const at = Number(block.dataset.ref) + 1;
    try {
      const { name, preview } = await uploadImage(token, src, file, 'images');
      const caption = { ko: '참고 이미지: ', en: 'Reference image: ' };
      if (!(await structural(token, src, { t: 'ins', arr: ['flow'], index: at, value: { type: 'image', image: `./images/${name}`, caption } }))) return;
      renumberFlow(src, (n) => (n >= at ? n + 1 : n));
      const nb = h(`
        <div class="imgrows ref" data-rows data-img-block data-ref="${at}"><div class="imgrow">
          <figure data-img="${at}" data-img-base="flow.${at}" data-img-field="image" data-upload-sub="images" data-img-src="${src}">
            <img src="${preview}" alt="" data-src="${src}" data-field="flow.${at}.image" data-kind="image">
            <figcaption data-src="${src}" data-field="flow.${at}.caption" data-kind="plain" data-bi="1">${caption[lang]}</figcaption>
          </figure></div></div>`);
      btn.after(nb);
      const cap = nb.querySelector<HTMLElement>('figcaption')!;
      cap.contentEditable = 'plaintext-only';
      cap.oninput = () => { textInput(cap); mark(cap); };
      cap.onfocus = () => { textFocus(cap); showPanelFor(cap); };
      addImageTools(token, nb.querySelector('figure')!);
      addRefButton(token, nb);
      status('참고 이미지를 추가했어요. 캡션을 고친 뒤 저장하세요.', 8000);
    } catch (err: any) {
      status(`사진을 올리지 못했어요 (${err.message}).`, 8000);
    }
  };
  block.after(btn);
}

// ───── 설정 상자 (그래프·도형) ─────
type Field = {
  label: string;
  key: string; // 저장 경로 (점으로 구분, 예: colors.balance)
  type?: 'number' | 'color' | 'select' | 'check';
  value: any;
  min?: number; max?: number; step?: number;
  options?: [string, string][];
  row?: number;
  apply: (v: any) => void; // 화면에 바로 보이기
};
function settingsPanel(anchor: HTMLElement | null, btnText: string, title: string, src: string, base: Path, fields: Field[]) {
  const rows: Field[][] = [];
  for (const f of fields) (rows[f.row ?? 0] ??= []).push(f);
  const input = (f: Field, i: number) => {
    const t = f.type ?? 'number';
    if (t === 'select') return `<select data-i="${i}">${f.options!.map(([v, l]) => `<option value="${v}"${String(f.value) === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    if (t === 'check') return `<input type="checkbox" data-i="${i}"${f.value ? ' checked' : ''}>`;
    if (t === 'color') return `<input type="color" data-i="${i}" value="${rgbToHex(String(f.value), '#000000')}">`;
    return `<input type="number" data-i="${i}" value="${f.value}" ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} step="${f.step ?? 1}">`;
  };
  const panel = h(`
    <div class="ed-panel ed-settings" hidden>
      ${rows.map((r, k) => `<div class="ed-row">${k === 0 ? `<b>${title}</b>` : ''}${r.map((f) => `<label>${f.label} ${input(f, fields.indexOf(f))}</label>`).join('')}${k === rows.length - 1 ? '<button class="ed-close">닫기</button>' : ''}</div>`).join('')}
    </div>`);
  document.body.append(panel);
  const toggle = () => {
    document.querySelectorAll<HTMLElement>('.ed-settings, .ed-design').forEach((p) => p !== panel && (p.hidden = true));
    panel.hidden = !panel.hidden;
  };
  if (anchor) {
    const btn = h(`<button class="ed-mini ed-setbtn">${btnText}</button>`);
    btn.onclick = toggle;
    anchor.append(btn);
  }
  panel.querySelectorAll<HTMLInputElement>('[data-i]').forEach((inp) => {
    const f = fields[Number(inp.dataset.i)];
    inp.addEventListener('keydown', (e) => e.stopPropagation());
    inp.addEventListener(inp.type === 'checkbox' || inp.tagName === 'SELECT' ? 'change' : 'input', () => {
      let v: any = inp.value;
      if (inp.type === 'checkbox') v = inp.checked;
      else if (inp.type === 'number') {
        if (inp.value === '' || Number.isNaN(Number(inp.value))) return;
        v = Number(inp.value);
      } else if (f.type === 'select' && /^-?\d+(\.\d+)?$/.test(v)) v = Number(v);
      f.apply(v);
      setValue(src, [...base, ...f.key.split('.')], v);
    });
  });
  panel.querySelector<HTMLButtonElement>('.ed-close')!.onclick = () => (panel.hidden = true);
  return toggle;
}

function addGraphTools() {
  const fig = document.querySelector<HTMLElement>('.fgraph[data-graph-src]');
  if (!fig) return;
  const conf = JSON.parse(fig.dataset.conf!);
  const keys = fig.dataset.keys!.split(' ');
  const names: Record<string, string> = { balance: '균형', eternity: '영원', transformation: '변형' };
  const strokes = [...fig.querySelectorAll<SVGLineElement>('line.axis')].map((l) => l.getAttribute('stroke')!);
  const fills = [...fig.querySelectorAll<SVGPolygonElement>('polygon.cone')].map((l) => l.getAttribute('fill')!);
  const send = (detail: unknown) => fig.dispatchEvent(new CustomEvent('fgraph:set', { detail }));
  const num = (label: string, key: string, min: number, max: number, step: number, row: number): Field =>
    ({ label, key, value: conf[key], min, max, step, row, apply: (v) => send({ [key]: v }) });
  settingsPanel(fig, '그래프 설정', '그래프', fig.dataset.graphSrc!, ['graph_style'], [
    num('길이', 'length', 100, 700, 10, 0),
    num('굵기', 'stroke', 1, 30, 1, 0),
    num('속도', 'speed', 0, 10, 0.1, 0),
    num('단어 크기', 'label_size', 10, 120, 1, 1),
    num('가운데 글자', 'center_size', 10, 160, 1, 1),
    num('화살촉 크기', 'arrow', 0, 200, 2, 1),
    ...keys.map((k, i): Field => ({ label: `${names[k] ?? k} 축`, key: `colors.${k}`, type: 'color', value: strokes[i], row: 2, apply: (v) => send({ color: { i, value: v } }) })),
    ...keys.map((k, i): Field => ({ label: `${names[k] ?? k} 화살촉`, key: `colors.${k}_arrow`, type: 'color', value: fills[i], row: 3, apply: (v) => send({ arrowColor: { i, value: v } }) })),
  ]);
}

function addDiagramTools() {
  for (const fig of document.querySelectorAll<HTMLElement>('[data-diagram][data-diagram-src]')) {
    const conf = JSON.parse(fig.dataset.conf!);
    const send = (key: string) => (value: unknown) => fig.dispatchEvent(new CustomEvent('diag:set', { detail: { key, value } }));
    const num = (label: string, key: string, min: number, max: number, step: number, row: number, value = conf[key]): Field =>
      ({ label, key, value, min, max, step, row, apply: send(key) });
    const src = fig.dataset.diagramSrc!;
    if (fig.dataset.diagram === 'research') {
      settingsPanel(fig, '도형 설정', '세 원 도표', src, ['research_diagram'], [
        num('크기', 'size', 150, 1400, 10, 0),
        num('회전 속도', 'speed', 0, 20, 0.1, 0),
        num('선 굵기', 'stroke', 0.5, 10, 0.5, 0),
        num('글자 크기', 'font_size', 8, 40, 1, 1),
        num('글자 거리', 'spread', 1, 2.5, 0.05, 1),
        { label: '선·글자 색', key: 'color', type: 'color', value: getComputedStyle(fig).color, row: 1, apply: send('color') },
        num('채우기 진하기(0~100)', 'fill_opacity', 0, 100, 5, 2),
        { label: '섞기', key: 'blend', type: 'select', value: conf.blend, options: [['screen', '빛 (겹치면 흰색)'], ['multiply', '물감 (겹치면 검정)'], ['normal', '안 섞음']], row: 2, apply: send('blend') },
        { label: '변형', key: 'fill_transformation', type: 'color', value: conf.fill_transformation, row: 2, apply: send('fill_transformation') },
        { label: '균형', key: 'fill_balance', type: 'color', value: conf.fill_balance, row: 2, apply: send('fill_balance') },
        { label: '영원', key: 'fill_eternity', type: 'color', value: conf.fill_eternity, row: 2, apply: send('fill_eternity') },
        { label: '글자 배경색', key: 'label_bg', type: 'color', value: conf.label_bg, row: 3, apply: send('label_bg') },
        num('글자 배경 진하기(0~100)', 'label_bg_opacity', 0, 100, 5, 3),
      ]);
    } else {
      const tags: { k: string; angle: number; radius: number; bg: string; color: string }[] = JSON.parse(fig.dataset.tags!);
      const nm: Record<string, string> = { input: '입력', output: '출력', medium: '매개체' };
      settingsPanel(fig, '도형 설정', '용 도표', src, ['loop_diagram'], [
        num('크기', 'size', 150, 1400, 10, 0),
        num('회전 속도', 'speed', 0, 20, 0.1, 0),
        { label: '방향', key: 'direction', type: 'select', value: String(conf.direction), options: [['1', '시계방향'], ['-1', '반시계방향']], row: 0, apply: send('direction') },
        { label: '글자 똑바로', key: 'upright', type: 'check', value: conf.upright, row: 0, apply: send('upright') },
        num('꿈틀거림', 'wiggle', 0, 30, 1, 0),
        { label: '움직임', key: 'mode', type: 'select', value: conf.mode, options: [['rotate', '회전'], ['eat', '꼬리 먹기'], ['both', '회전 + 꼬리 먹기']], row: 1, apply: send('mode') },
        num('먹는 속도', 'eat_speed', 0, 10, 0.1, 1),
        num('글자 크기', 'font_size', 6, 40, 1, 1),
        ...tags.flatMap((g, k): Field[] => [
          num(`${nm[g.k]} 각도`, `${g.k}.angle`, -360, 360, 1, 2 + k, g.angle),
          num('거리', `${g.k}.radius`, 0, 1.5, 0.01, 2 + k, g.radius),
          { label: '배경', key: `${g.k}.bg`, type: 'color', value: g.bg, row: 2 + k, apply: send(`${g.k}.bg`) },
          { label: '글자색', key: `${g.k}.color`, type: 'color', value: g.color, row: 2 + k, apply: send(`${g.k}.color`) },
        ]),
      ]);
    }
  }
}

// ───── 작업 구분선: 꾸미기·빼기 ─────
function addSepTools() {
  const seps = [...document.querySelectorAll<HTMLElement>('hr[data-sep]')];
  if (!seps.length) return;
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  const css = (name: string, unit = '') => (x: unknown) => {
    record([], { root: true, key: `sep:${name}` });
    root.style.setProperty(name, x + unit);
  };
  const toggle = settingsPanel(null, '', '작업 구분선 (모든 선)', DESIGN, ['global'], [
    { label: '굵기', key: 'sep_width', value: parseFloat(v('--sep-w')) || 1, min: 0, max: 20, step: 0.5, apply: css('--sep-w', 'px') },
    { label: '색', key: 'sep_color', type: 'color', value: v('--sep-c') || '#cfcfcf', apply: css('--sep-c') },
    { label: '모양', key: 'sep_style', type: 'select', value: v('--sep-s') || 'solid', options: [['solid', '실선'], ['dashed', '긴 점선'], ['dotted', '점선'], ['double', '두 줄']], apply: css('--sep-s') },
    { label: '길이(%)', key: 'sep_length', value: parseFloat(v('--sep-len')) || 100, min: 5, max: 100, step: 5, row: 1, apply: css('--sep-len', '%') },
    { label: '위아래 여백', key: 'sep_space', value: parseFloat(v('--sep-space')) || 4, min: 0, max: 20, step: 0.5, row: 1, apply: css('--sep-space', 'rem') },
  ]);
  for (const hr of seps) {
    const tools = h(`<div class="ed-septools"><button class="ed-mini" data-style>선 꾸미기</button><button class="ed-mini" data-hide>선 빼기</button></div>`);
    tools.querySelector<HTMLButtonElement>('[data-style]')!.onclick = toggle;
    tools.querySelector<HTMLButtonElement>('[data-hide]')!.onclick = () => {
      // 바로 저장하지 않고 '저장'을 누를 때 반영돼요. ⌘Z 로 되돌릴 수 있어요.
      record([hr, tools]);
      hr.style.display = 'none';
      tools.style.display = 'none';
      setValue(hr.dataset.sepSrc!, ['flow', Number(hr.dataset.sep), 'sep'], false);
      status('선을 뺐어요. ⌘Z 로 되돌릴 수 있고, 저장을 누르면 반영돼요.', 6000);
    };
    hr.after(tools);
  }
}

// ───── 붙여넣기: 다른 곳의 글꼴·색 같은 꾸밈은 빼고 글자만 ─────
function plainPaste(e: ClipboardEvent) {
  const txt = e.clipboardData?.getData('text/plain');
  if (txt == null) return;
  e.preventDefault();
  document.execCommand('insertText', false, txt);
}

// ───── 한글·영문 칸 나란히: 지금 페이지 언어 아래에 다른 언어 칸을 붙여요 ─────
async function addOtherLang(token: string) {
  const other = lang === 'ko' ? 'en' : 'ko';
  const targets = [...document.querySelectorAll<HTMLElement>('[data-src][data-field][data-bi]')].filter(
    (el) => el.dataset.kind !== 'image' && !el.dataset.lang && !el.closest('header, .fgraph, .diagram, .ed-other, a, .admin-bar'),
  );
  const figs = [...document.querySelectorAll<HTMLElement>('figure[data-img-src][data-img-base^="images."]')];
  const files = new Map<string, any>();
  for (const src of new Set([...targets.map((el) => el.dataset.src!), ...figs.map((f) => f.dataset.imgSrc!)])) {
    try {
      const { text } = await getFile(token, src);
      const m = text.match(/^---\n([\s\S]*?)\n?---/);
      if (m) files.set(src, parseDocument(m[1]).toJS());
    } catch {}
  }
  if (!document.body.classList.contains('editing')) return;
  syncFigLayout(figs, files);
  for (const el of targets) {
    const data = files.get(el.dataset.src!);
    if (!data) continue;
    let obj: any = data;
    for (const p of el.dataset.field!.split('.')) obj = obj?.[p];
    const cur = typeof obj?.[lang] === 'string' ? obj[lang] : '';
    const oth = typeof obj?.[other] === 'string' ? obj[other] : '';
    // 이 언어가 비어서 다른 언어를 대신 보여 주는 중이면 흐리게 표시하고, 누르면 비워서 새로 쓰게
    if (!cur.trim() && el.innerText.trim() && !el.dataset.auto) {
      el.classList.add('ed-fallback');
      el.title = lang === 'en' ? '영문이 비어 있어 한글을 보여 주는 중이에요. 누르면 영문을 새로 써요.' : '한글이 비어 있어 영문을 보여 주는 중이에요. 누르면 한글을 새로 써요.';
      el.addEventListener('focus', () => { if (el.classList.contains('ed-fallback')) { el.classList.remove('ed-fallback'); el.innerHTML = ''; } }, { once: true });
    }
    addOtherBox(el, oth);
  }
}
/** 글 칸 아래에 다른 언어 칸을 붙여요 */
function addOtherBox(el: HTMLElement, value = '') {
  const other = lang === 'ko' ? 'en' : 'ko';
  const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const box = document.createElement('div');
  box.className = 'ed-other';
  Object.assign(box.dataset, { src: el.dataset.src, field: el.dataset.field, kind: el.dataset.kind, bi: '1', lang: other, langLabel: other === 'en' ? 'English' : '한국어' });
  box.innerHTML = el.dataset.kind === 'md' ? (marked.parse(value) as string) : esc(value);
  editable(box);
  el.after(box);
}
/** 사진 크기·나란히·간격은 한글·영문 페이지가 같은 값을 써요.
 *  다른 언어 페이지에서 막 바꾼 값이 아직 사이트에 다시 만들어지지 않았어도, 편집 모드에서는 저장된 최신 값으로 보여 줘요. */
function syncFigLayout(figs: HTMLElement[], files: Map<string, any>) {
  const blocks = new Set<HTMLElement>();
  for (const fig of figs) {
    let img: any = files.get(fig.dataset.imgSrc!);
    for (const p of basePath(fig)) img = img?.[p];
    if (!img || typeof img !== 'object') continue;
    const w = typeof img.width === 'number' ? img.width : null;
    if (String(w ?? '') !== (fig.dataset.w ?? '') || (img.align ?? '') !== (fig.dataset.al ?? '')) {
      applyWidth(fig, w ?? 100, img.align);
      if (w == null) delete fig.dataset.w;
    }
    const pair = img.pair ? '1' : undefined, gap = img.gap != null ? String(img.gap) : undefined;
    if (pair !== fig.dataset.pair || gap !== fig.dataset.gap) {
      if (pair) fig.dataset.pair = pair; else delete fig.dataset.pair;
      if (gap) fig.dataset.gap = gap; else delete fig.dataset.gap;
      const b = blockOf(fig);
      if (b) blocks.add(b);
    }
  }
  blocks.forEach(relayout);
}

// ───── 작품 페이지 본문 블록: 글·사진·영상 순서 바꾸기, 게시·숨기기, 삭제, 추가 ─────
type Blk = { type: 'text' | 'image' | 'video' | 'presentation'; main?: boolean; text?: any; i?: number; j?: number; id?: string; hidden?: boolean };
let blocksRoot: HTMLElement | null = null;
let model: Blk[] = [];
let els: HTMLElement[] = [];
const figOf = (k: number) => (els[k] as any)?.fig as HTMLElement | undefined;
function syncBlockText(el: HTMLElement) {
  const m = el.dataset.field?.match(/^blocks\.(\d+)\.text$/);
  if (!m || !blocksRoot || el.dataset.src !== blocksRoot.dataset.srcFile) return;
  const b = model[Number(m[1])];
  if (b) b.text = { ...(b.text ?? {}), [el.dataset.lang ?? lang]: valueOf(el) };
}
/** 세로 사진인지: 새로 올린 사진은 표시해 두고, 원래 있던 사진은 그림 크기로 봐요 */
function isPortraitFig(fig: HTMLElement) {
  if (fig.dataset.orient) return fig.dataset.orient === 'p';
  const img = fig.querySelector('img');
  if (!img) return false;
  const w = img.naturalWidth || Number(img.getAttribute('width')), hh = img.naturalHeight || Number(img.getAttribute('height'));
  return !!w && !!hh && hh > w;
}
/** 사진 블록: 나란히(pair) 사진은 앞 사진 줄에 붙여요 */
function regroup() {
  model.forEach((b, k) => {
    const f = figOf(k);
    if (b.type !== 'image' || !f) return;
    const w = els[k];
    let row = w.querySelector<HTMLElement>(':scope > .imgrows > .imgrow');
    if (!row) {
      w.innerHTML = '<div class="imgrows" data-rows><div class="imgrow"></div></div>';
      row = w.querySelector<HTMLElement>('.imgrow')!;
    }
    row.style.gap = '';
    row.append(f);
    delete w.dataset.merged;
  });
  model.forEach((b, k) => {
    const f = figOf(k), pf = figOf(k - 1);
    if (b.type !== 'image' || !f || !f.dataset.pair || !pf || model[k - 1].type !== 'image') return;
    const row = pf.parentElement!;
    row.append(f);
    if (f.dataset.gap) row.style.gap = f.dataset.gap + 'px';
    els[k].dataset.merged = '';
  });
  model.forEach((_, k) => figOf(k) && syncPairBtn(figOf(k)!));
}
function renumberBlocks() {
  els.forEach((w, k) => {
    w.dataset.blk = String(k);
    const f = figOf(k);
    if (f) f.dataset.blk = String(k);
    if (model[k].type === 'text' && !model[k].main) {
      w.querySelectorAll<HTMLElement>('[data-field^="blocks."]').forEach((x) => (x.dataset.field = x.dataset.field!.replace(/^blocks\.\d+/, `blocks.${k}`)));
    }
    w.querySelector('.ed-blktools')?.remove();
    const tb = figOf(k)?.querySelector('.ed-blktools');
    tb?.remove();
  });
  els.forEach((_, k) => addBlockTools(k));
}
function layoutBlocks() {
  for (const w of els) blocksRoot!.append(w);
  regroup();
  renumberBlocks();
}
const cleanModel = () => model.map((b) => Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined && v !== false)));
async function saveBlocks(token: string) {
  const src = blocksRoot!.dataset.srcFile!;
  setValue(src, ['blocks'], cleanModel());
  if (await saveAll(token)) {
    blocksRoot!.dataset.blocksSaved = '1';
    return true;
  }
  return false;
}
let blockToken = '';
function addBlockTools(k: number) {
  const b = model[k];
  const host = b.type === 'image' ? figOf(k)?.querySelector<HTMLElement>('.ed-imgtools') : els[k];
  if (!host) return;
  const t = h(`<span class="ed-blktools"><button class="ed-mini" data-up title="위로">↑</button><button class="ed-mini" data-down title="아래로">↓</button><button class="ed-mini" data-pub></button>${b.main || b.type === 'presentation' || b.type === 'image' ? '' : '<button class="ed-mini" data-rm>삭제</button>'}</span>`);
  if (b.type === 'image') t.style.position = 'static';
  t.querySelector<HTMLButtonElement>('[data-pub]')!.textContent = b.hidden ? '게시하기' : '숨기기';
  t.querySelector<HTMLButtonElement>('[data-up]')!.disabled = k === 0;
  t.querySelector<HTMLButtonElement>('[data-down]')!.disabled = k === model.length - 1;
  const move = async (d: number) => {
    const to = k + d;
    if (to < 0 || to >= model.length) return;
    if (count() && !(await saveAll(blockToken))) return;
    [model[k], model[to]] = [model[to], model[k]];
    [els[k], els[to]] = [els[to], els[k]];
    layoutBlocks();
    await saveBlocks(blockToken);
  };
  t.querySelector<HTMLButtonElement>('[data-up]')!.onclick = () => move(-1);
  t.querySelector<HTMLButtonElement>('[data-down]')!.onclick = () => move(1);
  t.querySelector<HTMLButtonElement>('[data-pub]')!.onclick = async () => {
    b.hidden = !b.hidden;
    const target = b.type === 'image' ? figOf(k)! : els[k];
    if (b.hidden) target.dataset.hidden = '';
    else delete target.dataset.hidden;
    renumberBlocks();
    if (await saveBlocks(blockToken)) status(b.hidden ? '숨겼어요. 방문자에게는 보이지 않아요.' : '게시했어요. 1~2분 뒤 사이트에 보여요.', 6000);
  };
  t.querySelector<HTMLButtonElement>('[data-rm]')?.addEventListener('click', () => blockDelete(blockToken, k));
  if (b.type === 'image') host.append(t);
  else host.prepend(t);
}
async function blockDelete(token: string, k: number) {
  const b = model[k];
  const src = blocksRoot!.dataset.srcFile!;
  const what = b.type === 'image' ? '이 사진을' : b.type === 'video' ? '이 영상을' : '이 글을';
  if (!confirm(`${what} 지울까요?`)) return;
  if (count() && !(await saveAll(token))) return;
  if (b.type === 'image') {
    const i = b.i!;
    ops.set(src, [...(ops.get(src) ?? []), { t: 'del', arr: ['images'], index: i }]);
    model.forEach((x) => x.type === 'image' && x.i! > i && x.i!--);
    figOf(k)?.remove();
    renumber(src, (n) => (n > i ? n - 1 : n));
    blocksRoot!.dataset.imageCount = String(Number(blocksRoot!.dataset.imageCount) - 1);
  } else if (b.type === 'video') {
    const j = b.j!;
    ops.set(src, [...(ops.get(src) ?? []), { t: 'del', arr: ['videos'], index: j }]);
    model.forEach((x) => x.type === 'video' && x.j! > j && x.j!--);
    for (const el of blocksRoot!.querySelectorAll<HTMLElement>(`[data-src="${src}"][data-field^="videos."]`)) {
      el.dataset.field = el.dataset.field!.replace(/^videos\.(\d+)/, (_, n) => `videos.${Number(n) > j ? Number(n) - 1 : n}`);
    }
    blocksRoot!.querySelectorAll<HTMLElement>('[data-video]').forEach((v) => Number(v.dataset.video) > j && (v.dataset.video = String(Number(v.dataset.video) - 1)));
    blocksRoot!.dataset.videoCount = String(Number(blocksRoot!.dataset.videoCount) - 1);
  }
  model.splice(k, 1);
  els[k].remove();
  els.splice(k, 1);
  layoutBlocks();
  await saveBlocks(token);
}
function editable(el: HTMLElement) {
  el.contentEditable = el.dataset.kind === 'md' ? 'true' : 'plaintext-only';
  el.onpaste = plainPaste;
  el.oninput = () => { textInput(el); mark(el); };
  el.onfocus = () => { textFocus(el); showPanelFor(el); };
}
function initBlocks(token: string) {
  blocksRoot = document.querySelector<HTMLElement>('[data-blocks]');
  if (!blocksRoot) return;
  blockToken = token;
  model = JSON.parse(blocksRoot.dataset.blocks!);
  els = [...blocksRoot.querySelectorAll<HTMLElement>(':scope > .blk')];
  els.forEach((w, k) => ((w as any).fig = blocksRoot!.querySelector(`figure[data-blk="${k}"]`)));
  els.forEach((_, k) => addBlockTools(k));
  const src = blocksRoot.dataset.srcFile!;
  const bar = h(`<div class="ed-blkadd"><button class="ed-addimg" data-a="text">＋ 글</button><button class="ed-addimg" data-a="image">＋ 사진</button><button class="ed-addimg" data-a="video">＋ 영상</button></div>`);
  blocksRoot.after(bar);
  const push = (b: Blk, w: HTMLElement) => {
    model.push(b);
    els.push(w);
    blocksRoot!.append(w);
  };
  bar.querySelector<HTMLButtonElement>('[data-a="text"]')!.onclick = async () => {
    if (count() && !(await saveAll(token))) return;
    const k = model.length;
    // 새 글은 숨긴 채로 시작해요. 다 쓰고 '게시하기'를 누르면 공개돼요
    const w = h(`<div class="blk" data-type="text" data-hidden><div class="prose" data-src="${src}" data-field="blocks.${k}.text" data-kind="md" data-bi="1"></div></div>`);
    push({ type: 'text', text: {}, hidden: true }, w);
    layoutBlocks();
    const p = w.querySelector<HTMLElement>('.prose')!;
    editable(p);
    if (await saveBlocks(token)) p.focus();
  };
  bar.querySelector<HTMLButtonElement>('[data-a="image"]')!.onclick = async () => {
    const files = await pickFiles();
    if (!files.length) return;
    if (count() && !(await saveAll(token))) return;
    let done = 0;
    for (const file of files) {
    try {
      if (files.length > 1) status(`사진 ${done + 1}/${files.length}장 올리는 중…`);
      // 가로 사진은 크기 101(화면 폭 가득), 세로 사진은 바로 앞 세로 사진과 두 장씩 나란히
      const bmp = await createImageBitmap(file);
      const portrait = bmp.height > bmp.width;
      bmp.close();
      const { name, preview } = await uploadImage(token, src, file);
      const i = Number(blocksRoot!.dataset.imageCount);
      const k = model.length;
      const prevFig = model[k - 1]?.type === 'image' ? figOf(k - 1) : undefined;
      const pair = portrait && !!prevFig && isPortraitFig(prevFig) && !prevFig.dataset.pair;
      setValue(src, ['images', i], portrait ? (pair ? { file: name, pair: true } : { file: name }) : { file: name, width: 101 });
      const w = h(`<div class="blk" data-type="image"></div>`);
      const fig = h(`<figure data-img="${i}" data-img-base="images.${i}" data-img-field="file" data-img-src="${src}" data-blk="${k}" data-orient="${portrait ? 'p' : 'l'}"${pair ? ' data-pair="1"' : ''}><img src="${preview}" alt="" data-src="${src}" data-field="images.${i}.file" data-kind="image"><figcaption><span data-src="${src}" data-field="images.${i}.caption" data-kind="plain" data-bi="1"></span><div class="credit" data-empty>Photo: <span data-src="${src}" data-field="images.${i}.credit" data-kind="plain"></span></div></figcaption></figure>`);
      (w as any).fig = fig;
      push({ type: 'image', i }, w);
      blocksRoot!.dataset.imageCount = String(i + 1);
      layoutBlocks(); // 먼저 페이지에 붙인 뒤에 도구를 달아요
      if (!portrait) applyWidth(fig, 101);
      addImageTools(token, fig);
      fig.querySelectorAll<HTMLElement>('figcaption [data-field]').forEach(editable);
      // 캡션은 한글·영문 칸을 함께 열어 둬요
      const cap = fig.querySelector<HTMLElement>(`[data-field="images.${i}.caption"]`);
      if (cap) addOtherBox(cap);
      done++;
    } catch (e: any) {
      status(`사진을 올리지 못했어요 (${file.name}: ${e.message}).`, 8000);
      break;
    }
    }
    if (done && (await saveBlocks(token))) status(`사진 ${done}장을 올렸어요. 캡션을 한글·영문으로 써 주세요.`, 6000);
  };
  bar.querySelector<HTMLButtonElement>('[data-a="video"]')!.onclick = async () => {
    const link = prompt('유튜브 주소 (예: https://youtu.be/…)');
    if (!link) return;
    if (count() && !(await saveAll(token))) return;
    const j = Number(blocksRoot!.dataset.videoCount);
    setValue(src, ['videos', j], { youtube: link.trim() });
    const k = model.length;
    const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const w = h(`<div class="blk" data-type="video" data-video="${j}"><p class="cap small vcap"><span data-src="${src}" data-field="videos.${j}.caption" data-kind="plain" data-bi="1"></span></p><p class="cap small vurl"><a href="${esc(link)}"><span data-src="${src}" data-field="videos.${j}.youtube" data-kind="plain">${esc(link)}</span></a></p></div>`);
    push({ type: 'video', j }, w);
    blocksRoot!.dataset.videoCount = String(j + 1);
    w.querySelectorAll<HTMLElement>('[data-field]').forEach(editable);
    layoutBlocks();
    if (await saveBlocks(token)) status('영상을 넣었어요. 1~2분 뒤 영상 화면이 보여요.', 6000);
  };
}

// ───── 영상 (유튜브) ─────
function addVideoTools(token: string) {
  for (const v of document.querySelectorAll<HTMLElement>('[data-video]')) {
    const span = v.querySelector<HTMLElement>('[data-field^="videos."]');
    if (!span) continue;
    const src = span.dataset.src!;
    if (v.closest('[data-blocks]')) {
      span.addEventListener('input', () => span.closest('a')!.setAttribute('href', span.innerText.trim()));
      continue; // 작품 페이지에서는 블록 도구로 지워요
    }
    const del = h(`<button class="ed-mini" title="이 영상 빼기">×</button>`);
    del.onclick = async () => {
      if (!confirm('이 영상을 작품에서 뺄까요?')) return;
      const n = Number(v.dataset.video);
      if (!(await structural(token, src, { t: 'del', arr: ['videos'], index: n }))) return;
      v.remove();
      for (const el of document.querySelectorAll<HTMLElement>(`[data-src="${src}"][data-field^="videos."]`)) {
        el.dataset.field = el.dataset.field!.replace(/^videos\.(\d+)/, (_, k) => `videos.${Number(k) > n ? Number(k) - 1 : k}`);
        const holder = el.closest<HTMLElement>('[data-video]');
        if (holder) holder.dataset.video = el.dataset.field!.split('.')[1];
      }
      document.querySelectorAll<HTMLElement>(`[data-add-video="${src}"]`).forEach((b) => (b.dataset.videoCount = String(Number(b.dataset.videoCount) - 1)));
    };
    span.closest('a')!.after(del);
    span.addEventListener('input', () => span.closest('a')!.setAttribute('href', span.innerText.trim()));
  }
  for (const block of document.querySelectorAll<HTMLElement>('[data-add-video]')) {
    const btn = Object.assign(document.createElement('button'), { className: 'ed-addimg', textContent: '＋ 영상 추가' });
    btn.onclick = async () => {
      const link = prompt('유튜브 주소 (예: https://youtu.be/…)');
      if (!link) return;
      const src = block.dataset.addVideo!;
      const n = Number(block.dataset.videoCount ?? 0);
      const item: Record<string, string> = { youtube: link.trim() };
      if (block.dataset.presentation) item.presentation = block.dataset.presentation;
      setValue(src, ['videos', n], item);
      if (await saveAll(token)) {
        document.querySelectorAll<HTMLElement>(`[data-add-video="${src}"]`).forEach((b) => (b.dataset.videoCount = String(n + 1)));
        const p = h(`<p class="cap" data-video="${n}">${lang === 'ko' ? '영상 기록' : 'Video documentation'}: <a href="${item.youtube}">${item.youtube.replace(/</g, '&lt;')}</a></p>`);
        btn.before(p);
        status('영상을 추가했어요. 1~2분 뒤 사이트에 반영돼요.', 6000);
      }
    };
    block.append(btn);
  }
}

// ───── 소개 페이지: 링크·연락처 목록 ─────
function addListTools(token: string) {
  for (const ul of document.querySelectorAll<HTMLElement>('[data-list]')) {
    const key = ul.dataset.list!; // links | contacts
    const src = ul.dataset.listSrc!;
    const isLink = key === 'links';
    const items = () => [...ul.querySelectorAll<HTMLElement>(':scope > li[data-item]')];
    const decorate = (li: HTMLElement) => {
      const box = h(`<span class="ed-listtools"></span>`);
      if (isLink) {
        const a = li.querySelector<HTMLAnchorElement>('a')!;
        const urlBtn = h(`<button class="ed-mini" title="${a.getAttribute('href')}">주소</button>`);
        urlBtn.onclick = () => {
          const v = prompt('이 링크의 주소', a.getAttribute('href') ?? 'https://');
          if (v == null) return;
          record([a]);
          a.setAttribute('href', v);
          urlBtn.title = v;
          setValue(src, [key, Number(li.dataset.item), 'url'], v);
        };
        box.append(urlBtn);
      }
      const del = h(`<button class="ed-mini" title="지우기">×</button>`);
      del.onclick = async () => {
        if (!confirm(isLink ? '이 링크를 지울까요? (머리글에서도 빠져요)' : '이 연락처를 지울까요?')) return;
        const n = Number(li.dataset.item);
        if (!(await structural(token, src, { t: 'del', arr: [key], index: n }))) return;
        li.remove();
        // 번호 다시 매기기 (소개 페이지와 머리글 모두)
        for (const el of document.querySelectorAll<HTMLElement>(`[data-src="${src}"][data-field^="${key}."]`)) {
          el.dataset.field = el.dataset.field!.replace(new RegExp(`^${key}\\.(\\d+)`), (_, k) => `${key}.${Number(k) > n ? Number(k) - 1 : k}`);
        }
        if (isLink) document.querySelector(`header [data-field="${key}.${n}.label"]`)?.remove();
        items().forEach((x, k) => (x.dataset.item = String(k)));
      };
      box.append(del);
      li.append(box);
    };
    items().forEach(decorate);
    const add = Object.assign(document.createElement('button'), { className: 'ed-addimg ed-addlist', textContent: isLink ? '＋ 링크 추가' : '＋ 연락처 추가' });
    add.onclick = async () => {
      const n = items().length;
      let item: Record<string, string>;
      if (isLink) {
        const label = prompt('보이는 글자 (예: Vimeo @livefdbck)');
        if (!label) return;
        item = { label, url: prompt('주소', 'https://') ?? '' };
      } else {
        const label = prompt('항목 이름 (예: Email, Phone, Studio)');
        if (!label) return;
        item = { label, value: prompt(`${label} 내용`) ?? '' };
      }
      setValue(src, [key, n], item);
      if (!(await saveAll(token))) return;
      const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
      const li = h(
        isLink
          ? `<li data-item="${n}"><a href="${esc(item.url)}"><span data-src="${src}" data-field="${key}.${n}.label" data-kind="plain">${esc(item.label)}</span></a></li>`
          : `<li data-item="${n}"><span class="muted" data-src="${src}" data-field="${key}.${n}.label" data-kind="plain">${esc(item.label)}</span> <span data-src="${src}" data-field="${key}.${n}.value" data-kind="plain">${esc(item.value)}</span></li>`,
      );
      ul.append(li);
      ul.hidden = false;
      decorate(li);
      for (const el of li.querySelectorAll<HTMLElement>('[data-field]')) {
        el.contentEditable = 'plaintext-only';
        el.oninput = () => { textInput(el); mark(el); };
        el.onfocus = () => { textFocus(el); showPanelFor(el); };
        el.closest('a')?.addEventListener('click', blockLink);
      }
      status(isLink ? '링크를 추가했어요. 머리글에는 1~2분 뒤 나타나요.' : '연락처를 추가했어요.', 6000);
    };
    ul.after(add);
  }
}

// ───── 작업 목록: 연도별 ＋ 칸으로 새 작업 만들기 ─────
const SITE_BASE = import.meta.env.BASE_URL.replace(/\/$/, '') + (lang === 'ko' ? '/ko' : '');
async function createWork(token: string, year: number, card: HTMLElement) {
  const slug = `${year}-untitled-${Date.now().toString(36)}`;
  // 같은 해 작업들 맨 뒤(오른쪽)에 오도록 순서 번호를 정해요
  const grid = card.closest('ul.grid');
  const nums = [...(grid?.querySelectorAll<HTMLElement>('li.card[data-work-id]') ?? [])].map((li, k) => Number(li.dataset.listOrder ?? k + 1));
  const listOrder = (nums.length ? Math.max(...nums) : 0) + 1;
  const md = ['---', 'title: { ko: "무제", en: "Untitled" }', `year: ${year}`, `list_order: ${listOrder}`, 'forms: []', 'materials: { ko: "", en: "" }', '---', ''].join('\n');
  card.classList.add('ed-busy');
  card.querySelector('.t')!.textContent = '새 작업 만드는 중…';
  try {
    await putFile(token, `content/works/${slug}/index.md`, b64encode(new TextEncoder().encode(md)), `새 작업: ${slug}`);
  } catch (e: any) {
    card.classList.remove('ed-busy');
    card.querySelector('.t')!.textContent = '＋ 새 작업';
    return status(`만들지 못했어요 (${e.message}).`, 8000);
  }
  // 사이트가 다시 만들어지면(1~2분) 새 작업 페이지로 이동해요
  const link = `${SITE_BASE}/works/${slug}/`;
  card.querySelector('.t')!.innerHTML = `만들었어요. 페이지가 준비되면 바로 열려요… <a href="${link}">(직접 열기)</a>`;
  const started = Date.now();
  const poll = async () => {
    try {
      const r = await fetch(link, { method: 'HEAD', cache: 'no-store' });
      if (r.ok) return location.assign(link);
    } catch {}
    if (Date.now() - started < 5 * 60_000) setTimeout(poll, 8000);
    else card.querySelector('.t')!.innerHTML = `아직 준비되지 않았어요. 잠시 뒤 <a href="${link}">여기</a>를 눌러 보세요.`;
  };
  setTimeout(poll, 30000);
}
function addWorkButtons(token: string) {
  const sections = [...document.querySelectorAll<HTMLElement>('section[data-year]')];
  const newCard = (year: () => number | null) => {
    const li = h(`<li class="card ed-newcard"><button type="button"><div class="thumb">＋</div><div class="t">＋ 새 작업</div></button></li>`);
    li.querySelector('button')!.onclick = () => {
      const y = year();
      if (y) createWork(token, y, li);
    };
    return li;
  };
  for (const sec of sections) {
    const y = Number(sec.dataset.year);
    let grid = sec.querySelector<HTMLElement>('ul.grid');
    if (!grid) {
      grid = h(`<ul class="grid"></ul>`);
      sec.append(grid);
    }
    grid.append(newCard(() => y));
  }
  // 목록에 없는 연도: 위(최근)와 아래(이전) 양쪽에 버튼
  const yearButton = (anchor: HTMLElement, text: string, where: 'after' | 'before', guess: () => number) => {
    const btn = Object.assign(document.createElement('button'), { className: 'ed-addimg ed-addwork', textContent: text });
    btn.onclick = () => {
      const y = Number(prompt('연도', String(guess())));
      if (!y) return;
      let sec = [...document.querySelectorAll<HTMLElement>('section[data-year]')].find((x) => Number(x.dataset.year) === y);
      if (!sec) {
        sec = h(`<section data-year="${y}"><h2>${y}</h2><ul class="grid"></ul></section>`);
        // 연도 순서(최근이 위)에 맞는 자리에 넣어요
        const after = [...document.querySelectorAll<HTMLElement>('section[data-year]')].find((x) => Number(x.dataset.year) < y);
        if (after) after.before(sec);
        else (document.querySelector('[data-add-work-bottom]') ?? btn).before(sec);
      }
      const li = newCard(() => y);
      sec.querySelector('ul.grid')!.append(li);
      li.scrollIntoView({ block: 'center' });
      createWork(token, y, li);
    };
    anchor[where](btn);
  };
  const years = sections.map((x) => Number(x.dataset.year));
  const top = document.querySelector<HTMLElement>('[data-add-work]');
  if (top) yearButton(top, '＋ 다른 연도에 새 작업', 'after', () => new Date().getFullYear());
  const bottom = document.querySelector<HTMLElement>('[data-add-work-bottom]');
  if (bottom) yearButton(bottom, '＋ 이전 연도에 새 작업', 'after', () => (years.length ? Math.min(...years) - 1 : new Date().getFullYear()));
}

// ───── 작업 비공개·삭제 (작업 목록의 칸, 작품 페이지) ─────
async function setPrivate(token: string, src: string, on: boolean) {
  setValue(src, ['draft'], on ? true : null);
  return saveAll(token);
}
async function deleteWork(token: string, id: string) {
  status('작업을 지우는 중…');
  try {
    // 1) 첫 화면 스크롤에서 이 작업을 빼요
    const HOME = 'content/pages/home.md';
    const { sha, text } = await getFile(token, HOME);
    const m = text.match(/^---\n([\s\S]*?)\n?---\n?([\s\S]*)$/);
    if (m) {
      const doc = parseDocument(m[1]);
      const seq: any = doc.getIn(['flow'], true);
      const before = seq?.items?.length ?? 0;
      if (seq?.items) seq.items = seq.items.filter((it: any) => !(it?.get?.('type') === 'work' && it?.get?.('work') === id));
      if ((seq?.items?.length ?? 0) !== before) {
        const out = `---\n${doc.toString({ lineWidth: 0 })}---\n${m[2]}`;
        await putFile(token, HOME, b64encode(new TextEncoder().encode(out)), `첫 화면에서 뺌: ${id}`, sha);
      }
    }
    // 2) 작업 폴더의 파일(글·사진)을 모두 지워요
    let files: any[] = [];
    try {
      files = await gh(token, `/contents/${encPath(`content/works/${id}`)}?ref=${BRANCH}`);
    } catch (e: any) {
      // 404: 이미 지워진 작업이에요 (사이트가 다시 만들어지기 전이라 아직 보이는 것)
      if (e.status === 404) {
        status('이미 지워진 작업이에요. 1~2분 뒤 사이트에서 사라져요.', 8000);
        return true;
      }
      throw e;
    }
    for (const f of files) {
      if (f.type !== 'file') continue;
      await gh(token, `/contents/${encPath(f.path)}`, {
        method: 'DELETE',
        body: JSON.stringify({ message: `작업 삭제: ${f.path}`, sha: f.sha, branch: BRANCH }),
      });
    }
    status('지웠어요. 1~2분 뒤 사이트에서 사라져요.', 8000);
    return true;
  } catch (e: any) {
    console.error(e);
    status(`지우지 못했어요 (${e.message}).`, 8000);
    return false;
  }
}
const DELETE_MSG = (title: string) =>
  `「${title}」 작업을 지울까요?\n\n글과 사진 파일이 모두 지워지고 첫 화면 스크롤에서도 빠져요. 사이트에서는 되돌릴 수 없어요. (GitHub 기록에는 남아서 필요하면 되살릴 수 있어요.)\n\n잠시 숨기기만 하려면 '비공개'를 쓰세요.`;
function workControls(token: string, holder: HTMLElement, title: string, onDeleted: () => void) {
  const id = holder.dataset.workId!, src = holder.dataset.workSrc!;
  const box = h(`<span class="ed-cardtools"><button class="ed-mini" data-priv></button><button class="ed-mini" data-delw>삭제</button></span>`);
  const priv = box.querySelector<HTMLButtonElement>('[data-priv]')!;
  const sync = () => (priv.textContent = holder.dataset.private != null ? '공개하기' : '비공개');
  sync();
  priv.onclick = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const on = holder.dataset.private == null;
    if (!(await setPrivate(token, src, on))) return;
    if (on) holder.dataset.private = '';
    else delete holder.dataset.private;
    sync();
    status(on ? '비공개로 바꿨어요. 방문자에게는 1~2분 뒤 안 보여요.' : '다시 공개했어요. 1~2분 뒤 보여요.', 6000);
  };
  box.querySelector<HTMLButtonElement>('[data-delw]')!.onclick = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!confirm(DELETE_MSG(title))) return;
    if (count() && !(await saveAll(token))) return;
    if (await deleteWork(token, id)) onDeleted();
  };
  return box;
}
function addWorkCardTools(token: string) {
  for (const li of document.querySelectorAll<HTMLElement>('li.card[data-work-id]')) {
    const title = li.querySelector('.t')?.textContent?.trim() ?? li.dataset.workId!;
    li.append(workControls(token, li, title, () => li.remove()));
  }
  if (document.querySelector('section[data-year]')) initCardDrag(token);
  const art = document.querySelector<HTMLElement>('article[data-work-id]');
  if (art) {
    const title = art.querySelector('h1')?.textContent?.trim() ?? art.dataset.workId!;
    const box = workControls(token, art, title, () => location.assign(`${SITE_BASE}/works/`));
    box.classList.add('ed-workpage');
    art.prepend(box);
  }
}

// ───── 작업 목록: 칸을 끌어서 같은 해 안 순서 바꾸기 ─────
function initCardDrag(token: string) {
  let dragging: HTMLElement | null = null;
  const cards = () => [...document.querySelectorAll<HTMLElement>('section[data-year] li.card[data-work-id]')];
  for (const li of cards()) {
    li.draggable = true;
    li.classList.add('ed-dragcard');
    li.querySelectorAll('a, img').forEach((x) => ((x as HTMLElement).draggable = false));
    li.addEventListener('dragstart', (e) => {
      dragging = li;
      li.classList.add('ed-dragging');
      e.dataTransfer!.effectAllowed = 'move';
      e.dataTransfer!.setData('text/plain', li.dataset.workId!);
    });
    li.addEventListener('dragend', async () => {
      li.classList.remove('ed-dragging');
      const grid = li.closest('ul.grid')!;
      dragging = null;
      // 이 해의 칸 순서대로 1, 2, 3… 번호를 다시 매겨 저장해요
      const list = [...grid.querySelectorAll<HTMLElement>('li.card[data-work-id]')];
      let changed = 0;
      list.forEach((c, k) => {
        if (c.dataset.listOrder !== String(k + 1)) {
          c.dataset.listOrder = String(k + 1);
          setValue(c.dataset.workSrc!, ['list_order'], k + 1);
          changed++;
        }
      });
      if (changed && (await saveAll(token))) status('순서를 저장했어요. 1~2분 뒤 사이트에 반영돼요.', 6000);
    });
    li.addEventListener('dragover', (e) => {
      if (!dragging || dragging === li || dragging.parentElement !== li.parentElement) return; // 같은 해 안에서만
      e.preventDefault();
      const r = li.getBoundingClientRect();
      const after = e.clientX > r.left + r.width / 2;
      if (after) li.after(dragging);
      else li.before(dragging);
    });
  }
  // ＋ 새 작업 칸은 늘 맨 뒤에
  document.querySelectorAll<HTMLElement>('section[data-year] ul.grid').forEach((g) => g.addEventListener('dragend', () => {
    const add = g.querySelector('.ed-newcard');
    if (add) g.append(add);
  }));
}

// ───── 작품 페이지: 형식·시리즈·주제어 고르기, 첫 화면에 넣기 ─────
function addWorkMetaTools(token: string) {
  const dl = document.querySelector<HTMLElement>('dl[data-work-meta]');
  if (!dl) return;
  const info = JSON.parse(dl.dataset.workMeta!);
  const src = dl.dataset.srcFile!;
  const esc = (x: string) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const tools = (html: string) => h(`<div class="ed-metatools">${html}</div>`);

  // 형식 (여러 개) + 영상 작업
  const formsDd = dl.querySelector<HTMLElement>('[data-forms]')!;
  const forms: string[] = JSON.parse(formsDd.dataset.forms!);
  const durRow = dl.querySelector<HTMLElement>('[data-duration]')!;
  const ft = tools(
    info.forms.map((f: any) => `<label><input type="checkbox" value="${f.id}"${forms.includes(f.id) ? ' checked' : ''}> ${esc(f.title)}</label>`).join(' ') +
      ` <label class="ed-videowork"><input type="checkbox"${durRow.dataset.videoWork ? ' checked' : ''}> 영상 작업 (길이 칸)</label>`,
  );
  formsDd.append(ft);
  ft.querySelectorAll<HTMLInputElement>('input[value]').forEach((cb) => {
    cb.onchange = () => {
      const v = [...ft.querySelectorAll<HTMLInputElement>('input[value]:checked')].map((x) => x.value);
      setValue(src, ['forms'], v);
    };
  });
  ft.querySelector<HTMLInputElement>('.ed-videowork input')!.onchange = (e) => {
    const on = (e.target as HTMLInputElement).checked;
    if (on) durRow.dataset.videoWork = '1';
    else delete durRow.dataset.videoWork;
    setValue(src, ['video_work'], on ? true : null);
    if (!on) setValue(src, ['duration'], null);
  };

  const slugify = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const askNames = (what: string) => {
    const ko = prompt(`새 ${what} 이름 (한국어)`);
    if (!ko) return null;
    const en = prompt(`새 ${what} 이름 (영어)`) ?? '';
    return { ko, en: en || ko };
  };

  // 프로젝트 (작업 묶음) — 새 프로젝트도 여기서 만들어요
  const serDd = dl.querySelector<HTMLElement>('[data-series]')!;
  const st = tools(`<select><option value="">(없음)</option>${info.series.map((x: any) => `<option value="${x.id}"${serDd.dataset.series === x.id ? ' selected' : ''}>${esc(x.title)}</option>`).join('')}<option value="__new">＋ 새 프로젝트…</option></select>`);
  serDd.append(st);
  const serSel = st.querySelector('select')!;
  let serPrev = serSel.value;
  serSel.onchange = async () => {
    if (serSel.value !== '__new') {
      serPrev = serSel.value;
      return setValue(src, ['series'], serSel.value || null);
    }
    const names = askNames('프로젝트');
    if (!names) return void (serSel.value = serPrev);
    const id = slugify(names.en) || `project-${Date.now().toString(36)}`;
    const md = `---\ntitle: { ko: ${JSON.stringify(names.ko)}, en: ${JSON.stringify(names.en)} }\ntext:\n  ko: |\n    프로젝트 설명을 여기에 적어 주세요.\n  en: |\n    Write about the project here.\n---\n`;
    try {
      await putFile(token, `content/series/${id}.md`, b64encode(new TextEncoder().encode(md)), `새 프로젝트: ${id}`);
    } catch (e: any) {
      serSel.value = serPrev;
      return status(e.status === 422 ? '같은 이름의 프로젝트가 이미 있어요.' : `만들지 못했어요 (${e.message}).`, 8000);
    }
    const opt = new Option(lang === 'ko' ? names.ko : names.en, id);
    serSel.insertBefore(opt, serSel.lastElementChild);
    serSel.value = serPrev = id;
    setValue(src, ['series'], id);
    status('새 프로젝트를 만들고 이 작업을 넣었어요. 저장을 누르세요.', 6000);
  };

  // 주제 (대표 하나 + 함께 엮인 것들) — 새 주제도 여기서 더해요
  const thDd = dl.querySelector<HTMLElement>('[data-theme]')!;
  const related: string[] = JSON.parse(thDd.dataset.related!);
  const tt = tools(
    `대표 <select><option value="">(없음)</option>${info.themes.map((x: any) => `<option value="${x.id}"${thDd.dataset.theme === x.id ? ' selected' : ''}>${esc(x.title)}</option>`).join('')}<option value="__new">＋ 새 주제…</option></select> · 함께 <span class="ed-rel">` +
      info.themes.map((x: any) => `<label><input type="checkbox" value="${x.id}"${related.includes(x.id) ? ' checked' : ''}> ${esc(x.title)}</label>`).join(' ') +
      '</span>',
  );
  thDd.append(tt);
  const thSel = tt.querySelector('select')!;
  let thPrev = thSel.value;
  const relSave = () => setValue(src, ['related_themes'], [...tt.querySelectorAll<HTMLInputElement>('.ed-rel input:checked')].map((x) => x.value));
  thSel.onchange = () => {
    if (thSel.value !== '__new') {
      thPrev = thSel.value;
      return setValue(src, ['theme'], thSel.value || null);
    }
    const names = askNames('주제');
    if (!names || !info.home) return void (thSel.value = thPrev);
    const id = slugify(names.en) || `theme-${Date.now().toString(36)}`;
    setValue(info.home, ['themes', info.themes.length], { id, name: { ko: names.ko, en: names.en.toUpperCase() } });
    info.themes.push({ id, title: lang === 'ko' ? names.ko : names.en.toUpperCase() });
    thSel.insertBefore(new Option(lang === 'ko' ? names.ko : names.en.toUpperCase(), id), thSel.lastElementChild);
    thSel.value = thPrev = id;
    setValue(src, ['theme'], id);
    const lab = h(`<label><input type="checkbox" value="${id}"> ${esc(lang === 'ko' ? names.ko : names.en.toUpperCase())}</label>`);
    lab.querySelector('input')!.onchange = relSave;
    tt.querySelector('.ed-rel')!.append(' ', lab);
    status('새 주제를 더했어요. 저장을 누르면 반영돼요.', 6000);
  };
  tt.querySelectorAll<HTMLInputElement>('.ed-rel input').forEach((cb) => (cb.onchange = relSave));

  // 첫 화면 스크롤에 넣기
  if (!info.home) return;
  const mine: number[] = info.flow.filter((x: any) => x.mine).map((x: any) => x.n);
  const lastWork = [...info.flow].reverse().find((x: any) => x.label && !x.mine && !String(x.label).startsWith('['));
  const box = tools(`
    <label><input type="checkbox" class="ed-inhome"${mine.length ? ' checked' : ''}> 첫 화면 스크롤에 넣기</label>
    <span class="ed-where"${mine.length ? ' hidden' : ''}> 위치:
      <select>${info.flow.map((x: any) => `<option value="${x.n}"${lastWork && x.n === lastWork.n ? ' selected' : ''}>${esc(x.label)} 다음</option>`).join('')}</select>
      <button class="ed-mini" type="button">넣기</button>
    </span>`);
  box.classList.add('ed-homebox');
  dl.after(box);
  const cb = box.querySelector<HTMLInputElement>('.ed-inhome')!;
  const where = box.querySelector<HTMLElement>('.ed-where')!;
  let inHome = mine.slice();
  cb.onchange = async () => {
    if (cb.checked) {
      where.hidden = false;
      cb.checked = false; // '넣기'를 눌러야 들어가요
      return;
    }
    if (!confirm('첫 화면 스크롤에서 이 작업을 뺄까요?')) return void (cb.checked = true);
    // 뒤에서부터 지워야 번호가 섞이지 않아요
    for (const n of [...inHome].sort((a, b) => b - a)) ops.set(info.home, [...(ops.get(info.home) ?? []), { t: 'del', arr: ['flow'], index: n }]);
    if (await saveAll(token)) {
      inHome = [];
      status('첫 화면에서 뺐어요. 1~2분 뒤 반영돼요.', 6000);
    } else cb.checked = true;
  };
  where.querySelector('button')!.onclick = async () => {
    const after = Number(where.querySelector('select')!.value);
    if (!(await structural(token, info.home, { t: 'ins', arr: ['flow'], index: after + 1, value: { type: 'work', work: info.id } }))) return;
    inHome = [after + 1];
    cb.checked = true;
    where.hidden = true;
    status('첫 화면 스크롤에 넣었어요. 1~2분 뒤 반영돼요.', 6000);
  };
}

function enableEditing(token: string, on: boolean) {
  document.body.classList.toggle('editing', on);
  for (const el of document.querySelectorAll<HTMLElement>('[data-src][data-field]')) {
    if (el.dataset.kind === 'image') continue;
    if (on) {
      el.contentEditable = el.dataset.kind === 'md' ? 'true' : 'plaintext-only';
      el.oninput = () => {
        textInput(el);
        mark(el);
      };
      el.onfocus = () => {
        textFocus(el);
        showPanelFor(el);
      };
      el.onpaste = plainPaste;
      // 링크 안의 글자를 누르면 이동하지 않고 고치게
      el.closest('a')?.addEventListener('click', blockLink);
    } else {
      el.removeAttribute('contenteditable');
      el.oninput = null;
      el.onfocus = null;
      el.closest('a')?.removeEventListener('click', blockLink);
    }
  }
  document.querySelectorAll('.ed-imgbtn, .ed-addimg, .ed-imgtools, .ed-mini, .ed-settings, .ed-septools, .ed-listtools, .ed-note, .ed-newcard, .ed-metatools, .ed-cardtools, .ed-blktools, .ed-blkadd, .ed-other').forEach((b) => b.remove());
  document.querySelectorAll<HTMLElement>('figure[draggable="true"]').forEach((f) => (f.draggable = false));
  document.querySelectorAll('.ed-fallback').forEach((e) => e.classList.remove('ed-fallback'));
  panel.hidden = true;
  if (!on) return;
  addVideoTools(token);
  document.querySelectorAll<HTMLElement>('figure[data-img-src]').forEach((f) => addImageTools(token, f));
  for (const block of document.querySelectorAll<HTMLElement>('[data-add-image]')) {
    const btn = Object.assign(document.createElement('button'), { className: 'ed-addimg', textContent: '＋ 사진 추가' });
    btn.onclick = async () => {
      const file = await pickFile();
      if (!file) return;
      const src = block.dataset.addImage!;
      try {
        const { name, preview } = await uploadImage(token, src, file);
        const idx = Number(block.dataset.count ?? 0);
        const item: Record<string, string> = { file: name };
        if (block.dataset.presentation) item.presentation = block.dataset.presentation;
        setValue(src, ['images', idx], item);
        if (await saveAll(token)) {
          document.querySelectorAll<HTMLElement>(`[data-add-image="${src}"]`).forEach((b) => (b.dataset.count = String(idx + 1)));
          const fig = document.createElement('figure');
          fig.dataset.img = String(idx);
          fig.dataset.imgSrc = src;
          fig.dataset.imgBase = `images.${idx}`;
          fig.dataset.imgField = 'file';
          const containers = block.querySelectorAll<HTMLElement>('[data-rows]');
          (containers[containers.length - 1] ?? block).append(fig);
          fig.innerHTML = `<img src="${preview}" alt="" data-src="${src}" data-field="images.${idx}.file" data-kind="image">`;
          addImageTools(token, fig);
          relayout(block);
        }
      } catch (err: any) {
        status(`사진을 올리지 못했어요 (${err.message}).`, 8000);
      }
    };
    block.append(btn);
  }
  document.querySelectorAll<HTMLElement>('[data-ref]').forEach((b) => addRefButton(token, b));
  addGraphTools();
  addDiagramTools();
  addSepTools();
  initBlocks(token);
  addOtherLang(token);
  addListTools(token);
  addWorkButtons(token);
  addWorkMetaTools(token);
  addWorkCardTools(token);
}

function addSectionButtons() {
  // 관리자 화면의 자세한 입력 칸으로 가는 버튼 (연도, 발표 이력 같은 항목)
  for (const el of document.querySelectorAll<HTMLElement>('[data-edit]')) {
    const [col, id] = el.dataset.edit!.split('/');
    const a = Object.assign(document.createElement('a'), {
      className: 'edit-btn',
      href: `${ADMIN}#/collections/${col}/entries/${id}`,
      textContent: '자세히',
      title: '관리자 화면에서 모든 항목 고치기',
    });
    el.prepend(a);
  }
}

export function startEditor(token: string) {
  document.body.classList.add('is-admin');
  addSectionButtons();
  bar = document.createElement('div');
  bar.className = 'admin-bar';
  bar.innerHTML = `
    <label class="ed-toggle"><input type="checkbox"> 편집 모드</label>
    <button class="ed-save" disabled>저장</button>
    <span class="ed-status"></span>
    <button class="ed-designbtn">사이트 디자인</button>
    <a href="${SITE_BASE}/works/">+ 작품 추가</a>
    <a href="${ADMIN}">관리자 화면</a>
    <button class="ed-logout" title="이 브라우저에서 로그아웃">로그아웃</button>`;
  document.body.append(bar);
  buildPanel();
  const dp = buildDesignPanel();
  bar.querySelector<HTMLButtonElement>('.ed-designbtn')!.onclick = () => (dp.hidden = !dp.hidden);
  const toggle = bar.querySelector<HTMLInputElement>('.ed-toggle input')!;
  const remember = sessionStorage.getItem('site-editor-on') === '1';
  toggle.checked = remember;
  if (remember) enableEditing(token, true);
  toggle.onchange = () => {
    sessionStorage.setItem('site-editor-on', toggle.checked ? '1' : '0');
    enableEditing(token, toggle.checked);
  };
  bar.querySelector<HTMLButtonElement>('.ed-save')!.onclick = () => saveAll(token);
  bar.querySelector<HTMLButtonElement>('.ed-logout')!.onclick = () => {
    if (count() && !confirm('저장하지 않은 수정이 있어요. 로그아웃할까요?')) return;
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem('sveltia-cms.user');
    location.reload();
  };
  document.addEventListener('keydown', (e) => {
    if (!document.body.classList.contains('editing')) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undoRedo(e.shiftKey);
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      undoRedo(true);
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveAll(token);
    }
  });
  window.addEventListener('beforeunload', (e) => {
    if (count()) e.preventDefault();
  });
}

export function showLogin() {
  const box = document.createElement('div');
  box.className = 'ed-login';
  box.innerHTML = `
    <form>
      <strong>관리자 로그인</strong>
      <p>GitHub에서 만든 열쇠(토큰)를 붙여 넣으세요. 이 브라우저에만 저장돼요.</p>
      <input type="password" placeholder="github_pat_…" autocomplete="off" required>
      <div><button type="submit">로그인</button> <button type="button" class="ed-cancel">닫기</button></div>
      <p class="ed-msg"></p>
    </form>`;
  document.body.append(box);
  const form = box.querySelector('form')!;
  box.querySelector<HTMLButtonElement>('.ed-cancel')!.onclick = () => box.remove();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const token = form.querySelector('input')!.value.trim();
    const msg = box.querySelector<HTMLElement>('.ed-msg')!;
    msg.textContent = '확인하는 중…';
    try {
      const repo = await gh(token, '');
      if (!repo.permissions?.push) throw new Error('이 열쇠로는 저장소를 고칠 수 없어요 (Contents: Read and write 확인).');
      localStorage.setItem(TOKEN_KEY, token);
      sessionStorage.setItem('site-editor-on', '1');
      location.replace(location.pathname + location.hash);
    } catch (err: any) {
      msg.textContent = err.status === 401 ? '열쇠가 맞지 않아요.' : err.message;
    }
  };
}
