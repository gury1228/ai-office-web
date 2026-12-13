/**
 * AI 비서실 대시보드 공개 설정.
 *
 * ⚠️ 여기에는 공개해도 되는 값만 넣습니다.
 *    RELAY_SHARED_KEY, GITHUB_TOKEN, SESSION_SECRET 같은 비밀값은 절대 넣지 마세요.
 *    (비밀값은 Render 대시보드의 Environment 에만 둡니다.)
 *
 * 나중에 채울 값 2개:
 *   1) GOOGLE_CLIENT_ID — Google Cloud > OAuth 웹 클라이언트 ID
 *   2) RELAY_BASE_URL   — Render 릴레이 주소 (끝에 / 없이)
 */
window.AI_OFFICE_CONFIG = {
  GOOGLE_CLIENT_ID: "YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com",
  RELAY_BASE_URL: "https://YOUR-RELAY.onrender.com",
};
