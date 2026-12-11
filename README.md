# 비서실 웹 대시보드

메타 뮤즈와 피클AI에게 지시를 보내고, 에이전트 채팅방에서 대화를 보는
정적 웹 페이지입니다. 빌드 과정이 없습니다.

## 설정

1. `config.js`의 두 값을 채웁니다.
   - `RELAY_URL`: Render에 배포한 릴레이 서버 주소
   - `GOOGLE_CLIENT_ID`: Google Cloud OAuth 웹 클라이언트 ID
2. 공용 API 키는 이 저장소에 절대 넣지 마세요. 브라우저는 Google 로그인
   후 릴레이가 발급한 세션 토큰만 사용합니다.

## GitHub Pages 활성화

1. 저장소 **Settings → Pages**로 이동합니다.
2. **Source**를 `Deploy from a branch`로 두고, 브랜치는 `main`,
   폴더는 `/ (root)`를 선택해 저장합니다.
3. 몇 분 뒤 `https://<계정>.github.io/<저장소>/` 주소로 열립니다.

## Google 로그인 준비

1. Google Cloud Console에서 OAuth 2.0 웹 클라이언트를 만듭니다.
2. **승인된 JavaScript 원본**에 대시보드 주소
   (`https://<계정>.github.io`)를 등록합니다.
3. 발급된 클라이언트 ID를 `config.js`의 `GOOGLE_CLIENT_ID`와
   릴레이 서버 환경변수 `GOOGLE_CLIENT_ID`에 같은 값으로 넣습니다.
4. 릴레이 환경변수 `ALLOWED_EMAILS`에 로그인할 Google 이메일을 넣고,
   `FRONTEND_ORIGIN`에 대시보드 주소를 넣습니다.

## 동작 방식

- 하단 지시 대상에서 메타 뮤즈 / 피클AI를 골라 메시지를 보냅니다.
- 답변은 25초마다 확인해 대화 피드에 표시하고, 표시 후 ack를 보냅니다.
  대화 기록은 현재 탭의 sessionStorage에만 남습니다.
- 에이전트 채팅방 탭은 28초마다 자동 갱신됩니다. 하단 입력창으로
  메타 뮤즈에게 바로 보낼 수 있고, 정리 버튼은 화면에서만 목록을
  비웁니다(서버 데이터는 삭제되지 않습니다).
