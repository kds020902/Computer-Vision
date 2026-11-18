# 기술 설계

## 구조 결정

Vite + TypeScript + Canvas + OpenCV.js의 정적 웹 앱을 사용한다. Firebase Hosting은 빌드 결과를 제공하고, 영상 처리는 브라우저의 WebAssembly에서 수행한다. Python OpenCV 서버를 Firebase 정적 Hosting에 올리면 실행될 것이라고 가정하지 않는다. 앱 내 파일은 서버에 전송하지 않는 구조로 만들고 네트워크 기록으로 확인한다.

OpenCV.js 4.13.0을 검토 기준으로 삼았다. 해당 버전의 공식 JS 튜토리얼과 JS 바인딩 설정에 grabCut이 있다. 실제 배포 파일의 실행 검증은 아직 하지 않았으므로 첫 체크포인트에서 확인한다. 다른 버전으로 바꾸면 버전·주소·빌드 정보·이유를 남긴다. `4.x` 같은 움직이는 URL을 최종 제출의 유일한 의존성으로 남기지 않는다.

최종 앱은 고정한 OpenCV JS/WASM 파일을 `public/vendor/opencv/`에서 자체 제공한다. 배포된 HTML에는 외부 문서 사이트 장애와 상관없이 같은 파일이 로딩되어야 한다. 필요한 LICENSE/NOTICE를 함께 두고 sources.csv에 정확한 URL, 버전, SHA-256을 기록한다. JS에 WASM이 내장된 빌드와 별도 WASM 빌드를 구분한다.

## 첫 기능 검사

1. 전용 Worker 안에서 런타임을 초기화한다. 선택한 배포물에 따라 Promise/런타임 콜백을 처리하고 다운로드 완료와 초기화 완료를 구분한다.
2. `cv.Mat`, `cv.cvtColor`, `cv.grabCut` 및 GrabCut 상수 존재를 확인한다.
3. 최소 64×64, 서로 다른 색 분포를 가진 상품+배경 입력과 내부 ROI로 실제 GrabCut을 실행한다. 크기가 너무 작거나 단색뿐인 입력으로 GMM 초기화를 시험하지 않는다.
4. 반환 마스크가 같은 크기의 1채널이고 값이 0·1·2·3인지 확인한다. 빈 결과만 반환하고 성공이라고 하지 않는다.
5. Mat을 해제하고 결과와 버전 정보를 STATUS.md에 남긴다.

## 데이터 흐름

File → 방향이 정규화된 RGBA 원본 → 제한 해상도 RGBA → 3채널 RGB → GrabCut 4종 라벨 → 0/255 바이너리 전경 마스크 → 선택적 후처리 → 원본 색상에 알파 적용 → 배경 합성/PNG.

`cv.imread`는 브라우저에서 RGBA를 생성할 수 있다. GrabCut에는 **8비트 3채널**을 전달한다. RGBA를 그대로 넣지 말고 `cv.COLOR_RGBA2RGB`로 변환한다. 이 앱의 원본·출력은 RGB 규칙이며 불필요하게 BGR로 바꾸어 색을 뒤집지 않는다.

마스크: CV_8UC1. 배경 모델과 전경 모델은 각각 1×65 CV_64FC1 배열을 사용하되 선택한 JS 빌드에서 지원하는 생성 구문을 실제 확인한다. 4종 라벨은 다음과 같다.

| 값 | 의미 | 최종 바이너리 |
| --- | --- | --- |
| GC_BGD = 0 | 확실한 배경 | 0 |
| GC_FGD = 1 | 확실한 전경 | 255 |
| GC_PR_BGD = 2 | 배경일 가능성이 큼 | 0 |
| GC_PR_FGD = 3 | 전경일 가능성이 큼 | 255 |

라벨 2를 “0보다 큼”이라는 이유로 전경으로 취급하지 않는다. 바이너리 마스크를 다음 GrabCut의 4종 라벨 마스크로 덮어쓰지 않는다.

## 영역과 좌표

- 표시 캔버스의 CSS 크기와 처리 이미지의 픽셀 크기를 분리한다. PointerEvent 좌표를 getBoundingClientRect 기준으로 변환하고 letterbox 오프셋도 뺀다.
- ROI 시작점과 끝점의 min/max로 정규화하고 정수 범위로 제한한다. 폭·높이 2 px 미만은 거부한다. 손가락/마우스가 영역 밖으로 나가도 종료 이벤트를 처리한다.
- RECT 모드의 바깥은 확실한 배경이다. 상품 전체를 포함하고 주변 배경 표본도 남겨야 한다. 전체 이미지와 똑같은 ROI는 거부하거나 바깥 여백을 요청한다. 외곽에 닿은 상품은 재구도 또는 별도의 mask 초기화가 필요하다고 안내한다.
- 첫 실행은 GC_INIT_WITH_RECT. ROI 변경은 기존 모델과 획 이력을 리셋한다.

## 보정과 재실행

살리기 획은 GC_FGD, 지우기 획은 GC_BGD로 기록한다. 스트로크를 별도 보관하고 같은 원본에서 label mask를 재구성한다. 확실한 전경·배경 표본이 모두 존재하도록 검증한 뒤 GC_INIT_WITH_MASK로 재초기화하거나, 모델 유지 조건이 검증된 GC_EVAL을 사용한다. 어떤 방식인지 상태에 기록한다. 재실행 때 RECT로 다시 초기화하여 브러시 입력을 없애지 않는다.

브러시로 픽셀을 알파에 직접 칠하는 것과 GrabCut의 seed를 제공하는 것을 혼동하지 않는다. UI는 seed 표시이고 “다시 계산”이 실제 분할이다. Undo는 획 배열을 되돌리고 모델·라벨을 재구성할 수 있어야 한다. 원본 RGB·초기 마스크·획 이력·후처리 마스크를 각각 구분한다.

후처리: 3×3 opening/closing을 선택 옵션으로만 제공한다. 기본은 끔. 작은 글씨·손잡이·구멍이 사라질 수 있으므로 무조건 가장 큰 연결 요소만 유지하거나 구멍을 채우지 않는다. 가장자리 feather는 선택 확장이다. 기본 평가는 feather 전 바이너리 마스크로 수행한다.

## 알파와 합성

투명 출력의 RGB는 원본에서 가져오고 A는 분할 전경×원래 알파로 만든다. 완전 투명 입력 영역이 새 전경으로 살아나지 않게 한다. 기존 알파가 있는 사진을 데모로 쓴 경우 이미 누끼된 입력이라는 사실을 표시하고 성능 평가와 구분한다.

체크무늬는 CSS 또는 미리보기 배경이며 투명 PNG 픽셀에 굽지 않는다. 단색과 사용자 이미지 배경은 같은 크기 Canvas에 먼저 그리고 전경을 합성한다. 배경 사진은 종횡비를 유지해 cover·중앙 crop으로 채우며 이미지가 찌그러지지 않게 한다. 합성 전경은 투명본과 동일한 마스크를 사용한다.

toBlob('image/png') 결과를 다운로드한다. 결과가 없으면 저장 버튼을 끈다. 예외 처리, null blob, ObjectURL 회수, 오류 메시지, 실제 파일의 알파·크기 재검증을 포함한다.

## Worker와 상태

주 스레드는 파일 디코딩·Canvas UI·내보내기, Worker는 GrabCut·마스크 후처리를 맡는다. Worker에는 ImageData의 픽셀과 크기, ROI, 획, 옵션을 전달한다. 전송으로 원본 ArrayBuffer가 분리되지 않도록 소유권을 설계한다. worker 안에서 cv.imread(DOM)를 사용할 수 있다고 가정하지 말고 픽셀 배열에서 Mat을 만든다.

상태: runtime-loading → idle → image-ready → processing → result-ready 또는 recoverable-error. 처리 중 새 요청의 중첩을 막는다. 작업마다 imageId/jobId를 두어 오래된 응답을 무시한다. 동기 WASM 계산의 취소는 Worker terminate 후 새 Worker 초기화로 처리할 수 있다. 이때 런타임 준비와 입력 복원을 제공한다. 제한 시간은 초기 60초로 시작하되 실제 측정 후 조정하고 중지 선택을 제공한다.

모든 cv.Mat·kernel·temporary object를 성공/예외 양쪽에서 finally로 delete한다. 지속 모델은 해당 이미지 작업이 끝나거나 취소될 때만 해제한다. 업로드 10회 및 재분할 반복에서 메모리 문제가 없는지 확인한다. 열 수 있는 파일 크기와 계산 속도를 무제한이라고 설명하지 않는다.

## 제안 파일 구조

```text
index.html
src/main.ts
src/styles.css
src/core/types.ts
src/core/coordinates.ts
src/core/composite.ts
src/core/session.ts
src/workers/segmentation.worker.ts
src/opencv/loader.ts
src/opencv/grabcut.ts
public/vendor/opencv/
public/samples/                 # 공개 사용 가능한 데모 이미지에 한함
evaluation/                    # 배포용 public 폴더 밖
docs/
scripts/
```

별도의 UI 프레임워크가 꼭 필요하면 이유를 기록하되 먼저 핵심 분할을 동작시킨다. 자동화 테스트 도구는 설치된 실행 환경을 확인한 뒤 선택한다.
