// One-click samples. Only files that may be redistributed are listed here (see evaluation/sources.csv).
export interface Sample { id: string; label: string; file: string; url: string; credit: string }

export const SAMPLES: Sample[] = [
  { id: 'synthetic-simple', label: '합성: 단순 배경', file: 'synthetic-simple.png', url: '/samples/synthetic-simple.png',
    credit: '기능 확인용 합성 그림 (Pillow 생성, 실제 사진 아님)' },
  { id: 'synthetic-cluttered', label: '합성: 복잡한 배경', file: 'synthetic-cluttered.png', url: '/samples/synthetic-cluttered.png',
    credit: '기능 확인용 합성 그림 (Pillow 생성, 실제 사진 아님)' },
];
