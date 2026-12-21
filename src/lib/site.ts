import { marked } from 'marked';

/** base('/works/') → '/website/works/' 처럼 사이트 기본 경로를 붙여 줍니다. */
export function url(path = '/') {
  const b = import.meta.env.BASE_URL.replace(/\/$/, '');
  return b + (path.startsWith('/') ? path : '/' + path);
}

export type Bi = { ko?: string; en?: string } | undefined;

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
  installation: { ko: '설치', en: 'Installation view' },
  performance: { ko: '퍼포먼스', en: 'Performance view' },
  exhibition: { ko: '전시', en: 'Exhibition view' },
};
