import { getCollection, getEntry, type CollectionEntry } from 'astro:content';

export type Work = CollectionEntry<'works'>;
export type Series = CollectionEntry<'series'>;

/** 작품 전체: 최신 연도 먼저, 같은 해 안에서는 order 순.
 *  withPrivate 이면 비공개(draft) 작업도 넣어요 — 작업 목록·작품 페이지에서 편집하는 사람에게만 보이게 쓸 때 */
export async function allWorks(withPrivate = false) {
  const works = await getCollection('works', (w) => withPrivate || !w.data.draft);
  // 같은 해 안에서는 list_order(작업 목록에서 끌어서 정한 순서) 순, 없으면 맨 뒤
  const key = (w: Work) => w.data.list_order ?? Infinity;
  return works.sort((a, b) => b.data.year - a.data.year || key(a) - key(b) || (a.data.order ?? 0) - (b.data.order ?? 0) || a.id.localeCompare(b.id));
}

export async function allSeries() {
  const s = await getCollection('series');
  return s.sort((a, b) => a.data.order - b.data.order);
}

/** 묶음 안 작품: order가 있으면 그 순서(연작), 없으면 연도순 */
export function worksIn(works: Work[], seriesId: string) {
  return works
    .filter((w) => w.data.series === seriesId)
    .sort(
      (a, b) =>
        (a.data.order ?? Infinity) - (b.data.order ?? Infinity) || a.data.year - b.data.year,
    );
}

export async function themeList() {
  const home = await getEntry('pages', 'home');
  return home?.data.themes ?? [];
}
