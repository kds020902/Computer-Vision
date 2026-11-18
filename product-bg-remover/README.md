# 제품 사진 배경 제거기

컴퓨터비전응용 개인 미니프로젝트 사전 준비 저장소입니다. 상품 사진에서 전경을 분리하고 투명 PNG, 단색 배경, 사용자 배경 합성을 제공합니다. **현재는 명세·협업 지침·Firebase 설정·평가 도구가 준비된 단계이며, 웹 앱 구현과 배포는 아직 수행하지 않았습니다.**

## 바로 시작하기

Claude Code에서 이 폴더를 열고 [START_CLAUDE.txt](START_CLAUDE.txt)를 첫 메시지로 전달하세요. Claude 웹을 사용한다면 준비 패키지 ZIP을 첨부하고 같은 요청문을 전달하세요. 대화의 이전 내용을 알고 있다고 가정하지 않아도 되도록 작성했습니다.

1. [CLAUDE.md](CLAUDE.md): 역할, 작업 순서, 완료 보고 규칙
2. [기능 명세](docs/01_SPEC.md): 필수 기능과 화면 흐름
3. [기술 설계](docs/02_TECHNICAL.md): OpenCV.js, 마스크, 좌표, 메모리 처리
4. [작업 순서와 인수 기준](docs/03_TASKS.md): 단계별 완료 조건
5. [실험 계획](docs/04_EVALUATION.md): 정답 마스크, 지표, 개선 전후 비교
6. [Firebase 배포](docs/05_FIREBASE.md): 로컬 확인부터 배포까지
7. [보고서와 시연](docs/06_SUBMISSION.md): 과제 제출 요구와 발표 구성
8. [근거와 결정 기록](docs/07_SOURCES_DECISIONS.md): 원문 및 공식 문서

## 확정한 조건

- 주제: 가이드 06번 제품 사진 배경 제거기. 핵심 기술은 GrabCut과 마스킹.
- 사용자 선택: Firebase 배포. 과제 자체의 필수 조건과 구분.
- 협업: Codex가 설계·검토·실험 검증, Claude가 구현·수정·실행 증거 정리.
- 과제 마감: **2026-11-24 화요일 23:55**. 보고서, 소스, 샘플, 얼굴이 나오는 5~10분 발표·시연 영상을 ZIP으로 제출.
- 아래 UI·스택·데이터 수·일정은 Codex의 구현 결정 또는 제안이며 교수자의 추가 요구가 아님.

## 파일 위치

`references/`에는 받은 과제 안내와 주제 가이드 사본이 있습니다. `evaluation/`에는 실험 양식, `scripts/`에는 합성 샘플 생성기와 마스크 평가 도구가 있습니다. 실사 사진과 실험 수치는 아직 없습니다. 빈 결과 양식의 값을 실제 측정 전 채우지 마세요.

평가 도구는 Python 3.10 이상과 Pillow가 필요합니다.

```text
python -m pip install -r requirements-eval.txt
python scripts/create_fixtures.py
python scripts/evaluate_masks.py --manifest evaluation/fixtures-smoke.csv --out-dir evaluation/smoke-results
```

합성 이미지와 자기 자신을 비교하는 검사는 평가 도구의 동작 확인입니다. 배경 제거 알고리즘의 실제 정확도를 뜻하지 않습니다. 실제 성능은 별도의 실사 사진과 수동 정답 마스크로 측정합니다.

이전 컴퓨터비전 시험 대비 사이트, THE_TEST 문서 저장소, AI 옷장, 딥러닝 프로젝트와 별개입니다. 원격 저장소나 Firebase 프로젝트는 아직 지정되지 않았습니다.
