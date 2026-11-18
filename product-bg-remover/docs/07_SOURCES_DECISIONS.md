# 근거와 결정 기록

기준일 2026-11-18. 우선순위는 사용자 최신 요청 → 과제 안내 → 사용자 선택한 주제 → 이 설계의 기본값이다.

## 원문

- references/컴퓨터비전_OpenCV_미니프로젝트_과제안내.docx: 개인 자유주제, OpenCV 실처리, 지표 1개 이상, 실패 사례 2개 이상, 제출 형식·기한·20점 배점, 얼굴 포함 5~10분 영상.
- references/OpenCV_미니프로젝트_이미지목록형_가이드.html: 기본 06번 제품 사진 배경 제거기. GrabCut·Masking, 투명·단색 배경, 다양한 배경 합성이 주제 설명.
- 사용자 메시지: 해당 06번 주제 확정, Firebase 배포는 본인 선택, Claude 협업, 시험 준비 때문에 사전 준비를 Codex에 위임.

## 설계 결정

| 결정 | 이유 | 상태 |
| --- | --- | --- |
| 브라우저 OpenCV.js + Firebase 정적 Hosting | 선택한 호스팅에서 별도 Python 서버 없이 OpenCV를 직접 사용 | 설계 완료, 실행 검사 필요 |
| 반자동 ROI·전경/배경 seed 보정 | GrabCut의 상호작용 방식과 실패 복구를 보여 줌 | 구현 필요 |
| 핵심을 외부 누끼 API로 대체하지 않음 | OpenCV 처리 원리·구현을 평가하는 과제에 맞춤 | 확정 |
| 작업 긴 변 1200px, 파일 15MB·1600만 픽셀 상한 | 첫 버전의 계산·메모리 범위를 제한 | 실제 테스트 후 조정 가능 |
| 실사 개발 5 + 평가 15장 목표 | 짧은 제출 일정에서 조건별 비교를 마련 | 데이터 아직 없음 |
| IoU·F1·처리 시간 | 전경 품질과 성능 개선을 수치로 설명 | 측정 아직 없음 |
| 사용자 얼굴 녹화와 최종 인적 사항 | 과제 필수 조건은 본인 자료로 충족 | 최종 사용자 행동 필요 |

## 공식 기술 근거

2026-11-18에 직접 열어 확인한 문서:

1. OpenCV.js GrabCut: https://docs.opencv.org/4.13.0/dd/dfc/tutorial_js_grabcut.html
2. GrabCut 4종 라벨과 모델 배열: https://docs.opencv.org/4.13.0/d8/d83/tutorial_py_grabcut.html
3. OpenCV.js 로딩과 Mat 해제: https://docs.opencv.org/4.13.0/d0/d84/tutorial_js_usage.html
4. grabCut JS 바인딩 확인: https://github.com/opencv/opencv/blob/4.13.0/platforms/js/opencv_js.config.py
5. Firebase 정적 배포: https://firebase.google.com/docs/hosting/quickstart
6. Hosting 설정: https://firebase.google.com/docs/hosting/full-config

튜토리얼의 지원 설명과 실제 선택한 배포물의 동작은 구분한다. 고정 버전 바이너리·라이선스·해시는 구현 시 별도 확인한다. 공식 문서 확인은 앱 실행 검증이 아니다.

## 협업 경계

사전 준비 파일은 현재 작업 폴더의 product-bg-remover에 둔다. 기존 THE_TEST는 범용 학습 사이트 제작 문서이며 이 과제의 원격 저장소로 지정되지 않았다. Firebase 프로젝트 ID도 아직 없다. Notion에는 새 구조나 새 과제 페이지를 만들지 않고 개발 명세는 이 작업 폴더에서 관리한다. 다른 에이전트가 이어받으면 README와 STATUS를 우선 읽는다.

## 구현 단계 결정 (2026-11-18, Claude)

| 결정 | 이유 | 상태 |
| --- | --- | --- |
| OpenCV.js 4.13.0 공식 단일 파일 빌드(WASM 내장) 자체 호스팅 | Worker에서 grabCut·INIT_WITH_MASK·EVAL·setRNGSeed 실제 동작 확인 | 완료, SHA-256 63366510… |
| 실사 데이터 = COCO 2017 val 20장 + COCO 사람 작성 마스크 | 직접 촬영본 없음. 독립 정답과 이미지별 라이선스 확보 | 완료, `evaluation/sources.csv` |
| ROI = COCO bbox + 여백, 획 = B1 결과만 보고 좌표 입력 | 사용자 조작 대체. 정답은 브라우저에 전달하지 않음 | 한계로 보고서에 명시 |
| 재계산 = ROI 결과 라벨 + 획, GC_INIT_WITH_MASK, Worker 무상태 | 획 취소·메모리 단순화 | 보정 악화 사례 1건 확인, GC_EVAL 비교는 미실시 |
| Firebase rewrite 제거 | 없는 vendor 파일이 HTML 200으로 응답 | 완료 |
