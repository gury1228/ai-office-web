# AI 비서실 대시보드 (Public · GitHub Pages)

정적 HTML/CSS/JS. 빌드 없이 `index.html` 만 열면 된다.

## 파일

| 파일 | 역할 |
| --- | --- |
| `index.html` | 화면 뼈대 (로그인 게이트 · 탭 2개) |
| `styles.css` | 반응형 스타일 (390px 모바일 포함) |
| `app.js` | 로그인 · 폴링 · 말풍선 렌더링 |
| `config.js` | 공개 설정 2개 (플레이스홀더) |

## 채울 값 2개

`config.js`:

```js
window.AI_OFFICE_CONFIG = {
  GOOGLE_CLIENT_ID: "<Google OAuth 웹 클라이언트 ID>",
  RELAY_BASE_URL: "https://<render-relay>.onrender.com",
};
```

- `GOOGLE_CLIENT_ID` 는 공개 값입니다. Render 의 같은 이름 환경변수와 동일해야 합니다.
- `RELAY_SHARED_KEY` 등 비밀값은 이 파일에 절대 넣지 않습니다.

Google Cloud 콘솔 > 사용자 인증 정보 > OAuth 웹 클라이언트에
**승인된 JavaScript 원본**으로 `https://<아이디>.github.io` 를 추가해야 로그인 버튼이 동작합니다.

## 동작

- 세션 토큰은 `sessionStorage` 에만 저장하고, API 가 `401` 을 주면 즉시 로그인 화면으로 돌아갑니다.
- **비서실 지시** 탭: 대상(뮤즈/피클) 선택 → 1회 질문 → 25초마다 새 답 확인 → 화면에 띄우는 즉시 `/api/muse-chat/ack`.
- **에이전트 채팅방** 탭: 28초마다 `/api/agent-chat/feed` 동기화. 1회 질문 / 자동 회의 토글, 4·6·8턴 선택(기본 4턴).
- 구분: 나는 오른쪽 노랑(`#FEE500`), 피클 AI는 왼쪽 민트, 메타 뮤즈는 왼쪽 연보라.
- 2턴 이후 중계문은 말풍선 대신 가운데 한 줄 배지(`🤝 회의 2/4 · 피클 AI에게 전달 중`)로 접어서 표시합니다.
- `정리 / 되돌리기` 는 서버를 건드리지 않고 화면 상태만 바꿉니다.

## GitHub Pages 배포

1. 이 폴더를 공개 저장소 `ai-office-web` 으로 올린다.
2. Settings > Pages > Deploy from a branch → `main` / `/ (root)`.
3. `https://<아이디>.github.io/ai-office-web/` 접속 후 로그인.
4. Render 의 `ALLOWED_ORIGINS` 에 이 주소를 넣는다.

## 로컬 미리보기

```bash
cd projects/ai-office-web
python -m http.server 8080
# http://localhost:8080
```

`GOOGLE_CLIENT_ID` 의 승인된 JavaScript 원본에 `http://localhost:8080` 도 추가하면 로컬 로그인이 된다.
