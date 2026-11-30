// 누끼피디아 "도감 카드" 스펙: OpenCV로 잰 상품 모양·색 수치를 사람이 읽는 단서로 바꾸는 순수 규칙 (DOM·WASM 없음, 단위 테스트 대상).
// 원시 수치는 src/opencv/quiz-specs.ts의 measureSpecs()가 Worker 안에서 계산한다.

/** OpenCV로 측정한 원시 수치. 모든 비율은 0~1. */
export interface RawSpecs {
  /** 상품 면적 / 사진 전체 면적 (countNonZero) */
  areaRatio: number;
  /** 가장 큰 외곽선의 boundingRect 가로 / 세로 */
  aspect: number;
  /** 원형도 4πA / P² (contourArea, arcLength). 원 = 1, 정사각형 ≈ 0.785 */
  circularity: number;
  /** 직사각형 채움도 A / A_minAreaRect (minAreaRect). 회전한 직사각형도 ≈ 1 */
  rectangularity: number;
  /** 볼록 채움도 A / A_hull (convexHull). 오목한 곳이 없으면 1 */
  solidity: number;
  /** approxPolyDP(ε = 둘레 2%)로 단순화한 꼭짓점 수 */
  vertices: number;
  /** 상품 내부 Canny 에지 픽셀 비율 */
  edgeDensity: number;
  /** 상품 픽셀 평균 밝기 0~255 (그레이) */
  brightness: number;
}

export type SpecId = 'size' | 'aspect' | 'roundness' | 'corners' | 'solidity' | 'texture' | 'brightness';

export interface SpecCard {
  id: SpecId;
  /** 카드 제목 (닫혀 있을 때도 보임) */
  label: string;
  /** 열었을 때 보이는 범주 단서 */
  value: string;
  /** 열었을 때 작게 보이는 실측 수치 */
  detail: string;
  /** 어떤 OpenCV 함수로 쟀는지 (보고서·툴팁용) */
  source: string;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

function band<T>(x: number, cuts: readonly number[], names: readonly T[]): T {
  for (let i = 0; i < cuts.length; i++) if (x < cuts[i]) return names[i];
  return names[names.length - 1];
}

/** 원시 수치를 카드 7장으로 변환한다. 순서는 화면 격자 순서다. */
export function describeSpecs(s: RawSpecs): SpecCard[] {
  const aspect = s.aspect > 0 && Number.isFinite(s.aspect) ? s.aspect : 1;
  return [
    {
      id: 'size', label: '크기 비중', source: 'countNonZero',
      value: band(s.areaRatio, [0.1, 0.25, 0.45], ['아주 작게 찍힘', '작게 찍힘', '보통', '크게 찍힘']),
      detail: `사진의 ${pct(s.areaRatio)}`,
    },
    {
      id: 'aspect', label: '체형', source: 'boundingRect',
      value: aspectText(aspect),
      detail: `가로:세로 = ${aspect >= 1 ? `${aspect.toFixed(2)} : 1` : `1 : ${(1 / aspect).toFixed(2)}`}`,
    },
    {
      id: 'roundness', label: '둥근 정도', source: 'contourArea · arcLength · minAreaRect',
      value: roundnessText(s.circularity, s.rectangularity),
      detail: `원형도 ${s.circularity.toFixed(2)} (원 = 1) · 직사각형 채움 ${pct(s.rectangularity)}`,
    },
    {
      id: 'corners', label: '꼭짓점', source: 'approxPolyDP',
      value: s.vertices <= 3 ? '삼각형에 가까움' : s.vertices === 4 ? '사각형에 가까움' : s.vertices <= 8 ? `모서리 약 ${s.vertices}개` : '곡선이 많음',
      detail: `단순화한 꼭짓점 ${s.vertices}개`,
    },
    {
      id: 'solidity', label: '오목함', source: 'convexHull',
      value: band(s.solidity, [0.75, 0.9], ['움푹·돌출이 많음', '살짝 오목함', '꽉 찬 덩어리']),
      detail: `볼록 채움도 ${pct(s.solidity)}`,
    },
    {
      id: 'texture', label: '표면 무늬', source: 'Canny',
      value: band(s.edgeDensity, [0.04, 0.12], ['매끈함', '무늬 조금', '무늬·글자 많음']),
      detail: `경계선 밀도 ${pct(s.edgeDensity)}`,
    },
    {
      id: 'brightness', label: '밝기', source: 'cvtColor(GRAY) · mean',
      value: band(s.brightness, [70, 170], ['어두운 편', '중간 밝기', '밝은 편']),
      detail: `평균 밝기 ${Math.round(s.brightness)} / 255`,
    },
  ];
}

// 실사 GrabCut 마스크로 조정한 기준 (2026-11-30, 퀴즈 5문제 실측):
// 직사각형(휴대폰 지갑 1.34:1, 직사각형 채움 0.82)이 '정사각형·둥그스름'으로 나오던 문제 → 체형 3단계, 원형도 단독 판정 대신 직사각형 채움도 우선.
function aspectText(a: number): string {
  const r = a >= 1 ? a : 1 / a;
  const dir = a >= 1 ? '가로' : '세로';
  if (r < 1.15) return '정사각형에 가까움';
  return r < 1.6 ? `${dir}로 약간 긴 모양` : `${dir}로 긴 모양`;
}

function roundnessText(circularity: number, rectangularity: number): string {
  if (circularity >= 0.86) return '거의 원형';
  if (rectangularity >= 0.8) return '각진 직사각형에 가까움';
  return band(circularity, [0.35, 0.7], ['들쭉날쭉함', '보통', '둥그스름함']);
}

/** 원시 수치 계산식 (Worker와 테스트가 같은 식을 쓰도록 분리). */
export function circularityOf(area: number, perimeter: number): number {
  if (!(perimeter > 0) || !(area > 0)) return 0;
  return Math.min(1, (4 * Math.PI * area) / (perimeter * perimeter));
}

export function rectangularityOf(area: number, rectArea: number): number {
  if (!(rectArea > 0) || !(area > 0)) return 0;
  return Math.min(1, area / rectArea);
}

export function solidityOf(area: number, hullArea: number): number {
  if (!(hullArea > 0) || !(area > 0)) return 0;
  return Math.min(1, area / hullArea);
}
