# 진행 상태

기준일: 2026-11-18 · 담당: Claude (Claude Code, 클라우드 세션) · 저장소: `kds020902/Computer-Vision` (비공개) `main`, 폴더 `product-bg-remover/`

## 2026-11-30 누끼피디아 상품 도감 개편 (로컬 구현 및 검증)

- 사용자 제작 요청에 따라 중앙 상품 카드와 2열 자유 선택 힌트로 개편. 기존 시각 단서 4개와 OpenCV 상품 정보 7개(크기 비중·체형·둥근 정도·꼭짓점·오목함·표면 무늬·밝기)를 연결했다. 상품 정보 측정·문구 변환 모듈은 Claude가 작성했고, Codex가 Worker와 UI에 연결했다.
- 0점 시작, 새 힌트 공개 +1점, 모든 유효 추측(정답 포함) +1점. 이미 연 단서는 추가 비용 없음. 오답 기록·정답 시 5단계 자체 등급·정답 공개 확인창·종료 후 전체 도감 공개 및 입력 잠금·다음 문제를 구현했다. 정답 보기로 종료하면 기존 점수를 유지하고 등급을 부여하지 않는다.
- 랜덤 문제는 5개를 섞어 한 순환 안에 중복 없이 출제하고 순환 경계의 연속 중복도 피한다. 일반 배경 제거 모드는 유지했다. 보고서·PDF 갱신과 Firebase 재배포는 이 확인에 포함하지 않는다.
- Windows 로컬 확인: 단위 23/23, 타입 검사·프로덕션 빌드·배포 파일 검사 통과. Chromium 153 실제 브라우저 회귀 50/50 통과(390px 화면 가로 넘침 없음, 기존 PNG 픽셀 검증·Worker 취소·메모리 회귀 포함). 기록은 기존 배포 증거와 분리한 `evidence/quiz-dossier/e2e-result.json`에 저장했다.
- 후속 변경(다음 문제 버튼 잠금·중복 없는 셔플·가이드 설명)은 최종 빌드 및 단위 23/23 재확인 뒤 6회 연속 플레이로 추가 확인했다. 첫 5문제 중복 없음, 다음 문제 초기 점수 0, 힌트 1개+정답 추측 1회의 2점, 11개 카드와 모든 실측값 정상, 페이지 오류 0건. `evidence/quiz-dossier/quiz-next-and-specs.json` 참고.
- 합성 사각형(20×12픽셀, 밝기 180)·빈 마스크로 Worker 수치를 검증했다. 면적 비율 0.078125, 종횡비 1.6667, 꼭짓점 4, solidity 1, 내부 에지 비율 0, 평균 밝기 180을 확인했다. 이는 함수 검증용 합성 입력이며 실사 분할 성능으로 집계하지 않는다. `evidence/quiz-dossier/specs-synthetic.json` 참고.
- 데스크톱·모바일 화면은 `evidence/quiz-dossier/quiz-desktop.png`, `quiz-mobile.png`, 정답 공개 화면은 `quiz-solved.png`에 저장했다. 착안 출처 및 생성형 AI 사용 내역은 사용자 지시대로 추가하지 않았다.

## 2026-11-25 영역 지정 버튼 2단계, 상단 박스 높이 통일 (사용자 요청)

- 사진을 올려도 영역 지정이 켜지지 않음. "배경 제거"를 누르면 영역 지정이 켜지고 같은 크기의 버튼이 "제거하기"로 바뀜(사각형이 있어야 활성). "제거하기"로 GrabCut 실행 후 "배경 제거"로 복귀. Esc로 끄기, "영역" 도구·수치 입력도 켬. 결과가 있을 때 다시 돌리려면 두 번 누름(켜기 → 제거하기).
- 상단 박스 3개(영역 지정·사진·저장) 높이를 가운데 사진 박스 높이로 통일(좌우는 내용이 길면 박스 안에서 스크롤). 안내 메시지는 고정 높이 칸이라 박스 높이가 변하지 않음. 측정 757/757/757 px(1366×900).
- 확인: e2e 46/46(로컬), 배포 12e639d(Actions run 45529046950) 후 라이브 e2e 46/46.

## 2026-11-25 사진 입력을 가운데 상자로 이동 (사용자 요청) + 사용자 직접 수정 반영

- 사용자가 GitHub 웹에서 직접 문구를 수정함(744346d, 6cd3499, 0ef388e, cfd7435: 안내 문구·로그·배경 안내). Claude 변경을 그 위에 rebase해 사용자 수정을 보존.
- 왼쪽 "사진 넣기" 칸 삭제. 가운데 사진 상자: 비어 있을 때 클릭 → 파일 창, 끌어놓기, Ctrl+V 이미지 붙여넣기(입력칸에 붙여넣을 때와 게임 모드에서는 무시). 사진이 들어간 뒤 상자 클릭·드래그는 영역 지정/브러시 전용(파일 창 안 열림). 샘플 버튼 4개는 범례 줄 오른쪽(760 px 미만에서만 줄바꿈). 새 안내 문구는 추가하지 않음.
- 붙여넣기 처리기가 문서 자체가 대상일 때 오류를 내던 결함을 검사 중 발견해 수정.
- 확인: e2e 45/45(로컬), 배포 6c3d214(Actions run 45527552560) 후 라이브 e2e 45/45.

## 2026-11-25 제목 RGB 효과, 정답 확인 (사용자 요청)

- 사용자 표현 "RPG 램프"는 RGB 조명 효과로 해석(사용자에게 알림). 제목 글자(누끾기·루비·누끼피디아)에 빨강→초록→파랑 그라데이션이 4초 주기로 흐르고 빛 번짐 색이 순환. 움직임 줄이기 설정(prefers-reduced-motion)에서는 정지.
- 문제 만드는 법의 정답 칸에 "보기/숨기기" 버튼과 인정 정답 미리보기 추가. 문제를 만들면 다시 가려지고 비워짐.
- 확인: e2e 42/42(로컬), 배포 dd28764(Actions run 45521642922) 후 라이브 e2e 42/42.

## 2026-11-24 머리말 조정 (사용자 요청)

- 머리말의 설명 문구("제품 사진 배경 제거기 · … 서버로 전송되지 않습니다.") 삭제. "누끾기"를 상단 막대 가운데에 배치(3열 그리드, 측정: 막대 중심 683 px = 제목 중심 683 px, 390 px 화면도 일치), 글자 크기 46px → calc(46px + 5pt) ≈ 52.7px.
- 확인: e2e 40/40(로컬), 배포 9ae4746(Actions run 45431827260) 후 라이브 e2e 40/40. 보고서 캡처 갱신.

## 2026-11-24 누끼피디아 랜덤 문제 5개 (사용자 요청)

- 사용자 결정: 인터넷 실시간 수집 대신 "재료를 미리 준비하고 문제는 누를 때 생성"(A안), 5문제(그래픽 카드·헤드셋·휴대폰 지갑·모자·블루투스 이어폰).
- 사진: 위키미디어 공용 API로 CC0/PD/CC BY/CC BY-SA 후보를 찾아 Claude가 골랐다. 선택한 5장은 모두 CC BY-SA 4.0(저작자·원본은 `public/quiz/pack.json`, 보고서 8장). 그래픽 카드는 상품이 화면의 약 90%를 차지하는 첫 후보를 버리고 여백 있는 사진으로 교체. 긴 변 640 px로 축소(1000 px에서 헤드셋 GrabCut 27~31초 → 640 px·1회 반복 약 3.7초).
- 사각형·보정 획: Claude가 결과를 보며 정함(헤드셋 지우기 획 5개, 이어폰 2개). 이어폰은 그림자 일부가 남는다.
- 정답이 드러나지 않도록 사진 제목·원본 링크는 정답 공개 후 표시하고, 그 전에는 저작자·라이선스·변경 내용만 표시.
- 확인: 단위 19/19, P0, e2e 40/40(로컬), 배포 8977753(Actions run 45425711258) 후 라이브 e2e 40/40(5문제 생성 0.9~4.1초, 각 문제 정답 입력으로 해결, 공개 전 제목 노출 없음), CI 성공.
- Codex 검토 받지 않음.

## 2026-11-24 두 모드: 누끾기 / 누끼피디아 (사용자 요청)

- 사용자 전달: **보고서 제출 기한은 2026-12-01**(사용자 확인 사항, 과제 원문으로는 확인하지 않음). 영상은 아직 녹화 전.
- 일반 모드 이름 "누끾기"(루비 "nukkikki"), 제목·루비 모두 빨강→초록→파랑 그라데이션. 게임 모드 이름 "누끼피디아", 백과사전식 화면(왼쪽 로고·메뉴, 본문 문제, "문제 정보" 상자). 왼쪽 위 ON/OFF 스위치(role=switch)로 전환하며 `#game` 해시로 유지. 로고는 직접 그린 SVG(점선 누끼 + 돋보기)이고 위키백과 로고·글꼴은 쓰지 않았다.
- 확인: typecheck·build, 단위 19/19, P0, e2e 38/38(로컬), 배포 f13af5a(Actions run 45409204928) 후 라이브 e2e 38/38, CI windows·ubuntu 성공. 라이트·다크·390 px 화면 캡처 확인.
- 이 변경과 직전 퀴즈 추가는 Codex 검토를 받지 않았다.

## 2026-11-24 확장 기능 "배경 퀴즈" 추가 (사용자 요청, 마감일)

- 사용자 요청: 배경 제거기는 그대로 두고, 상품을 지운 배경만 보고 무엇인지 맞히는 게임을 확장 모드로 추가. 힌트는 하나씩 열리고 점수 차감(사용자가 "포켓피디아 형식"으로 설명. 진행 방식만 참고했고 포켓몬 이름·그림·로고·디자인은 사용하지 않음).
- 구현: `src/opencv/quiz.ts`(cv.dilate → cv.inpaint TELEA, cv.kmeans K=3, cv.findContours), `src/core/quiz.ts`(정답 정규화·점수·조각 선택), `src/quiz-ui.ts`, 같은 Worker·같은 busy/취소/60초 규칙. 배경 제거 코드·평가 데이터·수치는 변경 없음.
- 확인(이 컨테이너, Chromium 153 headless): typecheck·build 통과, 단위 19/19, P0 통과, e2e 36/36(로컬), 배포 dcf6d36(Actions run 45405905485) 후 라이브 e2e 36/36(`evidence/e2e-result-live-matsul.json`), CI windows·ubuntu 성공.
- 퀴즈 측정값(여행가방 샘플): inpaint 124 ms, 상품 영역 평균 화소 차 95.0, 상품에서 떨어진 배경 0.14. 사용자 정답률·재미는 측정하지 않음(평가 대상 아님).
- 한계: 큰 상품은 inpaint 번짐으로 위치가 드러남. 출제자와 풀이자가 같은 화면을 쓰는 방식(공유 링크 없음).
- 이 변경은 Codex 검토를 받지 않았다.

## 2026-11-18 Codex 최종 확인 (6599377)

Codex가 커밋 6599377을 Windows(한글·공백 경로, Node 24.19.0, Playwright 1.63.0, Python 3.12.14)에서 독립 확인하고 **N1~N4 해결, 신규 수정 요청 없음**으로 판정했다. Codex 보고 결과: 타입·빌드 통과, 단위 16/16, 평가 도구 12/12, 출처 검사기 8/8, P0 통과, e2e 33/33, 배포 JS 자산이 로컬 수정본과 SHA-256 일치. Codex가 이번에 하지 않은 것: 전체 ZIP 생성·해제, DOCX/PDF 시각 검사, Flickr 실페이지 재조회, Safari·Firefox·실기기. 원문·증거: `docs/reviews/codex-2026-11-18/confirmation-6599377/`. (위 수치는 Codex의 기록이며 Claude가 재실행한 결과가 아니다.)

개발 작업은 여기서 마감한다. 남은 일은 사용자 행동뿐이다: 학번·이름, 본인 얼굴 시연 영상, 생성형 AI 사용 내역 확인, 최종 제출본 확인, LMS 제출(2026-11-24 23:55).

## 2026-11-18 Codex 재검토(N1~N4) 반영 — 재검토 기준 5e5c7d3

재검토 원문: `docs/reviews/codex-2026-11-18/recheck/`. 아래 확인은 Claude가 이 컨테이너(Linux x86_64, Node 22.23.4, Chromium 153 headless, Python 3 + Pillow 12.3)에서 직접 실행한 결과다. Codex가 Windows에서 보고한 결과(빌드·P0·e2e 31/31 통과, 240행 재계산 동일)는 Codex의 기록으로만 인용한다.

| 지적 | 조치 | 확인 |
| --- | --- | --- |
| N1 저장 중 편집 시 PNG 내용과 파일명 불일치 | 클릭 시점(첫 await 전)에 세션·결과 id·배경 종류/색·미반영 여부를 고정, 파일명 `이름_r<결과id>_…`, 사진이 바뀌었거나 미반영이면 안내 | e2e: toBlob을 1.5초 지연시키고 저장 중 단색 전환 → `…_transparent.png`이며 실제 알파 0 존재; 마스크 저장 중 새 사진 → 이전 사진 이름·크기(500×375)와 "이전 사진" 안내 |
| N2 보정 기록에 첫 실행 이력 없음 | 사각형 실행 성공 시 `baseRun`(ROI·반복·후처리·seed·이미지/결과 id·OpenCV 버전·라벨 FNV-1a) 보관, 보정 결과의 `run.applied.baseRun`에 포함 | e2e(실제 사진 샘플 여행가방): 첫 실행 1회/3회의 JSON에서 baseRun 반복·해시가 다름(1baa172f / b7d8eb3a), 기록된 baseRun→획 순서로 새 Worker에서 재생한 마스크가 앱 결과와 0픽셀 차이 |
| N3 제출 ZIP 평가 자료 위치 | 평가 자료·검증 기록을 ZIP의 `source/evaluation`, `source/evidence`로 이동, 실행방법을 source 기준으로 재작성(Playwright 설치, Windows `PYTHON`), `run_eval.mjs`는 누락 사진을 알려 주고 종료(`--only` 또는 COCO 복원 안내) | 아래 "ZIP 재현 검사" |
| N4 출처 검사기 verified 기준 | 페이지 CC 라이선스를 정규화해 COCO 기록과 비교, 저작자·제목 필수, 상태 `license-mismatch`/`conflicting-licenses`/`metadata-missing`/`current-license-not-confirmed`/`parse-error`/`unavailable` 구분, `--self-test` | 오프라인 8개 통과(다른 CC·ND·저작자 없음·라이선스 2개·CC 없음·파싱 불가·삭제·deed 접미사). 실제 재확인: verified 15(개발 3/평가 12), unavailable 4, current-license-not-confirmed 1 |
| 보고서 문구 | 외부 서비스 일반론 한정, 출처 확인 기준·개발/평가 분포 명시, B2/B3 시간에 획 없는 사례 설명, "전체 20장(개발 5/평가 15)", 출처 확인 사진만의 **사후 보조 분석**(평가 12장: B0 0.866 / B1 0.845 / B2 0.896 / B3 0.897, Codex 재집계와 일치), 검사 수 갱신 | DOCX/PDF 재생성 |

분할 알고리즘은 바꾸지 않았다. GC_EVAL(B4)은 하지 않았다.

**ZIP 재현 검사 (N3 회귀 기준)**: 새로 만든 ZIP(476 files, 38.6 MB)을 `…/제출 압축 테스트/컴퓨터비전응용_[학번]_[이름]/`(한글·공백·괄호 경로)에 풀고 ZIP 안 `실행방법.txt`만 따라 `source/`에서 실행: npm ci → playwright install → build(dist 검사 통과) → 단위 16/16 → P0 통과 → e2e 33/33 → `check_evaluation.py` OK → 출처 검사기 self-test 8/8 → 저장 마스크 점수 재집계(평가 B0 0.863469 / B1 0.854480 / B2 0.895941 / B3 0.896231, 기존과 동일) → `run_eval.mjs` 전체 실행은 누락 사진 5장을 알리고 종료, `--only coco440507_suitcase`는 정상 실행.
이 과정에서 **검사 도구 문제**를 하나 더 찾았다: Linux의 Playwright `setInputFiles`는 경로에 한글이 있으면 change 이벤트를 일으키지 않는다(빈 페이지에서도 재현). e2e가 파일을 버퍼로 넘기도록 고쳤다. 앱 동작과는 무관하다.

**재배포**: 사용자 승인 범위(matsul)에서 커밋 3c9d710을 배포(Actions run 44245312542 성공). 라이브 e2e 33/33, 외부 요청 0건, opencv.js SHA-256 일치(`evidence/e2e-result-live-matsul.json`). CI(ci.yml) 3c9d710: windows·ubuntu 성공.

## 2026-11-18 Codex 검토 반영 (검토 기준 565984d → 반영 a094137 이후)

검토 원문: `docs/reviews/codex-2026-11-18/`. 아래는 Claude가 이 컨테이너(Linux x86_64, Node 22.23.4, Chromium 153 headless, Python 3 + Pillow 12.3)와 GitHub Actions에서 **직접 다시 실행한 결과만** 적었다. Codex의 확인 결과를 옮겨 적지 않았다.

| 지적 | 조치 | 확인 |
| --- | --- | --- |
| R2 Windows 한글·공백 경로 빌드 실패 | `fileURLToPath`/`path.relative` 사용 (`scripts/_env.mjs` 등), `static_server` CLI 비교 수정 | Linux에서 한글+공백 경로로 옛 `verify_dist.mjs` 실패(`missing in dist: index.html`) 재현 → 수정본 통과. GitHub Actions `ci.yml`(windows-latest, ubuntu-latest, `$RUNNER_TEMP/한글 경로/`)에서 npm ci·typecheck·test·build 성공 (커밋 a094137) |
| (추가 발견) Windows에서 opencv.js SHA-256 불일치 | `.gitattributes`에 `public/vendor/** -text` | 첫 Windows CI에서 줄바꿈 변환으로 실패 → 수정 후 성공 |
| R1 앱 마스크 PNG를 평가 도구가 전부 전경으로 읽음 | `evaluate_masks.py` 형식 계약: 불투명 알파+R=G=B는 흑백, 알파가 변하면 컷아웃, 불투명 컬러는 오류, `--mode gray/alpha` | `check_evaluation.py` 12/12. Codex 첨부 UI 마스크 전경 25,012 px(수정 전 172,800). e2e에서 앱 binary 수 = 저장 마스크 = 저장 투명 PNG(25,012). 저장된 240개 점수 재계산 결과 기존과 동일 |
| R3 획 취소 후 새 획: 미반영 안내 사라짐, JSON에 새 획 기록 | 성공한 실행마다 불변 스냅샷(`run.applied`: ROI·반복·후처리·모드·획 좌표), 적용 여부는 획 내용 비교, JSON에 `pendingDraft` 별도, 미반영 상태에서 PNG 저장 시 안내 | e2e: A 적용 → 취소 → B(같은 개수) → 미반영 표시, JSON applied=A·pendingDraft=B; 모두 지움도 미반영; 획 0개 재계산 후 반영 |
| R4 느린 이전 선택이 나중 선택을 덮음 | 선택 시점 토큰(파일·드롭·샘플, 배경 별도), 모든 await 뒤 검사 | 옛 빌드에서 2.5초 지연 샘플 → 로컬 파일 순서로 재현(최종 이미지가 샘플) → 수정본은 로컬 파일 유지(e2e) |
| R5 영역 재실행 실패·취소 시 획 손실 | 성공 시에만 획 초기화(안내 표시), 실패·취소 시 결과·획 보존 | e2e: 취소 후 획 1개·이전 결과 유지, 성공 후 획 0개·안내 |
| 키보드 ROI | x/y/폭/높이 입력 + 기존 ROI 검증 | e2e: 입력 적용, 사진 전체 영역 거부 |
| R6 재현 의존성 | `playwright` 1.63.0 devDependency 고정, 전역 경로 제거, `PYTHON` 환경변수, `make_submission.py`의 pandoc/LibreOffice 부재 메시지 | P0 통과, e2e 31/31(로컬 정적 서버), 31/31(Firebase Hosting 에뮬레이터). 깨끗한 Windows PC에서 P0·e2e는 미확인 |
| R7 보고서 설명 | 점수 확인 후 획 작성(사후 보정), GT bbox 유래 ROI, B2 시간 범위, 15장·검정 없음, GT 래스터화, 주제 번호(DOCX 07/HTML 06), 획 취소 문구, 검토 반영 내용, AI 사용표에 Codex 검토 추가. DOCX/PDF 재생성(11쪽) | PDF 본문에서 해당 문장 확인 |
| R7 출처 | Flickr 원본 페이지 재확인 `scripts/check_flickr_sources.py` → `evaluation/sources_verification.json` | 15장 verified(저작자·제목·CC 일치), 4장 unavailable(삭제·비공개: coco362434, coco106330, coco23023, coco525286), 1장 current-license-not-confirmed(coco407403, 현재 CC 표시 없음; 재검토 N4 이후 명칭). 이 5장은 COCO 수집 당시 라이선스로 평가에 쓰되 제출 ZIP에 사진 파일 미포함(`NOT_INCLUDED.txt`), `references/CREDITS.md` 생성 |

알고리즘(`src/opencv/grabcut.ts`)은 바꾸지 않았으므로 B0~B3 분할 실험은 다시 실행하지 않았다. 점수 재계산만 했고 기존과 같다. GC_EVAL(B4)은 하지 않았다.

### Firebase 배포 상태 (확인한 사실)

- 사용자가 03:45 UTC에 `Deploy product-bg-remover to Firebase Hosting` 워크플로를 실행했고 성공했다. 배포 대상은 **`https://matsul.web.app`**, 배포 커밋은 **68c95f7(검토 반영 전)**이다.
- 라이브 확인: `/` 200(제목 "제품 사진 배경 제거기"), `/vendor/opencv/opencv.js` 200 text/javascript, SHA-256 일치, 없는 파일 404. 새 e2e를 라이브에 돌리면 앞 3개(런타임·ROI·GrabCut)는 통과하고 4번째(새 JSON 형식)에서 멈춘다. 옛 빌드이므로 예상된 결과다(`evidence/e2e-result-live-matsul-68c95f7.json`).
- 사용자가 matsul을 이 과제에 써도 된다고 확인(2026-11-18). Claude가 같은 워크플로를 실행해 **커밋 afe7bd8(검토 반영본)을 재배포**했다(run 44237293909, 성공).
- 재배포 후 확인: `/`에 키보드 ROI 입력 포함(새 버전), opencv.js SHA-256 63366510… 일치, 없는 파일 404, **`BASE_URL=https://matsul.web.app npm run e2e` 31/31 통과**, 외부 요청 0건(`evidence/e2e-result-live-matsul.json`).

## 요약

| 단계 | 상태 | 근거 |
| --- | --- | --- |
| P0 OpenCV.js·GrabCut 실제 호출 | **완료** | `evidence/p0-grabcut-check.json` (pass: true) |
| P1 기본 분할 (F01~F04, F06, F10, F11) | **완료** | `evidence/e2e-result.json` |
| P2 보정·합성 (F05, F07~F09) | **완료** | 같은 파일, PNG 픽셀 검사 포함 |
| P3 실사 평가 (IoU/F1/시간, B0~B3, 실패 4건) | **완료** | `evaluation/results-real/`, `evaluation/failures.csv` |
| P4 통합·배포 | **완료: https://matsul.web.app (12e639d), 라이브 e2e 46/46** | `evidence/e2e-result-live-matsul.json` |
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
- F12 프로덕션 빌드 + 로컬 HTTP + Firebase Hosting 에뮬레이터 + 실제 배포(https://matsul.web.app)에서 같은 흐름 확인.

## 최초 구현 시점의 실행 기록 (2026-11-18 오전, 과거 기록 — 최신 결과는 문서 상단 표 참고) (이 컨테이너: Linux x86_64, Xeon 2.1 GHz 4코어, Node 22.23.4, Chromium 153 headless)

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

1. 보고서·제출 ZIP의 **학번·이름** 입력: `python scripts/make_submission.py --student-id <학번> --name <이름> --video <영상경로>`.
2. **본인 얼굴이 나오는 5~10분 시연 영상** 녹화(대본: `docs/PRESENTATION_SCRIPT.md`, 앱 주소 https://matsul.web.app).
3. 보고서의 생성형 AI 사용 내역 표 확인·수정.
4. LMS 실제 제출 위치 확인 후 제출(사용자 전달 기한 2026-12-01).

## 다음 작업 (선택)

- GC_EVAL 재계산 비교 실험(실패 사례 3 개선 시도).
