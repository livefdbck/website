import type { Work } from './data';
import { kindNames, type Lang } from './site';

/**
 * 문서 형식 캡션을 만듭니다.
 * en: Title, materials, dimensions, year (Installation view at Venue, City) Performed by ...
 * ko: 〈제목〉, 재료, 크기, 연도 (설치 전경: 장소, 도시) 퍼포먼스: ...
 * 한국어 정보가 없으면 영어 캡션을 씁니다.
 */
export function caption(work: Work, presId: string | undefined, lang: Lang) {
  const d = work.data;
  const p = d.presentations.find((x) => x.id === presId);
  const useKo = lang === 'ko' && !!d.title.ko && !!d.materials.ko;
  const L: Lang = useKo ? 'ko' : 'en';
  const pick = (v?: { ko?: string; en?: string }) => (v ? (L === 'ko' ? v.ko ?? v.en : v.en ?? v.ko) : undefined);
  const title = L === 'ko' ? `〈${d.title.ko}〉` : d.title.en ?? d.title.ko ?? '';
  const parts = [pick(d.materials), pick(d.dimensions) ?? pick(d.duration), d.year].filter(Boolean).join(', ');
  let where = '';
  let perf = '';
  if (p) {
    const k = kindNames[p.kind] ?? { ko: p.kind, en: p.kind };
    const place = [pick(p.venue), pick(p.city)].filter(Boolean).join(', ');
    where = L === 'ko' ? ` (${k.ko} 전경: ${place})` : ` (${k.en} view at ${place})`;
    if (p.performers.length) {
      const names = p.performers.map((x) => pick(x.name)).filter(Boolean).join(', ');
      perf = L === 'ko' ? ` 퍼포먼스: ${names}` : ` Performed by ${names}`;
    }
  }
  return { title, rest: `, ${parts}${where}${perf}` };
}
