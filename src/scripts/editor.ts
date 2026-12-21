// 사이트에서 바로 고치기 (편집 모드)
// - 로그인(GitHub 토큰)한 브라우저에서만 동작합니다. 방문자에게는 불러오지도 않아요.
// - [data-src][data-field] 가 달린 글자·사진을 화면에서 바로 고치고, '저장'을 누르면
//   GitHub 저장소의 원본 파일(content/…)을 고쳐 커밋합니다. 1~2분 뒤 사이트에 반영돼요.
import { parseDocument } from 'yaml';
import TurndownService from 'turndown';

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
  | { t: 'del'; arr: Path; index: number };
const ops = new Map<string, Op[]>(); // 파일 → 바꿀 것들 (순서대로)
const DESIGN = 'content/pages/design.md';

const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', emDelimiter: '*' });
td.keep(['span', 'font', 'u', 'mark']); // 색을 입힌 글자 등은 그대로 남김

function fieldPath(el: HTMLElement): Path {
  const parts: Path = el.dataset.field!.split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p));
  if (el.dataset.bi) parts.push(lang);
  return parts;
}
function valueOf(el: HTMLElement) {
  if (el.dataset.kind === 'md') return td.turndown(el.innerHTML).trim() + '\n';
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
  el.classList.add('ed-dirty');
}
const count = () => [...ops.values()].reduce((n, l) => n + l.length, 0);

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
              if (o.value === '' || o.value === '\n' || o.value === null) doc.deleteIn(o.path);
              else doc.setIn(o.path, o.value);
            } else {
              const seq: any = doc.getIn(o.arr, true);
              if (!seq?.items) continue;
              if (o.t === 'del') seq.items.splice(o.index, 1);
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
    f.dataset.img = String(map(Number(f.dataset.img)));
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
const pickFile = () =>
  new Promise<File | null>((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
async function uploadImage(token: string, mdPath: string, file: File) {
  const dir = mdPath.replace(/\/[^/]+$/, '');
  const base = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'image';
  const name = `${base}-${Date.now().toString(36)}.webp`;
  status('사진을 줄여서 올리는 중…');
  const bytes = await toWebp(file);
  await putFile(token, `${dir}/${name}`, b64encode(bytes), `사진 올림: ${dir}/${name}`);
  return { name, preview: URL.createObjectURL(new Blob([bytes], { type: 'image/webp' })) };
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
const styleKey = (el: HTMLElement) => `${el.dataset.src}#${el.dataset.field}`;
function sameEls(el: HTMLElement) {
  return document.querySelectorAll<HTMLElement>(`[data-src="${el.dataset.src}"][data-field="${el.dataset.field}"]`);
}
function setStyle(prop: string, value: unknown, css: Record<string, string>) {
  if (!target) return;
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
      if (cmd === 'link') {
        const href = prompt('링크 주소', 'https://');
        if (href) document.execCommand('createLink', false, href);
      } else document.execCommand(cmd);
      mark(target);
    };
  });
  panel.querySelector<HTMLInputElement>('.ed-selcolor')!.onchange = (e) => {
    if (!target) return;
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
    </div>`);
  document.body.append(dp);
  dp.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-g]').forEach((inp) => {
    inp.addEventListener(inp.type === 'color' ? 'input' : 'change', () => {
      const k = inp.dataset.g!;
      const v = inp.type === 'number' ? Number(inp.value) : inp.value;
      if (k === 'font') root.style.fontFamily = FONTS[v as keyof typeof FONTS];
      if (k === 'size') root.style.fontSize = v + 'px';
      if (k === 'color') root.style.setProperty('--fg', String(v));
      if (k === 'muted') root.style.setProperty('--muted', String(v));
      if (k === 'background') root.style.setProperty('--bg', String(v));
      setValue(DESIGN, ['global', k], v);
    });
  });
  dp.querySelector<HTMLButtonElement>('.ed-close')!.onclick = () => (dp.hidden = true);
  return dp;
}

// ───── 사진 도구 ─────
function addImageTools(token: string, fig: HTMLElement) {
  const tools = h(`
    <div class="ed-imgtools">
      <label title="크기">크기 <input type="range" min="20" max="100" step="5"></label>
      <button data-al="left" title="왼쪽">⇤</button><button data-al="center" title="가운데">↔</button><button data-al="right" title="오른쪽">⇥</button>
      <button data-mv="-1" title="앞으로">↑</button><button data-mv="1" title="뒤로">↓</button>
      <button data-rep>바꾸기</button><button data-del title="이 사진 빼기">삭제</button>
    </div>`);
  fig.prepend(tools);
  const range = tools.querySelector<HTMLInputElement>('input')!;
  range.value = String(Math.round(parseFloat(fig.style.maxWidth) || 100));
  const src = () => fig.dataset.imgSrc!;
  const idx = () => Number(fig.dataset.img);
  const apply = (w: number, al?: string) => {
    fig.style.flex = `0 0 ${w}%`;
    fig.style.maxWidth = `${w}%`;
    if (al) {
      fig.style.marginLeft = al === 'left' ? '0' : 'auto';
      fig.style.marginRight = al === 'right' ? '0' : 'auto';
    }
  };
  range.oninput = () => {
    apply(Number(range.value));
    setValue(src(), ['images', idx(), 'width'], Number(range.value) === 100 ? null : Number(range.value));
  };
  tools.querySelectorAll<HTMLButtonElement>('[data-al]').forEach((b) => {
    b.onclick = () => {
      apply(Number(range.value), b.dataset.al);
      setValue(src(), ['images', idx(), 'align'], b.dataset.al === 'center' ? null : b.dataset.al);
    };
  });
  tools.querySelector<HTMLButtonElement>('[data-rep]')!.onclick = async () => {
    const img = fig.querySelector('img')!;
    const file = await pickFile();
    if (!file) return;
    try {
      const { name, preview } = await uploadImage(token, src(), file);
      img.srcset = '';
      img.src = preview;
      setValue(src(), ['images', idx(), 'file'], name);
      img.classList.add('ed-dirty');
      status('사진을 올렸어요. 저장을 누르면 반영돼요.', 6000);
    } catch (err: any) {
      status(`사진을 올리지 못했어요 (${err.message}).`, 8000);
    }
  };
  tools.querySelectorAll<HTMLButtonElement>('[data-mv]').forEach((b) => {
    b.onclick = async () => {
      const from = idx();
      const to = from + Number(b.dataset.mv);
      const total = Number(document.querySelector<HTMLElement>(`[data-add-image="${src()}"]`)?.dataset.count ?? 999);
      if (to < 0 || to >= total) return;
      const other = document.querySelector<HTMLElement>(`figure[data-img-src="${src()}"][data-img="${to}"]`);
      if (!(await structural(token, src(), { t: 'move', arr: ['images'], from, to }))) return;
      renumber(src(), (i) => (i === from ? to : i === to ? from : i));
      if (other) {
        // 화면에서도 두 사진 자리를 바꿔요
        const mark = document.createComment('');
        fig.replaceWith(mark);
        other.replaceWith(fig);
        mark.replaceWith(other);
      } else status('순서를 바꿨어요. 1~2분 뒤 새로 고치면 보여요.', 6000);
    };
  });
  tools.querySelector<HTMLButtonElement>('[data-del]')!.onclick = async () => {
    if (!confirm('이 사진을 작품에서 뺄까요? (사진 파일은 저장소에 남아요)')) return;
    const i = idx();
    if (!(await structural(token, src(), { t: 'del', arr: ['images'], index: i }))) return;
    fig.remove();
    renumber(src(), (n) => (n > i ? n - 1 : n));
    document.querySelectorAll<HTMLElement>(`[data-add-image="${src()}"]`).forEach((b) => (b.dataset.count = String(Number(b.dataset.count) - 1)));
  };
}

// ───── 머리글 링크 ─────
function addHeaderTools(token: string) {
  const who = document.querySelector<HTMLElement>('[data-links-src]');
  if (!who) return;
  const src = who.dataset.linksSrc!;
  for (const a of who.querySelectorAll<HTMLAnchorElement>('a[data-link]')) {
    const i = () => Number(a.dataset.link);
    const urlBtn = h(`<button class="ed-mini" title="${a.dataset.linkUrl}">주소</button>`);
    urlBtn.onclick = () => {
      const v = prompt('이 링크의 주소 (소개 페이지에 쓰여요)', a.dataset.linkUrl);
      if (v == null) return;
      a.dataset.linkUrl = v;
      urlBtn.title = v;
      setValue(src, ['links', i(), 'url'], v);
    };
    const delBtn = h(`<button class="ed-mini" title="링크 지우기">×</button>`);
    delBtn.onclick = async () => {
      if (!confirm('이 링크를 지울까요?')) return;
      const n = i();
      if (!(await structural(token, src, { t: 'del', arr: ['links'], index: n }))) return;
      a.nextElementSibling?.matches('br') && a.nextElementSibling.remove();
      urlBtn.remove();
      delBtn.remove();
      a.remove();
      for (const x of who.querySelectorAll<HTMLElement>('a[data-link]')) {
        const k = Number(x.dataset.link);
        if (k > n) {
          x.dataset.link = String(k - 1);
          const lab = x.querySelector<HTMLElement>('[data-field]');
          if (lab) lab.dataset.field = `links.${k - 1}.label`;
        }
      }
    };
    a.after(urlBtn, delBtn);
  }
  const add = h(`<button class="ed-mini ed-addlink">+ 링크</button>`);
  add.onclick = async () => {
    const label = prompt('보이는 글자 (예: Instagram @livefdbck)');
    if (!label) return;
    const href = prompt('주소', 'https://') ?? '';
    const n = who.querySelectorAll('a[data-link]').length;
    setValue(src, ['links', n], { label, url: href });
    if (await saveAll(token)) {
      const a = h(`<a href="#" data-link="${n}" data-link-url="${href}"><span data-src="${src}" data-field="links.${n}.label" data-kind="plain">${label.replace(/</g, '&lt;')}</span></a>`);
      add.before(a, document.createElement('br'));
    }
  };
  who.append(add);
}

function enableEditing(token: string, on: boolean) {
  document.body.classList.toggle('editing', on);
  for (const el of document.querySelectorAll<HTMLElement>('[data-src][data-field]')) {
    if (el.dataset.kind === 'image') continue;
    if (on) {
      el.contentEditable = el.dataset.kind === 'md' ? 'true' : 'plaintext-only';
      el.oninput = () => mark(el);
      el.onfocus = () => showPanelFor(el);
      // 링크 안의 글자를 누르면 이동하지 않고 고치게
      el.closest('a')?.addEventListener('click', blockLink);
    } else {
      el.removeAttribute('contenteditable');
      el.oninput = null;
      el.onfocus = null;
      el.closest('a')?.removeEventListener('click', blockLink);
    }
  }
  document.querySelectorAll('.ed-imgbtn, .ed-addimg, .ed-imgtools, .ed-mini').forEach((b) => b.remove());
  panel.hidden = true;
  if (!on) return;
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
          fig.innerHTML = `<img src="${preview}" alt="" data-src="${src}" data-field="images.${idx}.file" data-kind="image">`;
          (block.querySelector('[data-imgs-for]') ?? block).append(fig);
          addImageTools(token, fig);
        }
      } catch (err: any) {
        status(`사진을 올리지 못했어요 (${err.message}).`, 8000);
      }
    };
    block.append(btn);
  }
  addHeaderTools(token);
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
    <a href="${ADMIN}#/collections/works/new">+ 작품 추가</a>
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
