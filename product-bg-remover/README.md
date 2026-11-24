# 누끾기 (nukkikki) · 누끼피디아

제품 사진 배경 제거기(일반 모드 **누끾기**)와 그 결과를 이용한 게임(게임 모드 **누끼피디아**). 왼쪽 위 스위치로 모드를 바꿉니다.

컴퓨터비전응용 개인 미니프로젝트입니다. 상품을 감싸는 사각형을 그리면 **OpenCV GrabCut**이 배경을 분리하고, 살리기/지우기 획으로 보정해 다시 계산한 뒤 투명·단색·이미지 배경 PNG로 저장합니다. 처리는 브라우저의 Web Worker 안에서 OpenCV.js(WebAssembly)로 이루어지고 사진은 서버로 전송되지 않습니다. Firebase Hosting은 정적 파일만 제공합니다.

**현재 상태 (2026-11-18):** 앱 구현·브라우저 검증·실사 평가·보고서/발표 초안 완료. 배포 주소: **https://matsul.web.app** (Firebase Hosting). 학번·이름 입력과 얼굴이 나오는 시연 녹화는 사용자 행동이 필요합니다. 자세한 근거는 [docs/STATUS.md](docs/STATUS.md)에 있습니다.

## 확장 기능: 배경 퀴즈

배경 제거 결과로 상품을 `cv.inpaint`로 지운 "배경만 남은 사진"을 만들고, 무엇이 있었는지 맞히는 게임입니다. 힌트(윤곽선·대표 색·실루엣·일부 조각)는 순서대로 열리며 점수가 깎입니다. 성능 평가 대상은 아닙니다.

## 실행

```text
npm ci
npm run build        # 타입 검사 + Vite 빌드 + dist 검사(OpenCV.js SHA-256)
npx vite preview     # http://localhost:4173
```

개발 모드는 `npm run dev`입니다. `index.html`을 파일로 직접 열면 Worker가 동작하지 않으므로 HTTP 서버로 엽니다. 사용 순서와 문제 해결은 [docs/실행방법.txt](docs/실행방법.txt)를 참고하세요.

## 검증

| 명령 | 내용 |
| --- | --- |
| `npm test` | 단위 테스트 19개 (라벨·좌표·ROI·합성·파일 검사·라벨 해시·퀴즈 규칙) |
| `node scripts/p0_grabcut_check.mjs` | Worker에서 `cv.grabCut` 실제 호출 검사 → `evidence/p0-grabcut-check.json` |
| `npx playwright install chromium` 후 `npm run e2e` | 프로덕션 빌드를 headless Chromium으로 38개 항목 검사, 저장 PNG 픽셀 검사 → `evidence/e2e-result.json` |
| `node scripts/run_eval.mjs --variants B0,B1,B2,B3 --runs 3` | 실사 20장 평가 실행 |
| `python scripts/evaluate_masks.py --manifest evaluation/manifest.csv --out-dir evaluation/results-real/metrics` | IoU·F1·처리 시간 집계 |

e2e와 평가 실행에는 Playwright(Chromium)가 필요합니다. 평가 도구는 Python 3.10 이상과 Pillow를 사용합니다(`requirements-eval.txt`).

## 결과 요약 (실측, COCO 2017 val 실제 사진, 평가 세트 15장)

| 조건 | IoU | F1 |
| --- | --- | --- |
| B0 사각형, 반복 1회 | 0.863 | 0.921 |
| B1 사각형, 반복 3회 (앱 기본값) | 0.854 | 0.914 |
| B2 B1 + 보정 획 | 0.896 | 0.944 |
| B3 B2 + 3×3 후처리 | 0.896 | 0.944 |

실패 사례 4건(보정 후 오히려 나빠진 1건 포함)은 [evaluation/failures.csv](evaluation/failures.csv)에 있습니다. 데이터 출처와 라이선스는 [evaluation/sources.csv](evaluation/sources.csv)에 있습니다.

## 배포 (Firebase Hosting)

`firebase.json`은 `dist/`를 제공하며, 없는 파일은 404로 응답합니다. 방법은 두 가지입니다.

1. **GitHub Actions** (PC에 Node 설치 불필요): 저장소 Settings → Secrets and variables → Actions에서 secret `FIREBASE_SERVICE_ACCOUNT`(Firebase Hosting 관리자 권한 서비스 계정 JSON)와 variable `FIREBASE_PROJECT_ID`를 등록합니다. 그다음 Actions 탭에서 "Deploy product-bg-remover to Firebase Hosting"을 수동 실행합니다.
2. **로컬 CLI**: `npm run build`, `npx firebase-tools login`, `npx firebase-tools deploy --only hosting --project <프로젝트ID>`.

무료 Spark 요금제로 충분하며 다른 Firebase 서비스는 사용하지 않습니다.

## 문서

- [보고서 초안](docs/REPORT_DRAFT.md)(과제 목차 8개 항목), [발표 대본](docs/PRESENTATION_SCRIPT.md)
- 제출 ZIP: `python scripts/make_submission.py --student-id <학번> --name <이름> --video <시연.mp4>` → `../outputs/컴퓨터비전응용_학번_이름.zip`
- 준비 단계 명세: [기능](docs/01_SPEC.md) · [기술](docs/02_TECHNICAL.md) · [작업](docs/03_TASKS.md) · [평가](docs/04_EVALUATION.md) · [Firebase](docs/05_FIREBASE.md) · [제출](docs/06_SUBMISSION.md) · [근거](docs/07_SOURCES_DECISIONS.md)
- 작업 지침: [CLAUDE.md](CLAUDE.md), [AGENTS.md](AGENTS.md)

## 라이선스와 출처

OpenCV.js 4.13.0 (Apache 2.0, `public/vendor/opencv/LICENSE.txt`). 앱 샘플 사진: "Suitcase" by Hajime NAKANO (CC BY 2.0), "Peach Rose in Vase" by mikepedroncelli (CC BY-SA 2.0). 평가 이미지는 COCO 2017과 Flickr의 이미지별 라이선스를 따릅니다(비상업 라이선스 사진은 평가에만 사용).
