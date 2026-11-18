// One-click samples. Only files that may be redistributed are listed here (see evaluation/sources.csv).
export interface Sample { id: string; label: string; file: string; url: string; credit: string }

export const SAMPLES: Sample[] = [
  { id: 'synthetic-simple', label: '합성: 단순 배경', file: 'synthetic-simple.png', url: '/samples/synthetic-simple.png',
    credit: '기능 확인용 합성 그림 (Pillow 생성, 실제 사진 아님)' },
  { id: 'synthetic-cluttered', label: '합성: 복잡한 배경', file: 'synthetic-cluttered.png', url: '/samples/synthetic-cluttered.png',
    credit: '기능 확인용 합성 그림 (Pillow 생성, 실제 사진 아님)' },
  { id: 'photo-suitcase', label: '사진: 여행가방', file: 'photo-suitcase.jpg', url: '/samples/photo-suitcase.jpg',
    credit: '"Suitcase" by Hajime NAKANO (https://www.flickr.com/photos/jetalone/81948760), CC BY 2.0. COCO 2017 val 경유, 평가 세트에도 포함' },
  { id: 'photo-vase', label: '사진: 유리 화병', file: 'photo-vase.jpg', url: '/samples/photo-vase.jpg',
    credit: '"Peach Rose in Vase" by mikepedroncelli (https://www.flickr.com/photos/mikepedroncelli/83075908), CC BY-SA 2.0. COCO 2017 val 경유, 평가 세트에도 포함' },
];
