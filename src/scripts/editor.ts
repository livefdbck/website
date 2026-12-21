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
type Change = { path: (string | number)[]; value: unknown };
const pending = new Map<string, Map<string, Change>>(); // 파일 → 항목 → 값

const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', emDelimiter: '*' });

function fieldPath(el: HTMLElement) {
  const parts: (string | number)[] = el.dataset.field!.split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p));
  if (el.dataset.bi) parts.push(lang);
  return parts;
}
function valueOf(el: HTMLElement) {
  if (el.dataset.kind === 'md') return td.turndown(el.innerHTML).trim() + '\n';
  return (el.innerText ?? '').replace(/\s*\n\s*/g, ' ').trim();
}
function mark(el: HTMLElement) {
  const src = el.dataset.src!;
  const path = fieldPath(el);
  if (!pending.has(src)) pending.set(src, new Map());
  pending.get(src)!.set(path.join('.'), { path, value: valueOf(el) });
  el.classList.add('ed-dirty');
  refresh();
}
function setValue(src: string, path: (string | number)[], value: unknown) {
  if (!pending.has(src)) pending.set(src, new Map());
  pending.get(src)!.set(path.join('.'), { path, value });
  refresh();
}
const count = () => [...pending.values()].reduce((n, m) => n + m.size, 0);

async function saveAll(token: string) {
  status('저장하는 중…');
  try {
    for (const [src, changes] of pending) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const { sha, text } = await getFile(token, src);
          const m = text.match(/^---\n([\s\S]*?)\n?---\n?([\s\S]*)$/);
          if (!m) throw new Error(`${src}: 머리말(---)을 찾을 수 없어요`);
          const doc = parseDocument(m[1]);
          for (const c of changes.values()) {
            if (c.value === '' || c.value === '\n') doc.deleteIn(c.path);
            else doc.setIn(c.path, c.value);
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
    pending.clear();
    document.querySelectorAll('.ed-dirty').forEach((el) => el.classList.remove('ed-dirty'));
    refresh();
    status('저장했어요. 1~2분 뒤 사이트에 반영돼요.', 6000);
  } catch (e: any) {
    console.error(e);
    status(e.status === 401 ? '로그인이 만료됐어요. 다시 로그인해 주세요.' : `저장하지 못했어요 (${e.message}).`, 8000);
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

function enableEditing(token: string, on: boolean) {
  document.body.classList.toggle('editing', on);
  for (const el of document.querySelectorAll<HTMLElement>('[data-src][data-field]')) {
    if (el.dataset.kind === 'image') continue;
    if (on) {
      el.contentEditable = el.dataset.kind === 'md' ? 'true' : 'plaintext-only';
      el.oninput = () => mark(el);
      // 링크 안의 글자를 누르면 이동하지 않고 고치게
      el.closest('a')?.addEventListener('click', blockLink);
    } else {
      el.removeAttribute('contenteditable');
      el.oninput = null;
      el.closest('a')?.removeEventListener('click', blockLink);
    }
  }
  // 사진 바꾸기 버튼
  document.querySelectorAll('.ed-imgbtn, .ed-addimg').forEach((b) => b.remove());
  if (!on) return;
  for (const img of document.querySelectorAll<HTMLImageElement>('img[data-kind="image"]')) {
    const btn = Object.assign(document.createElement('button'), { className: 'ed-imgbtn', textContent: '사진 바꾸기' });
    btn.onclick = async (e) => {
      e.preventDefault();
      const file = await pickFile();
      if (!file) return;
      try {
        const { name, preview } = await uploadImage(token, img.dataset.src!, file);
        img.srcset = '';
        img.src = preview;
        setValue(img.dataset.src!, fieldPath(img), name);
        img.classList.add('ed-dirty');
        status('사진을 올렸어요. 저장을 누르면 반영돼요.', 6000);
      } catch (err: any) {
        status(`사진을 올리지 못했어요 (${err.message}).`, 8000);
      }
    };
    img.insertAdjacentElement('afterend', btn);
  }
  for (const block of document.querySelectorAll<HTMLElement>('[data-add-image]')) {
    const btn = Object.assign(document.createElement('button'), { className: 'ed-addimg', textContent: '＋ 사진 추가' });
    btn.onclick = async () => {
      const file = await pickFile();
      if (!file) return;
      const src = block.dataset.addImage!;
      try {
        const { name, preview } = await uploadImage(token, src, file);
        const idx = Number(block.dataset.count ?? 0) + pendingAdds(src);
        const item: Record<string, string> = { file: name };
        if (block.dataset.presentation) item.presentation = block.dataset.presentation;
        setValue(src, ['images', idx], item);
        const fig = document.createElement('figure');
        fig.innerHTML = `<img src="${preview}" alt="" class="ed-dirty">`;
        btn.before(fig);
        status('사진을 추가했어요. 저장을 누르면 반영돼요.', 6000);
      } catch (err: any) {
        status(`사진을 올리지 못했어요 (${err.message}).`, 8000);
      }
    };
    block.append(btn);
  }
}
const pendingAdds = (src: string) =>
  [...(pending.get(src)?.keys() ?? [])].filter((k) => /^images\.\d+$/.test(k)).length;
function blockLink(e: Event) {
  if (document.body.classList.contains('editing')) e.preventDefault();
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
    <a href="${ADMIN}#/collections/works/new">+ 작품 추가</a>
    <a href="${ADMIN}">관리자 화면</a>
    <button class="ed-logout" title="이 브라우저에서 로그아웃">로그아웃</button>`;
  document.body.append(bar);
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
