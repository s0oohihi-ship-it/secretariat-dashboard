"use strict";

// 공용 API 키는 이 코드에 없습니다. 브라우저는 Google 로그인 후 릴레이가
// 발급한 세션 토큰만 사용합니다.

const CONFIG = window.SECRETARIAT_CONFIG || {};
const RELAY_URL = (CONFIG.RELAY_URL || "").replace(/\/+$/, "");
const GOOGLE_CLIENT_ID = CONFIG.GOOGLE_CLIENT_ID || "";

const SESSION_KEY = "secretariat.sessionToken";
const HISTORY_KEY = "secretariat.directHistory";
const CLEARED_KEY = "secretariat.agentClearedThrough";

const TARGETS = {
  muse: { name: "인절미", avatarClass: "avatar-muse", initial: "인" },
  pickle: { name: "지안", avatarClass: "avatar-pickle", initial: "지" },
  pickle: { name: "지안", avatarClass: "avatar-pickle", initial: "지" },
  pickle2: { name: "이안", avatarClass: "avatar-pickle", initial: "이" },
};

let selectedTarget = "muse";
let selectedAgentTarget = "all";
let agentTimer = null;

const $ = (id) => document.getElementById(id);

function sessionToken() {
  return sessionStorage.getItem(SESSION_KEY) || "";
}

async function relayFetch(path, options = {}) {
  const headers = Object.assign({}, options.headers || {});
  if (sessionToken()) headers["Authorization"] = "Bearer " + sessionToken();
  if (options.body) headers["Content-Type"] = "application/json";
  const response = await fetch(RELAY_URL + path, Object.assign({}, options, { headers }));
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) {
    throw new Error(data.error || ("요청 실패 (" + response.status + ")"));
  }
  return data;
}

function escapeHtml(text) {
  return String(text == null ? "" : text)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function formatTime(iso) {
  const date = new Date(iso);
  if (isNaN(date)) return "";
  return date.toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
}

function formatDate(iso) {
  const date = new Date(iso);
  if (isNaN(date)) return "";
  return date.toLocaleDateString("ko-KR", {
    year: "numeric", month: "long", day: "numeric", weekday: "long",
  });
}

// ---------------------------------------------------------------- 로그인

async function onGoogleCredential(response) {
  $("login-error").textContent = "";
  try {
    const data = await relayFetch("/api/auth/google", {
      method: "POST",
      body: JSON.stringify({ credential: response.credential }),
    });
    sessionStorage.setItem(SESSION_KEY, data.token);
    showApp();
  } catch (error) {
    $("login-error").textContent = "로그인에 실패했습니다: " + error.message;
  }
}

function initLogin() {
  if (!RELAY_URL || !GOOGLE_CLIENT_ID) {
    $("login-error").textContent =
      "config.js에 RELAY_URL과 GOOGLE_CLIENT_ID를 먼저 설정해 주세요.";
    return;
  }
  const tryInit = () => {
    if (!window.google || !google.accounts) {
      setTimeout(tryInit, 200);
      return;
    }
    google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: onGoogleCredential,
    });
    google.accounts.id.renderButton($("google-login-button"), {
      theme: "outline", size: "large", text: "signin_with",
    });
  };
  tryInit();
}

function showApp() {
  $("login-panel").hidden = true;
  $("app-panel").hidden = false;
  $("login-state").textContent = "로그인됨";
  renderDirectHistory();
  switchTab(true);
  pollReplies();
  setInterval(pollReplies, 25000);
  refreshOffice();
  setInterval(refreshOffice, 28000);
}

// ---------------------------------------------------------------- 지시 탭

function loadHistory() {
  try {
    return JSON.parse(sessionStorage.getItem(HISTORY_KEY) || "[]");
  } catch (e) {
    return [];
  }
}

function saveHistory(history) {
  sessionStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(-100)));
}

function renderDirectHistory() {
  const feed = $("direct-feed");
  feed.innerHTML = loadHistory().map((entry) => {
    const target = TARGETS[entry.target] || TARGETS.muse;
    const label = entry.kind === "reply"
      ? target.name + "의 답변"
      : target.name + "에게 보낸 지시";
    return '<div class="direct-item' + (entry.kind === "reply" ? " reply" : "") + '">' +
      '<div class="meta">' + escapeHtml(label) + " · " +
      escapeHtml(formatTime(entry.at)) + "</div>" +
      '<div class="body">' + escapeHtml(entry.text) + "</div></div>";
  }).join("");
  feed.scrollTop = feed.scrollHeight;
}

async function sendMessage(message, target) {
  return relayFetch("/api/muse-chat/send", {
    method: "POST",
    body: JSON.stringify({ message: message, source: "dashboard", target: target }),
  });
}

async function onDirectSend() {
  const input = $("direct-input");
  const message = input.value.trim();
  if (!message) return;
  $("direct-send").disabled = true;
  try {
    await sendMessage(message, selectedTarget);
    const history = loadHistory();
    history.push({
      kind: "sent", target: selectedTarget, text: message,
      at: new Date().toISOString(),
    });
    saveHistory(history);
    input.value = "";
    renderDirectHistory();
  } catch (error) {
    alert("전송에 실패했습니다: " + error.message);
  } finally {
    $("direct-send").disabled = false;
  }
}

async function pollReplies() {
  if (!sessionToken()) return;
  try {
    const data = await relayFetch("/api/muse-chat/replies");
    if (!data.items || data.items.length === 0) return;
    const history = loadHistory();
    for (const item of data.items) {
      history.push({
        kind: "reply", target: item.target || "muse", text: item.reply || "",
        at: item.replied_at || new Date().toISOString(),
      });
    }
    saveHistory(history);
    renderDirectHistory();
    for (const item of data.items) {
      await relayFetch("/api/muse-chat/ack", {
        method: "POST",
        body: JSON.stringify({ id: item.id }),
      }).catch(() => {});
    }
  } catch (error) {
    // 폴링 실패는 다음 주기에 다시 시도합니다.
  }
}

// ---------------------------------------------------------------- 채팅방 탭

function chatRowHtml({ mine, target, text, at, status }) {
  const info = TARGETS[target] || TARGETS.muse;
  const readLabel = status === "done" ? "읽음" : "전송됨";
  const meta = '<div class="chat-meta">' + escapeHtml(readLabel) + "<br>" +
    escapeHtml(formatTime(at)) + "</div>";
  if (mine) {
    return '<div class="chat-row mine"><div class="chat-main">' +
      '<div class="chat-bubble">' + escapeHtml(text) + "</div></div>" + meta + "</div>";
  }
  return '<div class="chat-row">' +
    '<span class="avatar ' + info.avatarClass + '" aria-hidden="true">' +
    info.initial + "</span>" +
    '<div class="chat-main"><div class="chat-name">' + escapeHtml(info.name) +
    '</div><div class="chat-bubble">' + escapeHtml(text) + "</div></div>" +
    meta + "</div>";
}

function renderAgentFeed(items) {
  const clearedThrough = sessionStorage.getItem(CLEARED_KEY) || "";
  const visible = items.filter(
    (item) => !clearedThrough || (item.created_at || "") > clearedThrough
  );
  let html = "";
  let lastDate = "";
  for (const item of visible) {
    const dateLabel = formatDate(item.created_at);
    if (dateLabel && dateLabel !== lastDate) {
      html += '<div class="date-divider">' + escapeHtml(dateLabel) + "</div>";
      lastDate = dateLabel;
    }
    const fromDashboard = !item.source || item.source === "dashboard";
    html += chatRowHtml({
      mine: fromDashboard,
      target: fromDashboard ? item.target : item.source,
      text: item.message,
      at: item.created_at, status: item.status,
    });
    if (item.status === "done" && item.reply) {
      html += chatRowHtml({
        mine: false, target: item.target, text: item.reply,
        at: item.replied_at || item.created_at, status: "done",
      });
    }
  }
  const feed = $("agent-feed");
  feed.innerHTML = html || '<div class="date-divider">아직 대화가 없습니다</div>';
  feed.scrollTop = feed.scrollHeight;
  return visible;
}

async function refreshAgentFeed() {
  if (!sessionToken()) return;
  try {
    const data = await relayFetch("/api/agent-chat/feed");
    renderAgentFeed(data.items || []);
  } catch (error) {
    // 다음 자동 갱신에서 다시 시도합니다.
  }
}

async function onAgentSend() {
  const input = $("agent-input");
  const message = input.value.trim();
  if (!message) return;
  $("agent-send").disabled = true;
  try {
    const targets = selectedAgentTarget === "all"
      ? ["muse", "pickle", "pickle2"]
      : [selectedAgentTarget];
    for (const target of targets) {
      await sendMessage(message, target);
    }
    input.value = "";
    await refreshAgentFeed();
  } catch (error) {
    alert("전송에 실패했습니다: " + error.message);
  } finally {
    $("agent-send").disabled = false;
  }
}

async function onAgentClear() {
  // 화면에서만 비웁니다. 서버 데이터는 삭제하지 않습니다.
  try {
    const data = await relayFetch("/api/agent-chat/feed");
    const items = data.items || [];
    const latest = items.length ? items[items.length - 1].created_at : "";
    if (latest) sessionStorage.setItem(CLEARED_KEY, latest);
  } catch (error) {
    sessionStorage.setItem(CLEARED_KEY, new Date().toISOString());
  }
  renderAgentFeed([]);
}

// ---------------------------------------------------------------- 오피스 맵

let selectedRoom = "all";
let officeItems = [];

const ROOM_INFO = {
  muse: { title: "인절미", sub: "조사 · 정리 · 초안 담당" },
  pickle: { title: "지안", sub: "피클AI 첫 번째 계정" },
  pickle2: { title: "이안", sub: "피클AI 두 번째 계정" },
  all: { title: "회의실", sub: "셋이 함께 보는 자리" },
};

function renderOfficeStatus() {
  const info = ROOM_INFO[selectedRoom] || ROOM_INFO.muse;
  $("status-title").textContent = info.title;
  $("status-sub").textContent = info.sub;
  document.querySelectorAll("[data-room]").forEach((el) =>
    el.classList.toggle("selected", el.dataset.room === selectedRoom));
  for (const target of ["muse", "pickle", "pickle2"]) {
    const busy = officeItems.some(
      (item) => item.target === target && item.status === "pending");
    document.querySelectorAll('[data-dot="' + target + '"]').forEach((dot) =>
      dot.classList.toggle("busy", busy));
  }
  const mine = selectedRoom === "all"
    ? officeItems
    : officeItems.filter((item) => item.target === selectedRoom);
  const pending = mine.filter((item) => item.status === "pending").length;
  const done = mine.filter((item) => item.status === "done");
  const last = done.length ? done[done.length - 1] : null;
  let html = '<div class="status-item"><span class="ic">📋</span><div>' +
    (pending ? "답변 대기 " + pending + "건" : "대기 중인 지시 없음") +
    "<small>완료 " + done.length + "건</small></div></div>";
  if (last) {
    html += '<div class="status-item"><span class="ic">💬</span><div>최근 답변' +
      "<small>" + escapeHtml((last.reply || "").slice(0, 120)) + "</small></div></div>";
  }
  $("status-items").innerHTML = html;
}

async function refreshOffice() {
  if (!sessionToken()) return;
  try {
    const data = await relayFetch("/api/agent-chat/feed");
    officeItems = data.items || [];
    renderOfficeStatus();
  } catch (error) {
    // 다음 자동 갱신에서 다시 시도합니다.
  }
}

function selectRoom(room) {
  selectedRoom = room;
  selectedAgentTarget = room;
  document.querySelectorAll(".agent-target-option").forEach((other) =>
    other.classList.toggle("selected", other.dataset.agentTarget === room));
  if (room !== "all") {
    selectedTarget = room;
    document.querySelectorAll("#panel-direct .target-option").forEach((other) =>
      other.classList.toggle("selected", other.dataset.target === room));
  }
  renderOfficeStatus();
  switchTab(true);
  $("agent-input").focus();
}

// ---------------------------------------------------------------- 탭 전환

function switchTab(agent) {
  $("tab-direct").classList.toggle("active", !agent);
  $("tab-agent").classList.toggle("active", agent);
  $("panel-direct").hidden = agent;
  $("panel-agent").hidden = !agent;
  if (agent) {
    refreshAgentFeed();
    if (!agentTimer) agentTimer = setInterval(refreshAgentFeed, 28000);
  } else if (agentTimer) {
    clearInterval(agentTimer);
    agentTimer = null;
  }
}

// ---------------------------------------------------------------- 초기화

document.querySelectorAll("#panel-direct .target-option").forEach((button) => {
  button.addEventListener("click", () => {
    selectedTarget = button.dataset.target;
    document.querySelectorAll("#panel-direct .target-option").forEach((other) =>
      other.classList.toggle("selected", other === button));
  });
});
document.querySelectorAll(".agent-target-option").forEach((button) => {
  button.addEventListener("click", () => {
    selectedAgentTarget = button.dataset.agentTarget;
    document.querySelectorAll(".agent-target-option").forEach((other) =>
      other.classList.toggle("selected", other === button));
  });
});
$("direct-send").addEventListener("click", onDirectSend);
$("agent-send").addEventListener("click", onAgentSend);
$("agent-clear").addEventListener("click", onAgentClear);
let currentBoard = null;
document.querySelectorAll("[data-folder]").forEach((el) => {
  el.addEventListener("click", () => {
    currentBoard = el.dataset.folder;
    const board = (window.BOARDS || {})[currentBoard] || { items: [] };
    $("board-title").textContent = board.title || currentBoard;
    const gaugeHtml = board.gauge
      ? '<div class="board-card"><div class="board-card-head"><strong>성장 균형도 (100점)</strong>' +
        '<span class="board-badge">양호 · 보완 필요</span></div>' +
        '<svg class="gauge" viewBox="0 0 200 110">' +
        '<path d="M 15 100 A 85 85 0 0 1 185 100" fill="none" stroke="#f0e9dd" stroke-width="16" stroke-linecap="round"/>' +
        '<path d="M 15 100 A 85 85 0 0 1 185 100" fill="none" stroke="#0d7a6f" stroke-width="16" stroke-linecap="round" stroke-dasharray="' +
        (Math.PI * 85 * board.gauge.score / 100).toFixed(1) + " " + (Math.PI * 85).toFixed(1) + '"/>' +
        '<text x="100" y="92" text-anchor="middle" font-size="34" font-weight="700" fill="#2e4a2f">' +
        board.gauge.score + "</text></svg>" +
        '<div class="gauge-caption">' + escapeHtml(board.gauge.caption) + "</div></div>"
      : "";
    const tabsHtml = board.tabs
      ? '<div class="board-tabs">' + board.tabs.map((tab, i) =>
          '<button type="button" class="board-tab' + (i === 0 ? " selected" : "") +
          '" data-board-tab="' + escapeHtml(tab) + '">' + escapeHtml(tab) + "</button>"
        ).join("") + "</div>"
      : "";
    $("board-sections").innerHTML = tabsHtml + gaugeHtml +
      (board.label ? '<div class="board-label">' + escapeHtml(board.label) + "</div>" : "") +
      (board.sections || []).map((section) =>
        '<div class="board-card"><div class="board-card-head"><strong>' +
        escapeHtml(section.title) + "</strong>" +
        (section.badge ? '<span class="board-badge">' + escapeHtml(section.badge) + "</span>" : "") +
        "</div>" +
        section.rows.map((row) =>
          '<div class="board-row">' +
          (row.tag ? '<span class="board-tag">' + escapeHtml(row.tag) + "</span>" : "") +
          "<div>" + escapeHtml(row.text) +
          (row.sub ? '<div class="board-sub">' + escapeHtml(row.sub) + "</div>" : "") +
          "</div></div>"
        ).join("") + "</div>"
      ).join("");
    $("board-items").innerHTML = board.items.map((item) =>
      '<li class="' + (item.done ? "done" : "") + '">' +
      (item.done ? "✅ " : "⬜ ") + escapeHtml(item.text) + "</li>"
    ).join("");
    const done = board.items.filter((i) => i.done).length;
    $("board-progress").textContent = done + " / " + board.items.length + " 완료";
    document.querySelectorAll(".office, .tabs, .panel").forEach((el) => { el.hidden = true; });
    $("board-view").hidden = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
});
$("board-back").addEventListener("click", () => {
  $("board-view").hidden = true;
  document.querySelectorAll(".office:not(#board-view), .tabs").forEach((el) => { el.hidden = false; });
  switchTab(true);
});
$("board-ask").addEventListener("click", () => {
  $("board-view").hidden = true;
  document.querySelectorAll(".office:not(#board-view), .tabs").forEach((el) => { el.hidden = false; });
  switchTab(true);
  const input = $("agent-input");
  input.value = "[" + currentBoard + "] ";
  input.focus();
});
document.querySelectorAll("[data-room]").forEach((el) => {
  el.addEventListener("click", () => selectRoom(el.dataset.room));
});
for (const theme of ["wood", "pink", "green"]) {
  $("theme-" + theme).addEventListener("click", () => {
    document.body.classList.remove("theme-pink", "theme-green");
    if (theme !== "wood") document.body.classList.add("theme-" + theme);
    for (const other of ["wood", "pink", "green"]) {
      $("theme-" + other).classList.toggle("selected", other === theme);
    }
  });
}
$("tab-direct").addEventListener("click", () => switchTab(false));
$("tab-agent").addEventListener("click", () => switchTab(true));

if (window.OFFICE_IMAGE) $("office-img").src = window.OFFICE_IMAGE;

if (sessionToken()) {
  showApp();
} else {
  initLogin();
}

document.querySelectorAll("[data-chip]").forEach((chip) => {
  chip.addEventListener("click", () => {
    document.querySelectorAll("[data-chip]").forEach((c) =>
      c.classList.toggle("selected", c === chip));
    document.querySelectorAll("[data-group]").forEach((el) => {
      el.style.display =
        chip.dataset.chip === "all" || el.dataset.group === chip.dataset.chip
          ? "" : "none";
    });
  });
});
$("folder-search").addEventListener("input", (event) => {
  const query = event.target.value.trim();
  document.querySelectorAll("[data-folder]").forEach((el) => {
    el.style.display = !query || el.textContent.includes(query) ? "" : "none";
  });
});

document.addEventListener("click", (event) => {
  const tab = event.target.closest("[data-board-tab]");
  if (!tab) return;
  document.querySelectorAll("[data-board-tab]").forEach((el) =>
    el.classList.toggle("selected", el === tab));
  document.querySelectorAll("[data-tab-card]").forEach((card) => {
    card.style.display =
      !card.dataset.tabCard || card.dataset.tabCard === tab.dataset.boardTab
        ? "" : "none";
  });
});
