import { getCollection, getEntry, type CollectionEntry } from 'astro:content';

export type Work = CollectionEntry<'works'>;
export type Series = CollectionEntry<'series'>;

/** 작품 전체: 최신 연도 먼저, 같은 해 안에서는 order 순 */
export async function allWorks() {
  const works = await getCollection('works', (w) => !w.data.draft);
  return works.sort(
    (a, b) => b.data.year - a.data.year || (a.data.order ?? 0) - (b.data.order ?? 0),
  );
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
