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
  return (lang === 'ko' ? v.ko ?? v.en : v.en ?? v.ko) ?? '';
}

/** 화면에 고정으로 쓰이는 말 */
export const ui = {
  works: { en: 'Works', ko: '작품' },
  about: { en: 'About', ko: '소개' },
  comingSoon: { en: 'Coming soon', ko: '작품 준비 중' },
  year: { en: 'Year', ko: '연도' },
  form: { en: 'Form', ko: '형식' },
  materials: { en: 'Materials', ko: '재료' },
  dimensions: { en: 'Dimensions', ko: '크기' },
  duration: { en: 'Duration', ko: '길이' },
  series: { en: 'Series', ko: '묶음' },
  themes: { en: 'Themes', ko: '주제어' },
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

export const formNames: Record<string, { ko: string; en: string }> = {
  sound: { ko: '사운드', en: 'Sound' },
  sculpture: { ko: '조각', en: 'Sculpture' },
  installation: { ko: '설치', en: 'Installation' },
  performance: { ko: '퍼포먼스', en: 'Performance' },
  video: { ko: '영상', en: 'Video' },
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
export function ed(src: string | undefined, field: string, kind: 'plain' | 'md' | 'image' = 'plain', bilingual = true) {
  if (!src) return {};
  return { 'data-src': src, 'data-field': field, 'data-kind': kind, 'data-bi': bilingual ? '1' : undefined };
}
