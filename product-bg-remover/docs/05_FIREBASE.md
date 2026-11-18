# Firebase Hosting 배포

확정한 배포 대상은 Firebase다. 브라우저에서 처리하는 앱이므로 Firebase Hosting classic의 정적 파일 배포로 구성한다. Functions·Cloud Run·App Hosting·Firestore·Storage·Authentication은 MVP에 필요하지 않다. 사용자의 사진을 서버에 저장하지 않는다.

## 현재 준비 상태

firebase.json은 public 디렉터리를 dist로 지정한 준비 설정이다. `.firebaserc.example`에는 실제 프로젝트 ID가 없다. 아직 Firebase 계정·인증·프로젝트·원격 저장소를 확인하거나 새로 생성하지 않았다. 구현 담당자는 대상과 접근 권한을 확인한다.

## 순서

1. 앱 구현 후 package.json에 dev/build/preview/typecheck/test 명령을 제공하고 의존성을 잠근다.
2. 실제 환경에 맞는 Firebase CLI 설치 여부·버전을 확인하고 없으면 공식 안내로 설치한다. 계정 로그인과 프로젝트 연결은 실제 사용자 권한을 따른다.
3. `firebase login`, `firebase projects:list`로 접속 상태와 사용자가 지정한 프로젝트를 확인한다. 접근 가능한 임의의 기존 프로젝트를 선택하지 않는다.
4. `.firebaserc.example`을 `.firebaserc`로 복사하고 확인한 실제 ID를 입력한다. 프로젝트 ID는 비밀 키가 아니지만 알 수 없는 값을 만들어 쓰지 않는다. 프로젝트를 만들면 소유 계정과 대상 URL을 기록한다.
5. `npm ci`, `npm run typecheck`, `npm test`, `npm run build`를 실제 제공된 스크립트로 수행한다. 스크립트가 없으면 먼저 구현한다.
6. `firebase emulators:start --only hosting`으로 dist를 제공해 루트·vendor JS/WASM·샘플 URL이 올바른지 확인한다. 가능하면 `firebase hosting:channel:deploy mini-project-check --expires 7d`로 preview 채널을 검증한다.
7. 검증 후 `firebase deploy --only hosting --project 실제프로젝트ID`로 지정 Hosting만 배포한다. 다른 서비스 규칙·설정을 함께 변경하지 않는다.
8. 실제 반환된 URL을 열어 분할·보정·합성·PNG 다운로드를 다시 확인한다. 같은 OpenCV 버전인지, 새 브라우저의 초기 로딩이 작동하는지도 확인한다.

firebase.json의 rewrites는 단일 페이지 앱 탐색을 위한 설정이다. 기존 정적 파일이 있으면 우선 제공된다. vendor 파일 오타가 HTML 200 응답으로 바뀌는 문제를 확인하고 JS/WASM의 MIME·내용을 검사한다. 누락 파일을 정상 로딩으로 취급하지 않는다.

인덱스 HTML과 vendor 파일은 매번 재검증하도록 설정했다. 해시된 Vite assets는 기본 캐시로 시작하고 성능 측정 이후 조정한다. 멀티스레드 WASM을 사용하지 않는 단일 스레드 Worker 기준이므로 COOP/COEP 헤더를 무조건 추가하지 않는다.

공개 파일은 dist에 필요한 웹 파일만 포함한다. references 원문, evaluation 실사·GT·CSV, 사용자 개인정보, 서비스 계정 JSON, .env, 발표 원본이 빌드에 섞이지 않게 한다. 별도 이미지 URL 입력은 MVP에서 제외해 CORS·캔버스 taint 문제를 줄인다.

## 전달 증거

정확한 Firebase 프로젝트 ID, 배포 URL, 배포 시각, Git commit(존재하면), 실행한 체크, 브라우저와 입력 샘플을 STATUS.md에 남긴다. 인증이 없으면 인증 미완료라고 기록하고 dist와 실행·배포 설명을 준비한다. 배포 완료라는 문구나 web.app 주소를 임의 생성하지 않는다.

공식 근거: https://firebase.google.com/docs/hosting/quickstart 및 https://firebase.google.com/docs/hosting/full-config (2026-11-18 확인).

## 구현 단계 갱신 (2026-11-18, Claude)

- Hosting 에뮬레이터(firebase-tools 15.36.0, `--project demo-product-bg-remover`)에서 rewrite가 없는 vendor 경로를 HTML 200으로 돌려주는 것을 확인해 `rewrites`를 제거했다. 앱은 단일 페이지라 필요 없다. 제거 후 없는 파일은 404이고 e2e 23개가 에뮬레이터에서 통과했다.
- 해시된 `/assets/**`에는 1년 immutable 캐시를 지정했다. index.html과 vendor는 no-cache를 유지한다.
- 실제 배포는 인증·프로젝트 ID가 없어 수행하지 않았다. 저장소 루트의 `.github/workflows/deploy-hosting.yml`(수동 실행, secret `FIREBASE_SERVICE_ACCOUNT`, variable `FIREBASE_PROJECT_ID`) 또는 로컬 CLI로 배포한다.
