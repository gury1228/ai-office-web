/* AI 비서실 대시보드 — 공개 정적 화면 (비밀값 없음) */
(function () {
  "use strict";

  var CFG = window.AI_OFFICE_CONFIG || {};
  var RELAY = String(CFG.RELAY_BASE_URL || "").trim().replace(/\/+$/, "");
  var GOOGLE_CLIENT_ID = String(CFG.GOOGLE_CLIENT_ID || "").trim();
  var CONFIGURED =
    Boolean(RELAY && GOOGLE_CLIENT_ID) &&
    !/YOUR|CHANGEME|example/i.test(RELAY) &&
    !/YOUR|CHANGEME|example/i.test(GOOGLE_CLIENT_ID);

  var SESSION_KEY = "ai-office:session";
  var MODE_KEY = "ai-office:composer-mode";
  var TURNS_KEY = "ai-office:meeting-turns";

  var ORDER_POLL_MS = 25000;
  var FEED_POLL_MS = 28000;
  var ALLOWED_TURNS = [4, 6, 8, 9, 12, 16];

  var SPEAKERS = {
    web: { name: "콩콩(뮤즈)", cls: "muse" },
    "agent-room": { name: "콩콩(뮤즈)", cls: "muse" },
    pickle: { name: "마루", cls: "pickle" },
    cue: { name: "빵폰(Cue)", cls: "cue" },
    nunew: { name: "누뉴", cls: "nunew" },
  };

  var state = {
    session: null,
    tab: "orders",
    target: "web",
    meetingMode: false,
    turns: 4,
    orderItems: [],
    chatItems: [],
    cleared: false,
    clearedCount: 0,
    timers: {},
    googleReady: false,
    syncedAt: 0,
  };

  var els = {};
  var toastTimer = null;

  function $(id) {
    return document.getElementById(id);
  }

  function cacheEls() {
    els.loginView = $("login-view");
    els.loginBody = $("login-body");
    els.loginError = $("login-error");
    els.appView = $("app-view");
    els.userEmail = $("user-email");
    els.logout = $("logout");
    els.tabOrders = $("tab-orders");
    els.tabChat = $("tab-chat");
    els.ordersBadge = $("orders-badge");
    els.chatBadge = $("chat-badge");
    els.panelOrders = $("panel-orders");
    els.panelChat = $("panel-chat");
    els.orderForm = $("order-form");
    els.orderInput = $("order-input");
    els.orderSend = $("order-send");
    els.orderHint = $("order-hint");
    els.orderCount = $("order-count");
    els.orderList = $("order-list");
    els.targetCards = Array.prototype.slice.call(document.querySelectorAll(".target-card"));
    els.chatFeed = $("chat-feed");
    els.chatStatus = $("chat-status");
    els.liveDot = $("live-dot");
    els.chatForm = $("chat-form");
    els.chatInput = $("chat-input");
    els.chatSend = $("chat-send");
    els.chatClear = $("chat-clear");
    els.chatRestore = $("chat-restore");
    els.modeSingle = $("mode-single");
    els.modeMeeting = $("mode-meeting");
    els.turnPills = $("turn-pills");
    els.composerNote = $("composer-note");
    els.toast = $("toast");
  }

  // ------------------------------------------------------------------ utils
  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function speaker(source) {
    return SPEAKERS[source] || SPEAKERS.web;
  }

  function fmtTime(iso) {
    if (!iso) return "";
    var date = new Date(iso);
    if (isNaN(date.getTime())) return "";
    try {
      return date.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
    } catch (_) {
      return "";
    }
  }

  function stripMeetingHeader(message) {
    return String(message || "").replace(/^\[자동\s*회의\s*\d+\s*\/\s*\d+\]\s*(주제\s*:\s*)?/, "");
  }

  function isOrderItem(item) {
    return !item.meeting_id && (item.source === "web" || item.source === "pickle");
  }

  function isChatItem(item) {
    return Boolean(item.meeting_id) || item.source === "agent-room";
  }

  function toast(message, kind) {
    els.toast.textContent = message;
    els.toast.className = "toast" + (kind === "error" ? " error" : "");
    els.toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      els.toast.hidden = true;
    }, kind === "error" ? 4200 : 2600);
  }

  function autoGrow(textarea, max) {
    textarea.style.height = "auto";
    textarea.style.height = Math.min(textarea.scrollHeight, max || 120) + "px";
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      if (document.querySelector('script[src="' + src + '"]')) return resolve();
      var script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.defer = true;
      script.onload = function () {
        resolve();
      };
      script.onerror = function () {
        reject(new Error("script load failed"));
      };
      document.head.appendChild(script);
    });
  }

  // ------------------------------------------------------------------ auth
  function loadSession() {
    try {
      var raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && parsed.token ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function saveSession(session) {
    state.session = session;
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch (_) {
      /* 저장 실패해도 현재 탭에서는 동작 */
    }
  }

  function clearSession() {
    state.session = null;
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch (_) {
      /* noop */
    }
  }

  function setLoginError(message) {
    if (!message) {
      els.loginError.hidden = true;
      els.loginError.textContent = "";
      return;
    }
    els.loginError.textContent = message;
    els.loginError.hidden = false;
  }

  function showLogin(message) {
    stopPolling();
    els.appView.hidden = true;
    els.loginView.hidden = false;
    setLoginError(message || "");
    renderLogin();
  }

  function renderLogin() {
    if (!CONFIGURED) {
      els.loginBody.innerHTML =
        '<div class="config-help">' +
        "<strong>config.js 설정이 필요해요</strong>" +
        "<p style=\"margin:0 0 6px\">아래 두 값을 채우면 로그인 버튼이 나타납니다.</p>" +
        "<p style=\"margin:0 0 4px\"><code>GOOGLE_CLIENT_ID</code> — Google Cloud OAuth 웹 클라이언트 ID</p>" +
        "<p style=\"margin:0\"><code>RELAY_BASE_URL</code> — Render 릴레이 주소 (예: https://ai-office-relay.onrender.com)</p>" +
        "</div>";
      return;
    }
    els.loginBody.innerHTML =
      '<div id="google-button" class="google-button"></div>' +
      '<p class="login-note">허용된 Google 계정만 들어올 수 있어요.</p>';

    loadScript("https://accounts.google.com/gsi/client")
      .then(function () {
        if (!window.google || !window.google.accounts || !window.google.accounts.id) {
          throw new Error("google identity unavailable");
        }
        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: onGoogleCredential,
          auto_select: false,
          cancel_on_tap_outside: true,
        });
        var mount = $("google-button");
        if (mount) {
          window.google.accounts.id.renderButton(mount, {
            type: "standard",
            theme: "outline",
            size: "large",
            shape: "pill",
            text: "signin_with",
            locale: "ko",
            width: 300,
          });
        }
        state.googleReady = true;
      })
      .catch(function () {
        setLoginError("Google 로그인 스크립트를 불러오지 못했어요. 새로고침해 주세요.");
      });
  }

  function onGoogleCredential(response) {
    if (!response || !response.credential) return;
    setLoginError("");
    fetch(RELAY + "/api/auth/google", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credential: response.credential }),
    })
      .then(function (res) {
        return res.json().then(function (body) {
          return { ok: res.ok, status: res.status, body: body || {} };
        });
      })
      .then(function (result) {
        if (!result.ok || !result.body.session_token) {
          setLoginError(
            typeof result.body.detail === "string"
              ? result.body.detail
              : "로그인하지 못했어요. 허용된 계정인지 확인해 주세요."
          );
          return;
        }
        saveSession({
          token: result.body.session_token,
          email: result.body.email || "",
          name: result.body.name || "",
        });
        enterApp();
      })
      .catch(function () {
        setLoginError("서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.");
      });
  }

  function handleAuthExpired() {
    if (!state.session && els.appView.hidden) return;
    clearSession();
    showLogin("세션이 만료됐어요. 다시 로그인해 주세요.");
  }

  function logout() {
    clearSession();
    state.orderItems = [];
    state.chatItems = [];
    showLogin("");
  }

  // ------------------------------------------------------------------ api
  function ApiError(message, status) {
    this.name = "ApiError";
    this.message = message;
    this.status = status || 0;
  }
  ApiError.prototype = Object.create(Error.prototype);

  function api(path, options) {
    options = options || {};
    if (!state.session) {
      return Promise.reject(new ApiError("로그인이 필요합니다.", 401));
    }
    var headers = { Accept: "application/json" };
    if (options.body) headers["Content-Type"] = "application/json";
    headers.Authorization = "Bearer " + state.session.token;

    return fetch(RELAY + path, {
      method: options.method || "GET",
      headers: headers,
      body: options.body,
      cache: "no-store",
    })
      .then(function (res) {
        if (res.status === 401) {
          handleAuthExpired();
          throw new ApiError("세션이 만료됐어요.", 401);
        }
        if (res.status === 429) {
          var retry = res.headers.get("Retry-After");
          throw new ApiError(
            retry ? "요청이 너무 많아요. " + retry + "초 뒤에 다시 시도해 주세요." : "요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.",
            429
          );
        }
        if (!res.ok) {
          return res
            .json()
            .catch(function () {
              return {};
            })
            .then(function (body) {
              throw new ApiError(
                typeof body.detail === "string" ? body.detail : "요청을 처리하지 못했어요. (" + res.status + ")",
                res.status
              );
            });
        }
        return res.json();
      })
      .catch(function (err) {
        if (err instanceof ApiError) throw err;
        throw new ApiError("서버에 연결하지 못했어요. 네트워크를 확인해 주세요.", 0);
      });
  }

  // ------------------------------------------------------------------ app
  function enterApp() {
    els.loginView.hidden = true;
    els.appView.hidden = false;
    els.userEmail.textContent = state.session.email || "로그인됨";
    setMeetingMode(state.meetingMode, { persist: false });
    setTurns(state.turns, { persist: false });
    setTab("orders");
    startPolling();
    syncFeed().catch(function () {});
  }

  function setTab(tab) {
    var orders = tab === "orders";
    state.tab = tab;
    els.tabOrders.classList.toggle("active", orders);
    els.tabChat.classList.toggle("active", !orders);
    els.tabOrders.setAttribute("aria-selected", String(orders));
    els.tabChat.setAttribute("aria-selected", String(!orders));
    els.panelOrders.hidden = !orders;
    els.panelChat.hidden = orders;

    if (orders) {
      renderOrders();
      loadOrders().catch(reportError);
    } else {
      renderChat();
      window.requestAnimationFrame(function () {
        els.chatFeed.scrollTop = els.chatFeed.scrollHeight;
      });
    }
  }

  function reportError(err) {
    if (!err || err.status === 401) return;
    toast(err.message || "문제가 생겼어요.", "error");
  }

  // ------------------------------------------------------------------ 탭 1
  function updateOrderBadge() {
    var count = state.orderItems.filter(function (item) {
      return item.status === "done" && !item.acked;
    }).length;
    els.ordersBadge.hidden = count === 0;
    els.ordersBadge.textContent = count > 9 ? "9+" : String(count);
  }

  function loadOrders(options) {
    options = options || {};
    return api("/api/agent-chat/feed?limit=200").then(function (data) {
      var items = (data.items || []).filter(isOrderItem);
      state.orderItems = items.slice(-40).reverse();
      updateOrderBadge();
      if (state.tab === "orders") {
        renderOrders();
        ackVisibleOrders();
      }
      state.syncedAt = Date.now();
      return data;
    });
  }

  function ackVisibleOrders() {
    state.orderItems.forEach(function (item) {
      if (item.status !== "done" || item.acked) return;
      api("/api/muse-chat/ack", { method: "POST", body: JSON.stringify({ id: item.id }) })
        .then(function () {
          item.acked = true;
          updateOrderBadge();
        })
        .catch(function () {});
    });
  }

  function renderOrders() {
    els.orderCount.textContent = String(state.orderItems.length);
    if (!state.orderItems.length) {
      els.orderList.innerHTML =
        '<div class="empty-state"><span class="emoji">🗂️</span>아직 보낸 지시가 없어요.<br />위에서 대상을 고르고 첫 지시를 보내 보세요.</div>';
      return;
    }
    els.orderList.innerHTML = state.orderItems
      .map(function (item) {
        var sp = speaker(item.source);
        var status =
          item.status === "done"
            ? '<span class="status done">답변 도착</span>'
            : '<span class="status pending"><span class="pulse"></span>답변 대기</span>';
        var answer =
          item.status === "done" && item.reply
            ? '<div class="order-a">' + escapeHtml(item.reply) + "</div>"
            : '<div class="order-a waiting">답변을 기다리는 중이에요…</div>';
        return (
          '<article class="order-card">' +
          '<div class="order-meta">' +
          '<span class="tag ' + sp.cls + '"><span class="avatar tiny ' + sp.cls + '">' +
          avatarLetter(sp.cls) +
          "</span>" + escapeHtml(sp.name) + "</span>" +
          "<time>" + escapeHtml(fmtTime(item.created_at)) + "</time>" +
          status +
          "</div>" +
          '<p class="order-q">' + escapeHtml(item.topic || item.message) + "</p>" +
          answer +
          "</article>"
        );
      })
      .join("");
  }

  function selectTarget(target) {
    state.target = target === "pickle" || target === "cue" || target === "nunew" ? target : "web";
    els.targetCards.forEach(function (card) {
      var selected = card.dataset.target === state.target;
      card.classList.toggle("selected", selected);
      card.setAttribute("aria-checked", String(selected));
    });
    els.orderHint.textContent = speaker(state.target).name + "에게 1회 질문";
  }

  function sendOrder(event) {
    event.preventDefault();
    var text = els.orderInput.value.trim();
    if (!text) {
      els.orderInput.focus();
      return;
    }
    els.orderSend.disabled = true;
    api("/api/muse-chat/send", {
      method: "POST",
      body: JSON.stringify({ message: text, source: state.target, meeting_turns: 1 }),
    })
      .then(function (data) {
        els.orderInput.value = "";
        state.orderItems.unshift(data.item);
        renderOrders();
        updateOrderBadge();
        toast(speaker(data.item.source).name + "에게 전달했어요");
        window.setTimeout(function () {
          loadOrders().catch(function () {});
        }, 5000);
      })
      .catch(reportError)
      .then(function () {
        els.orderSend.disabled = false;
      });
  }

  // ------------------------------------------------------------------ 탭 2
  function updateChatBadge() {
    var count = state.chatItems.filter(function (item) {
      return item.status !== "done";
    }).length;
    els.chatBadge.hidden = count === 0;
    els.chatBadge.textContent = count > 9 ? "9+" : String(count);
  }

  function syncFeed() {
    els.liveDot.classList.add("syncing");
    return api("/api/agent-chat/feed?limit=200")
      .then(function (data) {
        state.chatItems = (data.items || []).filter(isChatItem);
        state.syncedAt = Date.now();
        updateChatBadge();
        if (state.tab === "chat") renderChat();
        return data;
      })
      .finally(function () {
        els.liveDot.classList.remove("syncing");
      });
  }

  function updateChatStatus() {
    var pending = state.chatItems.filter(function (item) {
      return item.status !== "done";
    });
    if (pending.length) {
      els.chatStatus.textContent = "⏳ 다음 답변을 기다려요 · " + speaker(pending[0].source).name;
    } else if (state.chatItems.length) {
      els.chatStatus.textContent = "✅ 모든 답변이 도착했어요";
    } else {
      els.chatStatus.textContent = "질문을 보내면 답이 이어져요";
    }
  }

  function userBubble(item) {
    var badge = item.meeting_id
      ? '<span class="turn-badge">회의 ' + escapeHtml(item.turn_index) + "/" + escapeHtml(item.max_turns) + "</span>"
      : "";
    return (
      '<div class="msg user">' +
      '<div class="bubble-wrap">' +
      '<div class="name">나 ' + badge + "<time>" + escapeHtml(fmtTime(item.created_at)) + "</time></div>" +
      '<div class="bubble">' + escapeHtml(item.topic || stripMeetingHeader(item.message)) + "</div>" +
      "</div>" +
      '<span class="avatar user" aria-hidden="true">나</span>' +
      "</div>"
    );
  }

  function avatarLetter(cls) {
    if (cls === "muse") return "콩";
    if (cls === "cue") return "빵";
    if (cls === "nunew") return "누";
    return "마";
  }

  function agentBubble(item) {
    var sp = speaker(item.source);
    var badge = item.meeting_id
      ? '<span class="turn-badge">회의 ' + escapeHtml(item.turn_index) + "/" + escapeHtml(item.max_turns) + "</span>"
      : "";
    return (
      '<div class="msg ' + sp.cls + '">' +
      '<span class="avatar ' + sp.cls + '" aria-hidden="true">' + avatarLetter(sp.cls) + "</span>" +
      '<div class="bubble-wrap">' +
      '<div class="name">' + escapeHtml(sp.name) + badge +
      "<time>" + escapeHtml(fmtTime(item.replied_at || item.created_at)) + "</time></div>" +
      '<div class="bubble">' + escapeHtml(item.reply) + "</div>" +
      "</div>" +
      "</div>"
    );
  }

  function typingBubble(item) {
    var sp = speaker(item.source);
    var badge = item.meeting_id
      ? '<span class="turn-badge">회의 ' + escapeHtml(item.turn_index) + "/" + escapeHtml(item.max_turns) + "</span>"
      : "";
    return (
      '<div class="msg ' + sp.cls + '">' +
      '<span class="avatar ' + sp.cls + '" aria-hidden="true">' + avatarLetter(sp.cls) + "</span>" +
      '<div class="bubble-wrap">' +
      '<div class="name">' + escapeHtml(sp.name) + badge + "</div>" +
      '<div class="bubble typing" aria-label="답변 준비 중"><span></span><span></span><span></span></div>' +
      "</div>" +
      "</div>"
    );
  }

  function renderChat() {
    var feed = els.chatFeed;
    var nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 90;

    if (state.cleared) {
      var hidden = Math.max(0, state.chatItems.length - state.clearedCount);
      feed.innerHTML =
        '<div class="chat-empty"><span class="emoji">🧹</span><strong>화면을 정리했어요</strong>' +
        "<span>" + (hidden > 0 ? "새 메시지 " + hidden + "개가 도착했어요. " : "") +
        "되돌리기를 누르면 다시 보여요.</span></div>";
      updateChatStatus();
      return;
    }

    if (!state.chatItems.length) {
      feed.innerHTML =
        '<div class="chat-empty"><span class="emoji">🤝</span><strong>아직 대화가 없어요</strong>' +
        "<span>1회 질문으로 답을 받거나, 자동 회의로 두 AI의 대화를 이어 붙여 보세요.</span></div>";
      updateChatStatus();
      return;
    }

    var html = "";
    var lastMeeting = null;
    state.chatItems.forEach(function (item) {
      var sp = speaker(item.source);
      var meeting = Boolean(item.meeting_id);
      var isRelay = meeting && Number(item.turn_index) >= 2;

      if (meeting && item.meeting_id !== lastMeeting) {
        html +=
          '<div class="meeting-divider"><span>자동 회의 · ' +
          escapeHtml(item.max_turns || "?") +
          "턴</span></div>";
        lastMeeting = item.meeting_id;
      }

      if (isRelay) {
        var label = item.status === "done" ? sp.name + " 답변 도착" : sp.name + "에게 전달 중";
        html +=
          '<div class="relay-line"><span>🤝 회의 ' +
          escapeHtml(item.turn_index) + "/" + escapeHtml(item.max_turns) +
          " · " + escapeHtml(label) + "</span></div>";
      } else {
        html += userBubble(item);
      }

      html += item.status === "done" && item.reply ? agentBubble(item) : typingBubble(item);

      if (meeting && Number(item.turn_index) === Number(item.max_turns) && item.status === "done") {
        html += '<div class="meeting-end">🏁 회의 ' + escapeHtml(item.max_turns) + "턴 종료</div>";
      }
    });

    feed.innerHTML = html;
    if (nearBottom) feed.scrollTop = feed.scrollHeight;
    updateChatStatus();
  }

  function setMeetingMode(on, options) {
    options = options || {};
    state.meetingMode = Boolean(on);
    els.modeSingle.classList.toggle("active", !state.meetingMode);
    els.modeMeeting.classList.toggle("active", state.meetingMode);
    els.modeSingle.setAttribute("aria-pressed", String(!state.meetingMode));
    els.modeMeeting.setAttribute("aria-pressed", String(state.meetingMode));
    els.turnPills.hidden = !state.meetingMode;
    if (state.meetingMode) {
      els.chatInput.placeholder = state.turns + "턴 회의 주제를 적어 주세요";
      els.composerNote.textContent = "뮤즈 → 피클 → … " + state.turns + "턴 동안 자동으로 이어져요";
    } else {
      els.chatInput.placeholder = "무엇이든 물어보세요";
      els.composerNote.textContent = "메타 뮤즈가 먼저 답해요";
    }
    if (options.persist !== false) {
      try {
        sessionStorage.setItem(MODE_KEY, state.meetingMode ? "meeting" : "single");
      } catch (_) {}
    }
    scrollChatToBottom();
  }

  function setTurns(turns, options) {
    options = options || {};
    var value = Number(turns);
    state.turns = ALLOWED_TURNS.indexOf(value) >= 0 ? value : 4;
    Array.prototype.forEach.call(els.turnPills.querySelectorAll(".turn-pill"), function (pill) {
      var active = Number(pill.dataset.turns) === state.turns;
      pill.classList.toggle("active", active);
      pill.setAttribute("aria-pressed", String(active));
    });
    if (options.persist !== false) {
      try {
        sessionStorage.setItem(TURNS_KEY, String(state.turns));
      } catch (_) {}
    }
    if (state.meetingMode) {
      els.chatInput.placeholder = state.turns + "턴 회의 주제를 적어 주세요";
      els.composerNote.textContent = "뮤즈 → 피클 → … " + state.turns + "턴 동안 자동으로 이어져요";
    }
    scrollChatToBottom();
  }

  function scrollChatToBottom() {
    if (state.tab !== "chat") return;
    var apply = function () {
      els.chatFeed.scrollTop = els.chatFeed.scrollHeight;
    };
    window.requestAnimationFrame(apply);
    window.setTimeout(apply, 140);
  }

  function sendChat(event) {
    event.preventDefault();
    var text = els.chatInput.value.trim();
    if (!text) {
      els.chatInput.focus();
      return;
    }
    var meeting = state.meetingMode;
    var payload = {
      message: text,
      source: "agent-room",
      meeting_turns: meeting ? state.turns : 1,
    };
    if (meeting) {
      payload.participants = ["agent-room", "cue", "nunew", "pickle"];
    }
    els.chatSend.disabled = true;
    api("/api/muse-chat/send", { method: "POST", body: JSON.stringify(payload) })
      .then(function (data) {
        els.chatInput.value = "";
        els.chatInput.style.height = "";
        state.cleared = false;
        els.chatClear.hidden = false;
        els.chatRestore.hidden = true;
        state.chatItems.push(data.item);
        renderChat();
        els.chatFeed.scrollTop = els.chatFeed.scrollHeight;
        toast(meeting ? state.turns + "턴 회의를 시작했어요" : "메타 뮤즈에게 전달했어요");
        window.setTimeout(function () {
          syncFeed().catch(function () {});
        }, 4000);
      })
      .catch(reportError)
      .then(function () {
        els.chatSend.disabled = false;
      });
  }

  function clearChatView() {
    state.cleared = true;
    state.clearedCount = state.chatItems.length;
    els.chatClear.hidden = true;
    els.chatRestore.hidden = false;
    renderChat();
    toast("화면에서만 정리했어요. 되돌릴 수 있어요.");
  }

  function restoreChatView() {
    state.cleared = false;
    els.chatClear.hidden = false;
    els.chatRestore.hidden = true;
    renderChat();
    els.chatFeed.scrollTop = els.chatFeed.scrollHeight;
  }

  // ------------------------------------------------------------------ polling
  function startPolling() {
    stopPolling();
    state.timers.orders = window.setInterval(function () {
      loadOrders({ quiet: true }).catch(function () {});
    }, ORDER_POLL_MS);
    state.timers.chat = window.setInterval(function () {
      syncFeed().catch(function () {});
    }, FEED_POLL_MS);
  }

  function stopPolling() {
    Object.keys(state.timers).forEach(function (key) {
      window.clearInterval(state.timers[key]);
      delete state.timers[key];
    });
  }

  // ------------------------------------------------------------------ events
  function bindEvents() {
    els.tabOrders.addEventListener("click", function () {
      setTab("orders");
    });
    els.tabChat.addEventListener("click", function () {
      setTab("chat");
    });

    els.targetCards.forEach(function (card) {
      card.addEventListener("click", function () {
        selectTarget(card.dataset.target);
      });
    });

    els.orderForm.addEventListener("submit", sendOrder);
    els.orderInput.addEventListener("keydown", function (event) {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        els.orderForm.requestSubmit();
      }
    });

    els.chatForm.addEventListener("submit", sendChat);
    els.chatInput.addEventListener("input", function () {
      autoGrow(els.chatInput, 120);
      scrollChatToBottom();
    });
    els.chatInput.addEventListener("keydown", function (event) {
      var finePointer = window.matchMedia && window.matchMedia("(pointer: fine)").matches;
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing && finePointer) {
        event.preventDefault();
        els.chatForm.requestSubmit();
      }
    });

    els.modeSingle.addEventListener("click", function () {
      setMeetingMode(false);
    });
    els.modeMeeting.addEventListener("click", function () {
      setMeetingMode(true);
    });
    Array.prototype.forEach.call(els.turnPills.querySelectorAll(".turn-pill"), function (pill) {
      pill.addEventListener("click", function () {
        setTurns(pill.dataset.turns);
      });
    });

    els.chatClear.addEventListener("click", clearChatView);
    els.chatRestore.addEventListener("click", restoreChatView);
    els.logout.addEventListener("click", logout);
  }

  // ------------------------------------------------------------------ boot
  function boot() {
    cacheEls();
    bindEvents();

    var storedMode = null;
    var storedTurns = null;
    try {
      storedMode = sessionStorage.getItem(MODE_KEY);
      storedTurns = sessionStorage.getItem(TURNS_KEY);
    } catch (_) {}
    state.meetingMode = storedMode === "meeting";
    state.turns = ALLOWED_TURNS.indexOf(Number(storedTurns)) >= 0 ? Number(storedTurns) : 4;

    var session = loadSession();
    if (session) {
      state.session = session;
      enterApp();
    } else {
      showLogin("");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
