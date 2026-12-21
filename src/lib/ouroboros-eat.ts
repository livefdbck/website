// 용(우로보로스)이 자기 꼬리를 계속 먹는 움직임.
// 머리는 제자리에 두고, 몸통 무늬를 고리 모양을 따라 꼬리 쪽으로 밀어 입속으로 흘려보내요.
// 몸통 굵기(목은 굵고 꼬리는 가늘게)는 원래 그림 그대로 두고, 그 안의 비늘·가시·다리 무늬만 흘러가요.
// 그림 좌표: 420×420, 고리 중심 (210, 210). 각도는 오른쪽 0도에서 시계방향.
import band from './ouroboros-band.json';

const SIZE = 420;
const C = 210;
const HEAD0 = 141; // 입 (여기로 꼬리가 들어가요)
const HEAD1 = 178; // 목 뒤 (여기서 몸통이 나와요)
const A = HEAD1; // 몸통 시작 각도
const L = HEAD0 + 360 - HEAD1; // 몸통 길이 (도)
const W = 40; // 이음매를 부드럽게 섞는 길이 (도)
const LOOP = L - W; // 한 바퀴 무늬 길이
const FEATHER = 4; // 머리 경계를 부드럽게
const DPHI = 0.25; // 무늬 가로 간격 (도)
const UMIN = 0, UMAX = 2.4, DU = 0.02; // 몸통 굵기 대비 위치 (0 = 안쪽 가장자리, 1 = 바깥 가장자리)
// 다리 두 개는 제자리에 두고(몸통이 다리 사이로 미끄러져 지나가요), 흐르는 무늬에서는 빼요
const LEGS: [number, number][] = [[5, 50], [220, 252]];
const legAngle = (deg: number) => {
  let w = 0;
  for (const [a, b] of LEGS) {
    const d = deg < a - 3 ? deg + 360 : deg;
    w = Math.max(w, Math.min(1, (d - (a - 3)) / 3, (b + 3 - d) / 3));
  }
  return Math.max(0, w);
};

const wrap = (d: number) => ((d % 360) + 360) % 360;
const bandAt = (deg: number) => {
  const i = wrap(deg) / band.step;
  const i0 = Math.floor(i) % band.rin.length, i1 = (i0 + 1) % band.rin.length, f = i - Math.floor(i);
  const rin = band.rin[i0] * (1 - f) + band.rin[i1] * f;
  const rout = band.rout[i0] * (1 - f) + band.rout[i1] * f;
  return { rin, th: Math.max(4, rout - rin) };
};

export function makeEater(img: HTMLImageElement) {
  const src = document.createElement('canvas');
  src.width = src.height = SIZE;
  const sctx = src.getContext('2d', { willReadFrequently: true })!;
  sctx.drawImage(img, 0, 0, SIZE, SIZE);
  const orig = sctx.getImageData(0, 0, SIZE, SIZE).data;

  // 원래 그림에서 한 점 읽기 (부드럽게, 알파를 곱한 값으로)
  const sample = (x: number, y: number, out: Float32Array) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    out.fill(0);
    for (const [dx, dy, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]] as const) {
      const xx = x0 + dx, yy = y0 + dy;
      if (xx < 0 || yy < 0 || xx >= SIZE || yy >= SIZE || !w) continue;
      const k = (yy * SIZE + xx) * 4, a = orig[k + 3] / 255;
      out[0] += orig[k] * a * w; out[1] += orig[k + 1] * a * w; out[2] += orig[k + 2] * a * w; out[3] += a * w;
    }
  };

  // 1) 몸통을 펼친 무늬 (끝과 처음을 섞어서 끊김 없이 돌게)
  const cols = Math.round(LOOP / DPHI), rows = Math.round((UMAX - UMIN) / DU) + 1;
  const tex = new Float32Array(cols * rows * 4);
  const s1 = new Float32Array(4), s2 = new Float32Array(4);
  const at = (deg: number, u: number, out: Float32Array) => {
    const { rin, th } = bandAt(deg);
    const r = rin + u * th, t = (deg * Math.PI) / 180;
    if (r < 2) return out.fill(0);
    sample(C + r * Math.cos(t), C + r * Math.sin(t), out);
  };
  for (let c = 0; c < cols; c++) {
    const phi = c * DPHI;
    for (let rr = 0; rr < rows; rr++) {
      const u = UMIN + rr * DU, k = (rr * cols + c) * 4;
      at(A + phi, u, s1);
      if (phi < W) {
        at(A + LOOP + phi, u, s2);
        const t = phi / W;
        for (let j = 0; j < 4; j++) tex[k + j] = s1[j] * t + s2[j] * (1 - t);
      } else for (let j = 0; j < 4; j++) tex[k + j] = s1[j];
    }
  }

  // 2) 화면의 각 점이 몸통의 어디에 해당하는지 미리 계산
  const idx: number[] = [], rel: number[] = [], urow: number[] = [], keep: number[] = [], leg: number[] = [], clear: number[] = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const dx = x + 0.5 - C, dy = y + 0.5 - C, r = Math.hypot(dx, dy);
      const deg = wrap((Math.atan2(dy, dx) * 180) / Math.PI);
      const d = wrap(deg - A); // 목 뒤에서부터 잰 각도
      if (d >= L + FEATHER && d < 360 - FEATHER) continue; // 머리 (그대로)
      const { rin, th } = bandAt(deg);
      const u = (r - rin) / th;
      const lw = legAngle(deg) * (u < 0.25 ? 1 : u < 0.5 ? (0.5 - u) / 0.25 : 0);
      const body = d < L && d > FEATHER;
      if (u < UMIN) {
        if (lw <= 0 && body) clear.push(y * SIZE + x); // 다리 말고는 안쪽에 남을 것이 없어요
        continue; // 다리·발톱은 원래 그림 그대로
      }
      if (u > UMAX) {
        if (body) clear.push(y * SIZE + x); // 바깥쪽 원래 가시는 지워요 (흘러가는 가시만 보이게)
        continue;
      }
      // 머리 경계 근처는 원래 그림과 섞어요
      let w = 0;
      if (d > L) w = Math.min(1, (d - L) / FEATHER);
      else if (d > 360 - FEATHER) w = (360 - d) / FEATHER;
      else if (d < FEATHER) w = 1 - d / FEATHER;
      idx.push(y * SIZE + x);
      rel.push(d >= 360 - FEATHER ? d - 360 : d);
      urow.push(Math.round((u - UMIN) / DU));
      keep.push(w);
      leg.push(lw);
    }
  }
  const N = idx.length;
  const I = Int32Array.from(idx), REL = Float32Array.from(rel), UR = Int32Array.from(urow), KEEP = Float32Array.from(keep), LEG = Float32Array.from(leg);

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%' });
  const ctx = canvas.getContext('2d')!;
  const frame = ctx.createImageData(SIZE, SIZE);
  const out = frame.data;
  // 머리 쪽은 원래 그림 그대로
  out.set(orig);
  for (const q of clear) out[q * 4 + 3] = 0;

  /** offset: 몸통이 입 쪽으로 흘러간 양 (도) */
  const render = (offset: number) => {
    for (let n = 0; n < N; n++) {
      let phi = (REL[n] - offset) % LOOP;
      if (phi < 0) phi += LOOP;
      const k = (UR[n] * cols + Math.floor(phi / DPHI)) * 4;
      let a = tex[k + 3], r = tex[k], g = tex[k + 1], b = tex[k + 2];
      const w = KEEP[n];
      const p = I[n] * 4;
      if (w > 0) {
        const oa = orig[p + 3] / 255;
        r = r * (1 - w) + orig[p] * oa * w; g = g * (1 - w) + orig[p + 1] * oa * w; b = b * (1 - w) + orig[p + 2] * oa * w;
        a = a * (1 - w) + oa * w;
      }
      const lw = LEG[n];
      if (lw > 0) {
        // 제자리 다리를 위에 얹어요
        const la = (orig[p + 3] / 255) * lw;
        r = orig[p] * la + r * (1 - la); g = orig[p + 1] * la + g * (1 - la); b = orig[p + 2] * la + b * (1 - la);
        a = la + a * (1 - la);
      }
      if (a > 0.004) {
        out[p] = r / a; out[p + 1] = g / a; out[p + 2] = b / a; out[p + 3] = a * 255;
      } else out[p + 3] = 0;
    }
    ctx.putImageData(frame, 0, 0);
  };
  render(0);
  return { canvas, render, loop: LOOP };
}
