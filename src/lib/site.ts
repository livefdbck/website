import { marked } from 'marked';

export type Lang = 'en' | 'ko';
export const langs: Lang[] = ['en', 'ko'];

/**
 * url('/works/', 'ko') → '/website/ko/works/' 처럼 사이트 기본 경로와 언어를 붙여 줍니다.
 * 영어가 기본 주소, 한국어는 /ko/ 아래에 있어요.
 */
export function url(path = '/', lang: Lang = 'en') {
  const b = import.meta.env.BASE_URL.replace(/\/$/, '');
  const p = path.startsWith('/') ? path : '/' + path;
  return b + (lang === 'ko' ? '/ko' : '') + p;
}

/** 현재 주소에서 언어와 언어를 뺀 경로를 알아냅니다. */
export function pathInfo(pathname: string): { lang: Lang; rest: string } {
  const b = import.meta.env.BASE_URL.replace(/\/$/, '');
  let rest = pathname.startsWith(b) ? pathname.slice(b.length) : pathname;
  if (rest === '/ko' || rest.startsWith('/ko/')) return { lang: 'ko', rest: rest.slice(3) || '/' };
  return { lang: 'en', rest: rest || '/' };
}

export type Bi = { ko?: string; en?: string } | undefined;

/** 한 쌍에서 지금 언어를 고르고, 없으면 다른 언어로 대신합니다. */
export function t(v: Bi, lang: Lang): string {
  if (!v) return '';
  // 한쪽 언어가 비어 있으면(빈 글자 포함) 다른 언어로 보여 줘요
  const ko = v.ko?.trim() ? v.ko : undefined, en = v.en?.trim() ? v.en : undefined;
  return (lang === 'ko' ? ko ?? en : en ?? ko) ?? '';
}

/** 화면에 고정으로 쓰이는 말 */
export const ui = {
  works: { en: 'Works', ko: '작업' },
  about: { en: 'About', ko: '소개' },
  comingSoon: { en: 'Coming soon', ko: '작품 준비 중' },
  year: { en: 'Year', ko: '연도' },
  form: { en: 'Form', ko: '형식' },
  materials: { en: 'Materials', ko: '재료' },
  dimensions: { en: 'Dimensions', ko: '크기' },
  venue: { en: 'Venue', ko: '장소' },
  duration: { en: 'Duration', ko: '길이' },
  series: { en: 'Project', ko: '프로젝트' },
  themes: { en: 'Themes', ko: '주제' },
  presentations: { en: 'Presentations', ko: '발표' },
  performedBy: { en: 'Performed by', ko: '퍼포먼스' },
  related: { en: 'Related', ko: '함께 얽힌 작품' },
  video: { en: 'Video documentation', ko: '영상 기록' },
  tentative: { en: '(working title)', ko: '(가칭)' },
  notFound: { en: 'Page not found', ko: '페이지를 찾을 수 없어요' },
  home: { en: 'Home', ko: '처음으로' },
} satisfies Record<string, { en: string; ko: string }>;

/**
 * 마크다운 본문을 "## ko" / "## en" 제목 기준으로 나눠 HTML 두 벌로 돌려줍니다.
 * 제목이 없으면 전체를 한국어 쪽에 둡니다.
 */
export function splitBilingual(body: string | undefined) {
  const out: { ko: string; en: string } = { ko: '', en: '' };
  body = body?.replace(/<!--[\s\S]*?-->/g, '');
  if (!body?.trim()) return out;
  const parts = body.split(/^##\s+(ko|en)\s*$/m);
  if (parts.length === 1) {
    out.ko = marked.parse(body, { async: false });
    return out;
  }
  for (let i = 1; i < parts.length; i += 2) {
    const lang = parts[i] as 'ko' | 'en';
    out[lang] = marked.parse(parts[i + 1] ?? '', { async: false });
  }
  return out;
}

/** 본문에서 지금 언어 부분만 HTML로. 없으면 다른 언어로 대신합니다. */
export function proseFor(body: string | undefined, lang: Lang) {
  const b = splitBilingual(body);
  return lang === 'ko' ? b.ko || b.en : b.en || b.ko;
}

/** 유튜브 주소에서 영상 id를 뽑습니다 (youtu.be/..., youtube.com/watch?v=...). */
export function youtubeId(link: string) {
  const u = new URL(link);
  if (u.hostname.includes('youtu.be')) return u.pathname.slice(1);
  return u.searchParams.get('v') ?? u.pathname.split('/').pop() ?? '';
}

// 형식: 이 순서대로 보여요
export const formNames: Record<string, { ko: string; en: string }> = {
  flat: { ko: '평면', en: '2D' },
  sculpture: { ko: '입체(조각)', en: 'Sculpture' },
  sound: { ko: '사운드', en: 'Sound' },
  installation: { ko: '설치', en: 'Installation' },
  video: { ko: '영상', en: 'Video' },
  performance: { ko: '퍼포먼스', en: 'Performance' },
};
export const formOrder = (forms: string[]) => {
  const keys = Object.keys(formNames);
  return [...forms].sort((a, b) => (keys.indexOf(a) + 1 || 99) - (keys.indexOf(b) + 1 || 99));
};

export const kindNames: Record<string, { ko: string; en: string }> = {
  installation: { ko: '설치', en: 'Installation' },
  performance: { ko: '퍼포먼스', en: 'Performance' },
  exhibition: { ko: '전시', en: 'Exhibition' },
};

/**
 * 사이트에서 바로 고치기(편집 모드)를 위한 표시.
 * src: 원본 파일 경로, field: 파일 안 항목 (언어는 편집할 때 붙음), kind: plain(한 줄) / md(문단) / image
 */
export function ed(src: string | undefined, field: string, kind: 'plain' | 'md' | 'image' | 'number' = 'plain', bilingual = true) {
  if (!src) return {};
  return { 'data-src': src, 'data-field': field, 'data-kind': kind, 'data-bi': bilingual ? '1' : undefined };
}

export const fontStacks = {
  sans: "system-ui, -apple-system, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif",
  serif: "'Nanum Myeongjo', 'AppleMyungjo', 'Noto Serif KR', Georgia, 'Times New Roman', serif",
  mono: "ui-monospace, 'SF Mono', Menlo, Consolas, 'D2Coding', monospace",
} as const;

type TextStyle = {
  size?: number; color?: string; weight?: 'normal' | 'bold'; italic?: boolean;
  align?: 'left' | 'center' | 'right'; font?: keyof typeof fontStacks;
};

/** 글자 꾸미기 한 묶음을 CSS 로 */
export function textStyleCss(s: TextStyle) {
  const out: string[] = [];
  if (s.size) out.push(`font-size:${s.size}px`);
  if (s.color) out.push(`color:${s.color}`);
  if (s.weight) out.push(`font-weight:${s.weight === 'bold' ? 700 : 400}`);
  if (s.italic !== undefined) out.push(`font-style:${s.italic ? 'italic' : 'normal'}`);
  if (s.align) out.push(`text-align:${s.align}`);
  if (s.font) out.push(`font-family:${fontStacks[s.font]}`);
  return out.join(';');
}

/** design.md 를 CSS 로: 사이트 전체 + 편집 모드에서 꾸민 글자들 */
export function designCss(design: { global?: any; elements?: Record<string, TextStyle> } | undefined) {
  if (!design) return '';
  const g = design.global ?? {};
  const root: string[] = [];
  if (g.color) root.push(`--fg:${g.color}`);
  if (g.background) root.push(`--bg:${g.background}`);
  if (g.muted) root.push(`--muted:${g.muted}`);
  if (g.font) root.push(`font-family:${fontStacks[g.font as keyof typeof fontStacks]}`);
  if (g.size) root.push(`font-size:${g.size}px`);
  // 작업 사이 구분선
  if (g.sep_width != null) root.push(`--sep-w:${g.sep_width}px`);
  if (g.sep_color) root.push(`--sep-c:${g.sep_color}`);
  if (g.sep_style) root.push(`--sep-s:${g.sep_style}`);
  if (g.sep_space != null) root.push(`--sep-space:${g.sep_space}rem`);
  if (g.sep_length != null) root.push(`--sep-len:${g.sep_length}%`);
  let css = root.length ? `html:root{${root.join(';')}}` : '';
  for (const [key, s] of Object.entries(design.elements ?? {})) {
    // 'src#field' 는 본문, 'src#field@header' 처럼 @ 가 붙으면 그 자리(머리글 등)에만 적용돼요
    const [src, rest] = key.split('#');
    const [field, scope] = (rest ?? '').split('@');
    const rule = textStyleCss(s);
    const where = scope ? `[data-scope="${scope}"]` : ':not([data-scope])';
    if (src && field && rule) css += `[data-src="${src}"][data-field="${field}"]${where}{${rule}}`;
  }
  return css;
}

/** 사진 크기·배치 */
/** 사진 크기·배치. width 는 본문 폭 기준 %, 100 을 넘으면 화면 폭까지 커져요 (가운데 정렬). */
export function imageBoxStyle(img: { width?: number; align?: string }) {
  const w = img.width ?? 100;
  if (w > 100) {
    const size = `min(${w}%, 100vw)`;
    return `flex:0 0 ${size};max-width:none;margin-left:calc(50% - ${size} / 2);margin-right:0`;
  }
  const ml = img.align === 'left' ? '0' : 'auto';
  const mr = img.align === 'right' ? '0' : 'auto';
  return `flex:0 1 ${w}%;max-width:${w}%;margin-left:${ml};margin-right:${mr}`;
}

/** 사진을 줄로 묶어요: pair 가 켜진 사진은 앞 사진과 같은 줄에 나란히 놓여요. */
export function groupRows<T extends { pair?: boolean }>(imgs: T[]): T[][] {
  const rows: T[][] = [];
  for (const img of imgs) {
    if (img.pair && rows.length) rows[rows.length - 1].push(img);
    else rows.push([img]);
  }
  return rows;
}
