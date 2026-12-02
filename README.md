# 누끾기 (nukkikki) · 누끼피디아

[Live Demo](https://matsul.web.app/) · [GitHub](https://github.com/kds020902/Computer-Vision) · [평가 결과](#성능-평가-및-검증) · [로컬 실행](#로컬-실행-및-빌드)

별도의 서버나 프로그램 설치 없이 웹 브라우저만으로 상품 이미지의 배경을 제거하고, 그 결과를 컴퓨터 비전 기반 퀴즈 게임으로 확장한 웹 애플리케이션입니다. OpenCV.js (WebAssembly)와 Web Worker를 활용해 모든 영상 처리를 브라우저 내부에서 실시간으로 수행합니다.

최신 웹 브라우저(Chrome, Edge, Safari, Firefox)를 지원합니다.

## 최근 업데이트
- **누끼피디아 상품 도감 개편**: 원하는 힌트를 자유롭게 선택하는 방식, 힌트·정답 연동 가산/감점 점수 규칙, OpenCV 스펙 카드를 추가했습니다.
- **검증 및 배포 자동화**: 단위 테스트 19종, Playwright E2E 46개 항목, OpenCV.js SHA-256 무결성 검증 및 GitHub Actions 기반 Firebase Hosting 자동 배포를 구성했습니다.
- **실사 정량 평가 완료**: COCO 2017 val 실사 이미지 15장 기준 `B0`~`B3` 변형별 IoU·F1 측정과 실패 사례 4건 분석을 문서화했습니다.

## 시작하기
별도 설치 없이 [matsul.web.app](https://matsul.web.app/)에 접속해 바로 사용할 수 있습니다.

화면 좌측 상단에서 **누끾기(상품 배경 제거)** 모드와 **누끼피디아(배경 퀴즈 · 상품 도감)** 모드를 자유롭게 전환할 수 있습니다.

## 주요 기능

### 누끾기 (상품 배경 제거)
- **사각형 ROI 기반 자동 분리**: 상품 주변에 사각형 영역을 그리면 OpenCV.js의 `cv.grabCut` 알고리즘이 전경(상품)과 배경을 자동으로 분리합니다.
- **브러시 보정 (Refinement strokes)**: 경계가 깔끔하지 않은 영역에 전경/배경 보정 스트로크를 덧칠해 정확도를 높일 수 있습니다.
- **배경 합성 및 PNG 내보내기**: 추출된 상품을 투명 배경, 단색 배경, 또는 사용자 지정 이미지 배경과 합성해 PNG 파일로 즉시 저장합니다.
- **멈춤 없는 UI**: 무거운 OpenCV 연산을 별도 **Web Worker**에서 비동기로 실행해 계산 중에도 화면 반응을 유지합니다.

### 누끼피디아 (배경 퀴즈 · 상품 도감)
- **배경 복원 출제 (`cv.inpaint`)**: 누끼 결과를 반대로 활용해 상품을 지우고, 빈 영역을 주변 배경으로 자연스럽게 메운 이미지로 퀴즈를 출제합니다.
- **자유 선택 힌트**: 플레이어가 윤곽선(contours), 대표 색상(dominant colors), 실루엣, 부분 패치 등 OpenCV 기반 힌트를 원하는 순서로 열어 사라진 상품을 추리합니다.
- **점수 시스템 & 스펙 카드**: 힌트 선택과 정답 여부에 따라 점수가 가산/감점되며, 상품별 OpenCV 스펙 카드를 확인할 수 있습니다.

## 조작 방법
- 이미지 업로드 또는 샘플 선택 → 작업 캔버스에 로드
- 상품 주변 드래그 → 사각형 ROI 지정 및 `GrabCut` 실행
- 전경/배경 보정 브러시 칠하기 → 마스크 경계 미세 조정
- 배경 옵션 선택(투명 · 단색 · 이미지) → 결과 미리보기 및 PNG 다운로드
- 좌측 상단 모드 전환 → `누끾기` ↔ `누끼피디아` 이동

## 성능 평가 및 검증

### 실사 이미지 정량 평가 (COCO 2017 val, 15장)
| 단계 | 적용 방식 | IoU | F1 |
| :--- | :--- | :---: | :---: |
| `B0` | 사각형 지정 (1회 반복) | 0.863 | 0.921 |
| `B1` (기본) | 사각형 지정 (3회 반복) | 0.854 | 0.914 |
| **`B2` (보정)** | **B1 + 전경/배경 보정 스트로크** | **0.896** | **0.944** |
| **`B3` (후처리)** | **B2 + 3×3 후처리** | **0.896** | **0.944** |

- 실패 사례 4건과 평가 이미지 출처는 `product-bg-remover/evaluation/failures.csv` 및 `sources.csv`에 문서화되어 있습니다.

### 자동 검증 항목
- **단위 테스트 (`npm test`)**: 19개 항목 (라벨, 좌표, ROI, 합성, 파일 체크, 라벨 해시, 퀴즈 규칙)
- **Worker 실행 검증 (`scripts/p0_grabcut_check.mjs`)**: Web Worker 내 실제 `cv.grabCut` 호출 확인 (`evidence/p0-grabcut-check.json`)
- **E2E 테스트 (`npm run e2e`)**: 프로덕션 빌드 대상 Headless Chromium Playwright 46개 항목 및 출력 PNG 픽셀 검증 (`evidence/e2e-result.json`)
- **무결성 검증**: 빌드 시 OpenCV.js 4.13.0 파일의 SHA-256 체크섬(`CHECKSUMS.json`) 자동 검증

## 데이터 및 개인정보
- 모든 이미지 분석(`cv.grabCut`, `cv.inpaint`, 힌트 추출)과 PNG 합성은 **사용자 브라우저 내부에서만 로컬로 실행**됩니다.
- 사용자가 업로드한 이미지는 외부 서버로 전송되거나 저장되지 않습니다.

## 로컬 실행 및 빌드
메인 웹 앱은 `product-bg-remover/` 디렉터리에 있습니다.

```bash
cd product-bg-remover
npm ci
npm run dev
```

프로덕션 빌드 및 로컬 미리보기(`http://localhost:4173`):

```bash
npm run build
npx vite preview
```

테스트 및 정량 평가 실행 (평가는 Python 3.10+ 및 `requirements-eval.txt` 필요):

```bash
npm test
node scripts/p0_grabcut_check.mjs
npm run e2e

# 실사 평가 및 제출 패키지 생성
node scripts/run_eval.mjs --variants B0,B1,B2,B3 --runs 3
python scripts/evaluate_masks.py
python scripts/make_submission.py
```

## 저장소 구조
```text
.
├── .github/workflows/       # CI 및 Firebase Hosting 자동 배포 워크플로우
├── product-bg-remover/      # 메인 웹 앱 (TypeScript, Vite, OpenCV.js 4.13.0)
│   ├── src/                 # core/, opencv/, workers/, main.ts, quiz-ui.ts, samples.ts
│   ├── tests/               # 단위 테스트 (19개)
│   ├── scripts/             # E2E, Worker 체크, 실사 평가, 제출 패키징 스크립트
│   ├── evaluation/          # 실사 평가 결과, failures.csv, sources.csv
│   ├── evidence/            # 자동 검증 리포트 JSON
│   └── docs/                # 진행 현황(STATUS.md) 및 보고서·발표 문서
└── object-cutout/           # 초기 Python/OpenCV 프로젝트 스켈레톤
```

## 라이선스 및 서드파티 출처
- **OpenCV.js 4.13.0**: Apache License 2.0
- **샘플 및 평가 이미지**: COCO 2017 / Flickr / CC 라이선스 출처 준수 (`product-bg-remover/evaluation/sources.csv` 참고)
- 본 저장소의 소스 코드에 MIT License를 적용할 경우, 루트 `LICENSE` 파일의 저작권자를 본인 계정(`Copyright (c) 2026 kds020902`)으로 지정해 함께 배포하세요.
