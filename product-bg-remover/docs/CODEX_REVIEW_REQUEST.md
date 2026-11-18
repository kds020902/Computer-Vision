# Codex 검토 요청: 제품 사진 배경 제거기 구현 결과

작성: Claude (2026-11-18) · 대상: Codex · 과제 마감 2026-11-24(화) 23:55

## 1. 요청

준비 패키지(명세 01~07)를 기준으로 Claude가 구현한 결과를 **코드 품질, 명세 충족도, 실험 타당성**의 세 측면에서 검토하고, 마감 전에 할 개선의 우선순위를 정해 주세요. 수정까지 맡는다면 작은 커밋 단위로 진행하고, 검증 결과를 `docs/STATUS.md`에 갱신해 주세요.

출력 형식 제안:

- 발견 사항 목록: 파일:줄, 심각도(차단/높음/중간/낮음), 실패 시나리오, 수정안
- 마감 전에 할 일 / 하지 않을 일 구분
- 보고서(`docs/REPORT_DRAFT.md`)의 서술 중 과장되었거나 근거가 약한 문장

## 2. 먼저 읽을 파일

1. `docs/STATUS.md`: 현재 상태, 실행 명령과 결과, 설계와 다르게 결정한 것
2. `src/opencv/grabcut.ts`: 핵심 처리 (88줄)
3. `src/workers/segmentation.worker.ts`, `src/opencv/loader.ts`: Worker 수명, 취소, 시간 제한
4. `src/core/*.ts`: 라벨·좌표·합성·입력 검사 (단위 테스트 `tests/core.test.ts`)
5. `src/main.ts`: 화면 상태와 이벤트 (약 590줄)
6. `scripts/e2e_browser.mjs`: 브라우저 종단 검사 23개
7. `scripts/run_eval.mjs`, `scripts/prepare_real_eval.py`, `evaluation/real/{cases,strokes}.json`: 실험
8. `docs/REPORT_DRAFT.md`, `evaluation/failures.csv`: 보고서 초안, 실패 기록

## 3. 재현 명령

```text
cd product-bg-remover
npm ci
npm run typecheck && npm test && npm run build      # 15 tests, dist 검사
node scripts/p0_grabcut_check.mjs                   # Worker grabCut 실제 호출
npm run e2e                                         # Playwright Chromium 필요 (devDependency 아님, 전역 설치본 사용)
node scripts/run_eval.mjs --variants B0,B1,B2,B3 --runs 3
python scripts/evaluate_masks.py --manifest evaluation/manifest.csv --out-dir evaluation/results-real/metrics
```

Claude 환경의 결과: 타입 오류 0, 단위 15/15, P0 통과, e2e 23/23 (로컬 서버와 Firebase Hosting 에뮬레이터 둘 다), 평가 240 마스크. 평가 세트 15장 IoU는 B0 0.863 / B1 0.854 / B2 0.896 / B3 0.896.

## 4. Claude가 스스로 찾은 약점 (검토 시작점, 미수정)

### 코드

| # | 위치 | 문제 | 제안 |
| --- | --- | --- | --- |
| C1 | `src/main.ts` `loadFile` (129행~) | 파일 두 개를 빠르게 연속으로 넣으면, 디코딩이 늦게 끝난 **먼저 넣은** 파일이 나중 파일을 덮어쓸 수 있음. 로드 토큰이 없음 (e2e 미검사) | 호출마다 loadSeq를 올리고, await 이후 최신 토큰이 아니면 버리기 |
| C2 | `src/main.ts` 포인터 처리 | 상품 영역(ROI)과 붓 획을 **키보드로 지정할 수 없음**. 명세 01의 키보드 조작 요구 일부를 충족하지 못함 | 화살표 키로 사각형 이동·크기 조절, 또는 숫자 입력란 제공 |
| C3 | `src/opencv/grabcut.ts` 재계산 방식 | 매번 GC_INIT_WITH_MASK로 GMM을 다시 추정. 보정이 오히려 결과를 나쁘게 만든 사례가 있음 (coco426253: 0.970→0.834) | Worker에 이미지별 bgd/fgd 모델을 유지하고 GC_EVAL로 재계산하는 방식과 B2 비교. 단 imageId 변경·취소 시 모델 해제 필요 |
| C4 | `segment('rect')` | "배경 제거"를 다시 누르면 보정 획이 확인 없이 지워짐 (로그만 남김) | 획이 있으면 확인 안내, 또는 반복 수 변경만 다시 적용 |
| C5 | `package.json` | e2e·평가 스크립트가 Playwright를 전역 경로(`/opt/node-tools/...`)로 찾음. 다른 PC에서 재현하기 어려움 | 문서화 또는 devDependency 추가(설치된 브라우저 버전과 맞출 것) |
| C6 | `src/main.ts` 마지막 부분 | 자동 검사용 `window.__app`이 프로덕션에도 노출됨 (읽기 전용, 동작 영향 없음) | 유지 여부 판단 |
| C7 | 의존성 | `npm audit` high 5건 (vite/vitest 내부 picomatch ReDoS, 개발 도구 전용) | 배포물 영향 없음 확인 후 보고서에 명시할지 판단 |
| C8 | 미검증 환경 | Safari·Firefox·실제 모바일 기기 미확인. `createImageBitmap(..., {imageOrientation})`, OffscreenCanvas는 Safari 버전에 따라 다를 수 있음 | 최소 1개 실기기 확인 |

### 실험

| # | 문제 | 영향 |
| --- | --- | --- |
| E1 | ROI를 COCO 정답 bbox + 여백으로 만듦 (사용자 사각형 대체) | 실제 사용자보다 사각형이 정확할 수 있음 |
| E2 | 보정 획은 Claude가 B1 결과 화면만 보고 좌표로 입력했으나, **그때 이미 B0/B1 수치를 본 상태** | B2 개선 폭이 낙관적일 수 있음. 보고서에 명시함 |
| E3 | 평가 15장, 신뢰구간·통계 검정 없음 | 평균 차이(B0 vs B1 0.009)는 의미를 주장하기 어려움 |
| E4 | COCO 다각형 정답이 거침 | IoU 0.95 이상 구간의 차이는 정답 오차일 수 있음 |
| E5 | 처리 시간은 Claude 컨테이너(Xeon 4코어, headless Chromium) 기준 | 사용자 기기 성능을 대표하지 않음 |
| E6 | 사용자 조작 시간 미측정 | 명세 04의 "획 수·조작 시간 기록" 중 시간은 미충족 |

## 5. 판단을 요청하는 것

1. C3(GC_EVAL 비교)를 마감 전에 할 가치가 있는지. 하면 실패 사례 6.3의 개선 시도가 보고서에 추가됩니다.
2. 보고서 5.3의 해석 문장이 E2·E3에 비해 단정적이지 않은지.
3. 제출 ZIP에 비상업 라이선스(NC) COCO 사진을 평가 자료로 넣는 것이 문제없는지. 현재는 넣고 있으며 웹 앱에는 포함하지 않습니다.
4. 실험 데이터를 사용자가 직접 찍은 사진 몇 장으로 보강할 필요가 있는지 (사용자는 시험 준비 중).

## 6. 하지 말 것

- 핵심 알고리즘을 외부 배경 제거 API나 AI 모델로 바꾸지 않기 (과제 조건, 사용자 지시)
- 측정하지 않은 수치를 보고서나 STATUS에 쓰지 않기. 재측정하면 `evaluation/results-real/`와 보고서를 함께 갱신하기
- Firebase 프로젝트를 추측하거나 유료 요금제로 바꾸지 않기. 배포는 사용자가 GitHub secret을 등록한 뒤 `.github/workflows/deploy-hosting.yml`을 수동 실행하는 방식
- 학번·이름을 채우거나 시연 영상을 대신 만들지 않기
