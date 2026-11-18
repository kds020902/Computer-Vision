# 진행 상태

기준일: 2026-11-18 · 담당: Claude (Claude Code, 클라우드 세션) · 저장소: `kds020902/Computer-Vision` (비공개) `main` 브랜치, 폴더 `product-bg-remover/`

## 요약

| 단계 | 상태 | 근거 |
| --- | --- | --- |
| P0 OpenCV.js·GrabCut 실제 호출 | **완료** | `evidence/p0-grabcut-check.json` (pass: true) |
| P1 기본 분할 (F01~F04, F06, F10, F11) | **완료** | `evidence/e2e-result.json` |
| P2 보정·합성 (F05, F07~F09) | **완료** | 같은 파일, PNG 픽셀 검사 포함 |
| P3 실사 평가 (IoU/F1/시간, B0~B3, 실패 4건) | **완료** | `evaluation/results-real/`, `evaluation/failures.csv` |
| P4 통합·배포 | **로컬·에뮬레이터 완료, 실제 배포 미완료** | Firebase 인증·프로젝트 ID 없음 (아래 "사용자 행동") |
| P5 제출 준비 | **초안 완료** | `docs/REPORT_DRAFT.md`, `docs/PRESENTATION_SCRIPT.md`, `scripts/make_submission.py` |
| 학번·이름·얼굴 녹화·LMS 제출 | **사용자 행동 필요** | 에이전트가 대신할 수 없음 |

## 구현한 기능 (F01~F12)

- F01 런타임: 전용 Worker에서 `importScripts('/vendor/opencv/opencv.js')`, 함수·상수 존재 확인, 준비 전 처리 버튼 비활성, 실패 표시.
- F02 입력: 파일 선택·드래그·샘플 4개(합성 2, CC BY/BY-SA 사진 2), 시그니처 검사(PNG/JPEG/WebP), 빈 파일·15 MB 초과·1600만 픽셀 초과·디코딩 실패 거부, 방향 반영 디코딩, 긴 변 1200 px 축소, 입력/작업 크기 표시.
- F03 ROI: 방향 무관 드래그, 레터박스 보정 좌표 변환, 정수·범위 제한, 2 px 미만·사진 전체·바깥 배경 1% 미만 거부, 가장자리 접촉 경고, ROI 변경 시 결과·획 초기화.
- F04 GrabCut: RGBA→RGB(`COLOR_RGBA2RGB`), `GC_INIT_WITH_RECT`, 반복 1~5회(기본 3), `cv.setRNGSeed(12345)`(이 빌드에서 지원 확인), 라벨 0~3 검증.
- F05 보정: 살리기=GC_FGD, 지우기=GC_BGD, 반경 2~60 px, 획 취소·모두 지우기, 재계산 = ROI 결과 라벨 + 전체 획으로 seed 재구성 후 `GC_INIT_WITH_MASK`(전경·배경 표본 존재 검사). Worker는 상태를 보관하지 않음(모델 매번 재추정) — 결정 기록 참고.
- F06 원본/결과/마스크 탭, 마스크 PNG 저장, 원본으로 되돌리기.
- F07 투명: RGB=원본, A=마스크×원래 알파. 체크무늬는 화면 캔버스에만. 저장 직전 PNG 재디코딩해 크기·알파 일치 확인.
- F08 단색, F09 이미지 배경(cover 중앙 자르기), 새 상품 사진에서도 배경 유지(UI에 안내).
- F10 처리 중 중복 실행 방지, 취소=Worker 종료·재시작, 60초 제한, jobId/imageId로 오래된 응답 무시, 실패 시 원본·이전 결과 보존.
- F11 실행 설정 JSON(OpenCV 버전, ROI, 반복, 초기화 모드, 획, 시간, 라벨 수, UA), 처리 시간 표시.
- F12 프로덕션 빌드 + 로컬 HTTP + Firebase Hosting 에뮬레이터에서 같은 흐름 확인. 실제 Firebase 배포는 미완료.

## 실행한 명령과 결과 (2026-11-18, 이 컨테이너: Linux x86_64, Xeon 2.1 GHz 4코어, Node 22.23.4, Chromium 153 headless)

| 명령 | 결과 |
| --- | --- |
| `npm run typecheck` | 오류 0 |
| `npm test` | 15/15 통과 |
| `npm run build` | 성공, `verify_dist.mjs`: 11 files, opencv.js SHA-256 일치, 비공개 파일 없음 |
| `node scripts/p0_grabcut_check.mjs` | pass, grabCut 28 ms(96×96), 마스크 CV_8UC1·값 0~3, 모델 1×65 CV_64FC1, INIT_WITH_MASK·EVAL·delete OK |
| `npm run e2e` (로컬 정적 서버) | 23/23 통과 |
| `BASE_URL=http://127.0.0.1:5000 npm run e2e` (Firebase Hosting 에뮬레이터, firebase-tools 15.36.0, `--project demo-product-bg-remover`) | 23/23 통과 → `evidence/e2e-result-firebase-emulator.json` |
| `node scripts/run_eval.mjs --variants B0,B1 --runs 3`, `--variants B2,B3 --runs 3` | 20장×4조건×3회 = 240 마스크 |
| `python scripts/evaluate_masks.py --manifest evaluation/manifest.csv --out-dir evaluation/results-real/metrics` | 아래 표 |
| `python scripts/make_submission.py` | 초안 ZIP 생성(422 files, 33 MB, 저장소 밖 `../outputs/`), 학번·이름·영상 누락 표시 |

## 실험 결과 (실측, 평가 세트 15장 macro 평균)

| 조건 | IoU | F1 | 처리 시간 중앙값 |
| --- | --- | --- | --- |
| B0 ROI, 1회 | 0.863 | 0.921 | 545 ms |
| B1 ROI, 3회 | 0.854 | 0.914 | 1025 ms |
| B2 B1 + 획 | 0.896 | 0.944 | 821 ms |
| B3 B2 + 3×3 | 0.896 | 0.944 | 827 ms |

개발 세트 5장 IoU: 0.839 / 0.853 / 0.911 / 0.912. 같은 조건 3회 실행 마스크는 모두 동일(RNG seed 고정). 처리 시간 = Worker 내 GrabCut+후처리(warm).

데이터: COCO 2017 val 20장(개발 5/평가 15), 정답 = COCO 사람 작성 마스크. ROI = COCO bbox + 여백(시뮬레이션). 획 = Claude가 B1 오버레이만 보고 입력(정답 미표시). **편향 주의**: 획을 정할 때 이미 B0/B1 수치를 본 상태였음. 조작 시간 미측정.

실패 4건: `evaluation/failures.csv` + `evaluation/results-real/failures/*.png` (PDA 색 유사, 반사체+반복 악화, **보정 후 악화 1건(개선 실패)**, 흰 그릇).

## 변경 파일 (주요)

`index.html`, `src/**`, `tests/core.test.ts`, `tests/browser-inputs/*`, `public/vendor/opencv/{opencv.js,LICENSE.txt,VERSION.txt}`, `public/samples/*`, `scripts/{p0_grabcut_check,e2e_browser,static_server,verify_dist,run_eval,capture_screens}.mjs`, `scripts/{check_png,to_gray_masks,prepare_real_eval,make_submission}.py`, `evaluation/{real/,results-real/,manifest.csv,failures.csv,sources.csv}`, `evidence/*`, `docs/{STATUS,REPORT_DRAFT,PRESENTATION_SCRIPT}.md`, `docs/실행방법.txt`, `docs/images/*`, `firebase.json`, `package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`, `.gitignore`.

준비 패키지 원본은 첫 커밋(687b0fc)에 그대로 보존. 이후 바꾼 준비 파일: `firebase.json`(rewrite 제거, assets 캐시), `evaluation/sources.csv`·`failures.csv`(빈 양식에 실측 기록), `.gitignore`, 이 STATUS. `CHECKSUMS.json`은 준비 단계 기준이라 갱신하지 않음.

## 설계와 다르게 결정한 것

| 결정 | 이유 |
| --- | --- |
| `firebase.json`의 `"**" → /index.html` rewrite 제거 | 에뮬레이터에서 `/vendor/opencv/missing.js`가 HTML 200으로 응답함을 확인(명세 05가 경고한 문제). 앱은 단일 페이지라 클라이언트 라우팅 불필요. 제거 후 404 확인 |
| Worker를 상태 없이 운영, 재계산마다 GC_INIT_WITH_MASK | 획 취소·메모리 해제가 단순. 단점: GMM 재추정으로 보정이 악화될 수 있음(실패 사례 3). GC_EVAL 비교는 미실시 |
| 실사 데이터 = COCO 2017 val | 사용자 직접 촬영본 없음. 사람이 만든 독립 정답과 이미지별 라이선스가 있음. 상품 전용 촬영 사진보다 배경이 복잡하다는 한계 |
| OpenCV LICENSE → LICENSE.txt | 에뮬레이터가 확장자 없는 파일에 content-type을 붙이지 않음 |
| 평가 마스크를 1채널 PNG로 저장 | 처음에 RGBA로 저장해 평가 도구가 알파(전부 255)를 읽어 **잘못된 수치(IoU≈0.24)** 가 나왔음. 원인 확인 후 `to_gray_masks.py`로 고치고 재측정. 잘못된 수치는 어디에도 쓰지 않음 |

## 알려진 문제·한계

- `npm audit`: 개발 의존성(vite/vitest 내부 picomatch ReDoS) high 5건. 브라우저 배포물에는 포함되지 않음. 수정판은 메이저 다운그레이드를 요구해 보류.
- Node에서 `require(opencv.js)` 후 초기화가 끝나지 않는 것처럼 보였던 문제는 thenable 모듈을 Promise로 resolve한 테스트 코드 탓으로 판단(P0 스크립트에서 같은 함정 재현·수정). 앱은 브라우저 전용이라 영향 없음.
- 실제 모바일 기기·Safari·Firefox에서는 확인하지 않음(Chromium headless, 390 px 뷰포트만).
- 처리 시간은 이 컨테이너 기준. 사용자 기기에서 다를 수 있음.
- 원본 해상도 출력, feather는 미구현(선택 확장).

## 사용자 행동이 필요한 것

1. **Firebase 배포**(아래 중 하나): (a) 이 세션에 쓸 수 있는 Firebase 프로젝트 ID와 CI 토큰/서비스 계정 제공, 또는 (b) 본인 PC에서 `npm ci && npm run build && npx firebase-tools login && npx firebase-tools deploy --only hosting --project <프로젝트ID>` 실행. 무료 Spark 요금제로 충분하며 요금제 변경 불필요.
2. 보고서·제출 ZIP의 **학번·이름** 입력: `python scripts/make_submission.py --student-id <학번> --name <이름> --video <영상경로>`.
3. **본인 얼굴이 나오는 5~10분 시연 영상** 녹화(대본: `docs/PRESENTATION_SCRIPT.md`).
4. 보고서의 생성형 AI 사용 내역 표 확인·수정, 배포 URL 기입.
5. LMS 실제 제출 위치 확인 후 2026-11-24(화) 23:55까지 제출.

## 다음 작업 (선택)

- 배포 후 실제 URL로 `BASE_URL=<url> npm run e2e` 재실행, STATUS에 URL·시각 기록.
- GC_EVAL 재계산 비교 실험(실패 사례 3 개선 시도).
