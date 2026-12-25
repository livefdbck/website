// 작품·시리즈 파일에 어떤 항목을 적을 수 있는지 정하는 곳입니다.
// 항목 설명은 README.md 를 보세요. 필수 항목이 빠지면 사이트를 만들 때 오류로 알려 줍니다.
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

/** 한국어·영어 한 쌍. 한쪽만 있어도 됩니다. */
const bi = z.object({ ko: z.string().optional(), en: z.string().optional() });

// 주제어 id (home.md 의 themes 에 있는 것: feedback, eternity, transformation, balance … 계속 늘릴 수 있어요)
const themeName = z.string();

const works = defineCollection({
  // content/works/<폴더>/index.md 하나가 작품 하나
  loader: glob({
    pattern: '*/index.md',
    base: './content/works',
    generateId: ({ entry }) => entry.split('/')[0],
  }),
  schema: ({ image }) =>
    z.object({
      title: bi,
      year: z.number(),
      series: z.string().optional(),
      theme: themeName.optional(),
      related_themes: z.array(themeName).default([]),
      forms: z.array(z.string()).default([]),
      materials: bi,
      dimensions: bi.optional(),
      venue: bi.optional(), // 이 작업을 전시·공연한 곳 (예: OCI 미술관, 서울)
      duration: bi.optional(),
      video_work: z.boolean().optional(), // 영상 작업이면 길이(duration) 칸이 보여요
      presentations: z
        .array(
          z.object({
            id: z.string(),
            year: z.number(),
            kind: z.string(),
            title: bi.optional(), // 전시명 / 공연명
            venue: bi,
            city: bi.optional(),
            performers: z.array(z.object({ name: bi, role: bi.optional() })).default([]),
          }),
        )
        .default([]),
      images: z
        .array(
          z.object({
            file: image().optional(), // 비어 있으면 그 사진만 안 보이고 사이트는 그대로 만들어져요
            presentation: z.string().optional(),
            caption: bi.optional(),
            credit: z.string().optional(),
            width: z.number().min(10).max(400).optional(), // 본문 폭 대비 % (100 넘으면 화면 폭까지)
            align: z.enum(['left', 'center', 'right']).optional(),
            pair: z.boolean().optional(), // true 이면 앞 사진과 나란히
            gap: z.number().optional(), // 나란히 놓인 앞 사진과의 간격 (px)
            cover: z.boolean().optional(), // true 이면 작업 목록 썸네일
          }),
        )
        .default([]),
      videos: z
        .array(z.object({ youtube: z.string(), presentation: z.string().optional(), caption: bi.optional() }))
        .default([]),
      cover: image().optional(),
      featured: z.boolean().default(false),
      order: z.number().optional(),
      list_order: z.number().optional(), // 작업 목록(연도별)에서의 순서. 편집 모드에서 끌어서 바꿔요
      related_series: z.array(z.string()).default([]),
      recent: z.boolean().default(false),
      draft: z.boolean().default(false), // true 이면 사이트에 안 보임 (숨김)
      text: bi.optional(), // 작품 설명 (마크다운). 첫 화면에도 쓰여요
      // 작품 페이지 본문 순서. 없으면 글 → 발표별 영상·사진 → 나머지 순서로 보여요.
      // text(main: true 는 위의 text), 추가 글, 사진(images 번호), 영상(videos 번호), 발표 제목
      blocks: z
        .array(
          z.union([
            z.object({ type: z.literal('text'), main: z.boolean().optional(), text: bi.optional(), hidden: z.boolean().optional() }),
            z.object({ type: z.literal('image'), i: z.number(), hidden: z.boolean().optional() }),
            z.object({ type: z.literal('video'), j: z.number(), hidden: z.boolean().optional() }),
            z.object({ type: z.literal('presentation'), id: z.string(), hidden: z.boolean().optional() }),
          ]),
        )
        .optional(),
    }),
});

const series = defineCollection({
  loader: glob({ pattern: '*.md', base: './content/series' }),
  schema: z.object({
    title: bi,
    theme: themeName.optional(), // 주된 주제어 (있으면 첫 화면에서 그 주제어 아래에 보임)
    parent: z.string().optional(), // 상위 묶음 (예: audio-feedback → feedback-systems)
    order: z.number().default(100), // 첫 화면·목록에서의 순서 (작을수록 위)
    tentative: z.boolean().default(false), // 이름이 가칭이면 true
    text: bi.optional(), // 설명글 (마크다운)
  }),
});

const flowItem = (image: any) =>
  z.union([
    z.object({ type: z.literal('text'), text: z.string() }),
    z.object({ type: z.literal('heading'), heading: bi }),
    z.object({ type: z.literal('work'), work: z.string(), presentation: z.string().optional(), sep: z.boolean().optional() }),
    z.object({ type: z.literal('series'), series: z.string(), sep: z.boolean().optional() }),
    z.object({ type: z.literal('image'), image: image(), caption: bi.optional(), width: z.number().optional(), align: z.enum(['left', 'center', 'right']).optional() }),
    z.object({ type: z.literal('diagram'), diagram: z.enum(['research', 'loop']) }),
  ]);

/** 글자 꾸미기 (편집 모드에서 정함) */
const textStyle = z.object({
  size: z.number().optional(), // px
  color: z.string().optional(),
  weight: z.enum(['normal', 'bold']).optional(),
  italic: z.boolean().optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
  font: z.enum(['sans', 'serif', 'mono']).optional(),
});

const pages = defineCollection({
  loader: glob({ pattern: '*.md', base: './content/pages' }),
  schema: ({ image }) =>
    z.object({
      title: bi,
      name: bi.optional(),
      disciplines: bi.optional(),
      links: z.array(z.object({ label: z.string(), url: z.string().default(''), header: z.boolean().optional() })).default([]), // header: true 이면 머리글에도 보여요
      year_labels: z.record(z.string(), z.string()).optional(), // 작업 목록의 연도 제목 바꾸기
      bio_title: bi.optional(), // 소개 페이지 바이오 제목
      contacts: z.array(z.object({ label: z.string(), value: z.string().default('') })).default([]), // 연락처 (소개 페이지)
      themes: z
        .array(z.object({ id: themeName, name: bi, summary: bi.optional() }))
        .default([]),
      graph: z.record(z.string(), z.string()).optional(),
      research_diagram: z.any().optional(), // 세 원 도표 설정·글자 (편집 모드 '도형 설정')
      loop_diagram: z.any().optional(), // 용(우로보로스) 도표 설정·글자
      graph_style: z
        .object({
          length: z.number().optional(), // 축 반 길이 (기본 400)
          stroke: z.number().optional(), // 선 두께
          speed: z.number().optional(), // 회전 속도 배율
          label_size: z.number().optional(),
          center_size: z.number().optional(),
          colors: z.record(z.string(), z.string()).optional(),
        })
        .optional(),
      flow: z.array(flowItem(image)).default([]),
      text: bi.optional(),
      global: z
        .object({
          font: z.enum(['sans', 'serif', 'mono']).optional(),
          size: z.number().optional(),
          color: z.string().optional(),
          background: z.string().optional(),
          muted: z.string().optional(),
        })
        .optional(),
      elements: z.record(z.string(), textStyle).optional(),
    }),
});

export const collections = { works, series, pages };
