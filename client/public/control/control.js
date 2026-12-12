(() => {
  "use strict";

  const state = {
    account: null,
    snapshot: null,
    canReviewSignIns: false,
    rooms: [],
    ticTacToeRooms: [],
    stats: null,
    health: null,
    samples: [],
    activeOperation: null,
    currentSection: "overview",
  };

  const $ = (id) => document.getElementById(id);
  const queryAll = (selector) => Array.from(document.querySelectorAll(selector));
  const OPERATION_TOAST_MINIMIZED_KEY = "hgr-control-operation-toast-minimized";
  const OPERATION_TOAST_CORNER_KEY = "hgr-control-operation-toast-corner";
  const OPERATION_DISMISSED_KEY_PREFIX = "hgr-control-operation-dismissals-v1:";
  const CONTROL_SESSION_OPENED_AT = Date.now();
  const observedRunningOperationIds = new Set();
  const OPERATION_TOAST_CORNERS = new Set(["top-left", "top-right", "bottom-left", "bottom-right"]);
  let operationToastClickSuppressedUntil = 0;
  let publicAccessState = null;
  let publicAccessBusy = false;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function clear(node) {
    while (node?.firstChild) node.removeChild(node.firstChild);
  }

  async function api(path) {
    const response = await fetch(path, {
      credentials: "include",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    let body = null;
    try { body = await response.json(); } catch { body = null; }
    if (!response.ok) {
      const error = new Error(body?.reason || `Request failed (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    return body;
  }

  function showAccess(title, copy) {
    $("accessTitle").textContent = title;
    $("accessCopy").textContent = copy;
    $("accessState").hidden = false;
  }

  function hideAccess() {
    $("accessState").hidden = true;
  }

  function formatUptime(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const days = Math.floor(total / 86400);
    const hours = Math.floor((total % 86400) / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    if (days) return `${days}d ${hours}h`;
    if (hours) return `${hours}h ${minutes}m`;
    return `${minutes}m`;
  }

  function formatWhen(value) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "—";
    return date.toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  }

  function formatUkMaintenanceDeadline(timestamp) {
    if (!Number.isFinite(Number(timestamp))) return "—";
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit", timeZoneName: "short",
    }).format(new Date(Number(timestamp)));
  }

  function formatMaintenanceZone(timestamp, zone) {
    if (!Number.isSafeInteger(timestamp) || !zone) return "—";
    try {
      return new Intl.DateTimeFormat("en-GB", {
        timeZone: zone, day: "2-digit", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit", timeZoneName: "short",
      }).format(timestamp) + " (" + zone + ")";
    } catch { return "Invalid time zone"; }
  }

  function normalise(value) {
    return String(value || "").trim().toLocaleLowerCase();
  }

  function gamePath(room) {
    const code = encodeURIComponent(room.code);
    if (room.game === "mega-board") return `/game/${code}`;
    return `/${encodeURIComponent(room.game)}/${code}`;
  }

  function spectatePath(room) {
    const code = encodeURIComponent(room.code);
    if (room.game === "mega-board") return `/spectate/mega/${code}`;
    return gamePath(room);
  }

  function roomDuration(room) {
    const start = Number(room.startedAt || room.createdAt || 0);
    if (!start) return "—";
    const seconds = Math.max(0, Math.floor((Date.now() - start) / 1000));
    if (seconds >= 3600) return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
    return `${Math.floor(seconds / 60)}m`;
  }

  function currentRoom() {
    const name = normalise(state.account?.displayName);
    if (!name) return null;
    return state.rooms.find((room) => room.humanPlayers?.some((player) => normalise(player) === name)) || null;
  }

  function closeMobileMore(returnFocus = false) {
    const panel = $("controlMobileMore");
    const trigger = $("controlMobileMoreButton");
    if (!panel || panel.hidden) return false;
    panel.hidden = true;
    trigger?.setAttribute("aria-expanded", "false");
    if (returnFocus) trigger?.focus();
    return true;
  }

  function setSection(section) {
    const wasMobileMenuOpen = closeMobileMore();
    // The expanded mobile report lives inside Operations and must never float
    // over unrelated pages. Going elsewhere restores the small status chip.
    if (section !== "operations" && operationToastIsMobile()
      && $("operationToast")?.classList.contains("is-inline")) {
      $("operationDetails").hidden = true;
      $("operationToastToggle").setAttribute("aria-expanded", "false");
      setOperationToastMinimized(true, false);
    }
    state.currentSection = section;
    syncSignInReview();
    queryAll(".control-section").forEach((panel) => panel.classList.toggle("is-active", panel.dataset.panel === section));
    queryAll("[data-section]").forEach((button) => {
      const active = button.dataset.section === section;
      button.classList.toggle("is-active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    const extraSection = ["players", "performance", "development", "audit"].includes(section);
    const moreButton = $("controlMobileMoreButton");
    moreButton?.classList.toggle("is-active", extraSection);
    if (extraSection) moreButton?.setAttribute("aria-current", "page");
    else moreButton?.removeAttribute("aria-current");
    const titles = {
      overview: "Control overview",
      live: "Live HGR",
      games: "Games hub",
      players: "Players",
      performance: "Performance centre",
      operations: "Operations",
      development: "Development activity",
      audit: "Audit history",
    };
    $("sectionTitle").textContent = titles[section] || "HGR Control";
    if (wasMobileMenuOpen) {
      $("sectionTitle").tabIndex = -1;
      $("sectionTitle").focus({ preventScroll: true });
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderAvatar(container, account) {
    clear(container);
    const fallback = account.avatar || account.displayName?.slice(0, 2).toUpperCase() || "?";
    container.style.background = "";
    if (!account.profilePicture) {
      if (account.playerColor) container.style.background = account.playerColor;
      container.textContent = fallback;
      return;
    }
    const image = document.createElement("img");
    image.alt = "";
    image.src = account.profilePicture;
    image.addEventListener("error", () => {
      clear(container);
      if (account.playerColor) container.style.background = account.playerColor;
      container.textContent = fallback;
    }, { once: true });
    container.appendChild(image);
  }

  function renderIdentity() {
    const account = state.account;
    if (!account) return;
    $("profileName").textContent = account.displayName;
    $("profileRole").textContent = account.role === "owner" ? "Halieus owner" : "Administrator";
    renderAvatar($("profileAvatar"), account);
  }

  function renderNowPlaying() {
    const room = currentRoom();
    const body = $("nowPlayingBody");
    const gamesCurrent = $("gamesCurrent");
    clear(body);
    clear(gamesCurrent);

    if (!room) {
      $("nowPlayingTitle").textContent = "No active game";
      $("nowPlayingBadge").textContent = "IDLE";
      $("nowPlayingBadge").classList.remove("is-live");
      $("nowPlayingActions").hidden = true;
      body.appendChild(element("p", "", "Your active HGR game will appear here automatically when this account is seated in a live room."));
      const heading = element("div", "card-heading");
      const headingCopy = element("div");
      headingCopy.append(element("p", "eyebrow", "CURRENT GAME"), element("h2", "", "Nothing active right now"));
      heading.appendChild(headingCopy);
      gamesCurrent.appendChild(heading);
      gamesCurrent.appendChild(element("p", "empty-state", "Start or join an HGR game and it will be tracked here live."));
      return;
    }

    $("nowPlayingTitle").textContent = room.gameTitle;
    $("nowPlayingBadge").textContent = room.started ? "PLAYING" : "LOBBY";
    $("nowPlayingBadge").classList.add("is-live");
    $("nowPlayingActions").hidden = false;
    $("openGameAction").href = gamePath(room);
    $("spectateGameAction").href = spectatePath(room);
    $("spectateGameAction").hidden = !room.spectatable;

    const intro = element("p", "", `Room ${room.code} · ${room.phase || (room.started ? "playing" : "lobby")}`);
    const meta = element("div", "now-playing-meta");
    [
      `${room.playerCount}/${room.maximumPlayers} seats`,
      `${room.spectatorCount || 0} spectator${room.spectatorCount === 1 ? "" : "s"}`,
      room.matchMode || "casual",
      roomDuration(room),
    ].forEach((value) => meta.appendChild(element("span", "", value)));
    body.append(intro, meta);

    const heading = element("div", "card-heading");
    const headingCopy = element("div");
    headingCopy.append(element("p", "eyebrow", "CURRENT GAME"), element("h2", "", room.gameTitle));
    heading.append(headingCopy, element("span", "live-badge is-live", room.started ? "PLAYING" : "LOBBY"));
    const description = element("p", "", `Room ${room.code} · ${room.playerCount} player${room.playerCount === 1 ? "" : "s"} · ${roomDuration(room)}`);
    const action = element("a", "primary-action", "Open current game");
    action.href = gamePath(room);
    gamesCurrent.append(heading, description, action);
  }

  let roomClosureBusy = false;
  let roomListFresh = false;
  let ticTacToeListFresh = false;
  const controlRooms=()=>[...state.rooms,...(state.account?.role==="owner"?state.ticTacToeRooms:[])];
  const roomFresh=room=>room.game==="tic-tac-toe"?ticTacToeListFresh:roomListFresh;
  async function refreshTicTacToeRooms(){
    ticTacToeListFresh=false;
    if(state.account?.role!=="owner"){state.ticTacToeRooms=[];return;}
    try{
      const result=await api("/admin/rooms/tic-tac-toe");
      if(!result?.ok||!Array.isArray(result.rooms))throw Error("Room list unavailable.");
      state.ticTacToeRooms=result.rooms.filter(r=>r.game==="tic-tac-toe"&&/^[A-F0-9]{12}$/.test(r.code)&&Number.isSafeInteger(r.createdAt)&&r.createdAt>0).map(r=>({game:r.game,gameTitle:"Tic-Tac-Toe",code:r.code,createdAt:r.createdAt,startedAt:r.startedAt,started:r.startedAt!==null,matchMode:"casual",playerCount:2,maximumPlayers:2,spectatorCount:0,humanPlayers:[]}));
      ticTacToeListFresh=true;
    }catch{/* Keep last known rows visible, but disable destructive actions. */}
  }
  const individuallyClosable = new Set(["spar", "ludo", "connect-four", "poker", "blackjack", "whot", "ayo", "hidden-dictator", "word-board", "cheat", "dominoes", "word-game", "password", "anagrams-race", "mega-board", "tic-tac-toe"]);
  async function closeIndividualRoom(room) {
    if (state.account?.role !== "owner" || roomClosureBusy || !roomFresh(room) || !individuallyClosable.has(room.game) || room.matchMode === "ranked") return;
    if (!window.confirm(`Close ${room.gameTitle} room ${room.code}? This ends only this table, not the server. No winner or Ranked result will be awarded.`)) return;
    roomClosureBusy = true;
    const feedback = $("roomClosureFeedback");
    feedback.textContent = `Closing room ${room.code}…`;
    renderRooms();
    try {
      const response = await fetch("/admin/rooms/close-one", {
        method: "POST", credentials: "include", cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ game: room.game, code: room.code, createdAt: room.createdAt, confirmation: "CLOSE GAME ROOM" }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok || result.closed !== 1 || result.game !== room.game || result.code !== room.code || result.createdAt !== room.createdAt)
        throw Error(result.reason || "Room closure was not confirmed.");
      feedback.textContent = `Room ${room.code} closed.`;
    } catch (error) {
      feedback.textContent = error instanceof Error ? error.message : "Room closure was not confirmed.";
    } finally {
      roomListFresh = false;ticTacToeListFresh=false;
      try { await refreshCore(); } finally { roomClosureBusy = false; renderRooms(); }
    }
  }

  async function closeAllGameRooms() {
    if (state.account?.role !== "owner" || roomClosureBusy) return;
    const feedback = $("roomClosureFeedback");
    roomClosureBusy = true;
    renderRooms();
    try {
      const summary = await api("/admin/rooms/bulk-status");
      if (!summary?.ok || !Number.isSafeInteger(summary.count) || !Number.isSafeInteger(summary.protected) || typeof summary.snapshotId !== "string")
        throw Error("Unable to verify the room count.");
      if (summary.protected > 0) throw Error("Ranked, Daily Puzzle or tournament rooms are protected. No rooms were closed.");
      if (summary.count === 0) { feedback.textContent = "No unfinished game rooms to close."; return; }
      if (!window.confirm(`Close all ${summary.count} unfinished game rooms, including disconnected recovery rooms? This cancels play, not the HGR server. Ranked and unsettled tournaments are protected.`)) return;
      feedback.textContent = "Closing game rooms…";
      const response = await fetch("/admin/rooms/close-all-control", {
        method: "POST", credentials: "include", cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ expectedRooms: summary.count, expectedSnapshotId: summary.snapshotId, confirmation: "CLOSE ALL GAME ROOMS" }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok || result.closed !== summary.count)
        throw Error(result.reason || "Bulk room closure was not confirmed.");
      feedback.textContent = `${result.closed} unfinished game room(s) closed. HGR remains online.`;
    } catch (error) {
      feedback.textContent = error instanceof Error ? error.message : "Room closure was not confirmed.";
    } finally {
      roomListFresh = false;ticTacToeListFresh=false;
      try { await refreshCore(); } finally { roomClosureBusy = false; renderRooms(); }
    }
  }

  function renderRooms() {
    const bulk = $("closeAllGameRooms");
    if (bulk) {
      bulk.hidden = state.account?.role !== "owner";
      bulk.disabled = roomClosureBusy;
    }
    const overview = $("overviewLiveGames");
    const grid = $("liveRoomGrid");
    clear(overview);
    clear(grid);

    const listedRooms=controlRooms();
    if (!listedRooms.length) {
      overview.appendChild(element("div", "empty-state", "No live rooms right now."));
      grid.appendChild(element("div", "empty-state", "No live rooms right now."));
      return;
    }

    listedRooms.slice(0, 5).forEach((room) => {
      const row = element("div", "compact-game");
      const copy = element("div");
      copy.append(element("strong", "", room.gameTitle), element("small", "", `Room ${room.code} · ${room.playerCount} players · ${room.spectatorCount || 0} watching`));
      row.append(copy, element("b", "", room.started ? "LIVE" : "LOBBY"));
      overview.appendChild(row);
    });

    listedRooms.forEach((room) => {
      const card = element("article", "room-card");
      const header = element("header");
      const title = element("div");
      title.append(element("h3", "", room.gameTitle), element("p", "", `Room ${room.code} · ${room.game==="tic-tac-toe"?"Couch Co-op · Preview":room.matchMode || "casual"}`));
      header.append(title, element("span", "room-state", room.started ? "LIVE" : "LOBBY"));
      const players = element("div", "room-players");
      (room.humanPlayers || []).slice(0, 8).forEach((name) => players.appendChild(element("span", "", name)));
      if (room.aiCount) players.appendChild(element("span", "", `${room.aiCount} AI`));
      const footer = element("div", "room-footer");
      footer.append(element("span", "", `${room.playerCount}/${room.maximumPlayers} seats · ${room.spectatorCount || 0} spectators`), element("span", "", roomDuration(room)));
      card.append(header, players, footer);
      if (state.account?.role === "owner" && individuallyClosable.has(room.game) && room.matchMode !== "ranked") {
        const close = element("button", "secondary-action", "Close room");
        close.type = "button";
        close.disabled = roomClosureBusy || !roomFresh(room);
        close.setAttribute("aria-label", `Close ${room.gameTitle} room ${room.code}`);
        close.addEventListener("click", () => void closeIndividualRoom(room));
        card.appendChild(close);
      }
      grid.appendChild(card);
    });
  }

  function renderPlayers() {
    const grid = $("playerGrid");
    clear(grid);
    const accounts = state.snapshot?.accounts || [];
    const online = new Set(state.snapshot?.onlineAccountIds || []);
    if (!accounts.length) {
      grid.appendChild(element("div", "empty-state", "No account data available."));
      return;
    }
    accounts
      .slice()
      .sort((a, b) => Number(online.has(b.id)) - Number(online.has(a.id)) || a.displayName.localeCompare(b.displayName))
      .forEach((player) => {
        const card = element("article", "player-card");
        const avatar = element("span", "player-avatar");
        renderAvatar(avatar, player);
        const copy = element("div");
        copy.append(element("strong", "", player.displayName), element("small", "", `@${player.username} · ${player.role}`));
        card.append(avatar, copy);
        if (online.has(player.id)) card.appendChild(element("span", "online-dot"));
        grid.appendChild(card);
      });
  }

  function renderPersonalStats() {
    const container = $("personalStats");
    const recent = $("recentResults");
    clear(container);
    clear(recent);
    const stats = state.stats;
    if (!stats) {
      container.appendChild(element("div", "empty-state", "Personal game statistics are unavailable."));
      recent.appendChild(element("div", "empty-state", "No recent results loaded."));
      return;
    }
    const grid = element("div", "personal-stat-grid");
    [
      ["Played", stats.played ?? 0],
      ["Won", stats.wins ?? 0],
      ["Win rate", `${Math.round(Number(stats.winRate) || 0)}%`],
    ].forEach(([label, value]) => {
      const card = element("article");
      card.append(element("small", "", label), element("strong", "", String(value)));
      grid.appendChild(card);
    });
    container.appendChild(grid);

    const rows = Array.isArray(stats.recent) ? stats.recent.slice(0, 12) : [];
    if (!rows.length) {
      recent.appendChild(element("div", "empty-state", "No recent verified games yet."));
      return;
    }
    rows.forEach((item) => {
      const row = element("div", "recent-result");
      const copy = element("div");
      copy.append(element("strong", "", item.gameTitle || item.game || "HGR game"), element("small", "", `${formatWhen(item.at)} · Room ${item.roomCode || "—"}`));
      const result = element("b", item.won ? "is-win" : "", item.result || (item.won ? "Win" : "Played"));
      row.append(copy, result);
      recent.appendChild(row);
    });
  }

  async function exportFeedback() {
    const button = $("exportFeedback");
    const status = $("feedbackExportStatus");
    if (!button || !status || button.disabled || !["owner", "admin"].includes(state.account?.role)) return;
    button.disabled = true;
    status.textContent = "Reading live feedback…";
    try {
      const result = await api("/admin/feedback/export");
      if (result?.schemaVersion !== 1 || !Array.isArray(result.entries) || result.count !== result.entries.length) {
        throw new Error("Feedback export was not confirmed by the server.");
      }
      const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "hgr-feedback-" + new Date().toISOString().slice(0, 10) + ".json";
      document.body.appendChild(link);
      try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
      status.textContent = `Requested ${result.count} report${result.count === 1 ? "" : "s"} (${result.pendingCount} pending).`;
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Unable to export feedback.";
    } finally {
      button.disabled = false;
    }
  }

  // Never retain owner counts in the dashboard snapshot, storage or a
  // background tab. Ignore late responses after navigation or session loss.
  let signInRequest = 0;
  function clearSignInReview() {
    signInRequest++;
    const button = $("viewSignIns");
    if (!button) return;
    clear($("signInCounts"));
    $("signInCounts").hidden = true;
    $("signInStatus").textContent = "";
    button.setAttribute("aria-expanded", "false");
    button.textContent = "View counts";
    button.disabled = false;
  }

  function syncSignInReview() {
    const panel = $("signInReview");
    if (!panel) return;
    panel.hidden = state.currentSection !== "audit" || state.account?.role !== "owner"
      || state.canReviewSignIns !== true || document.hidden;
    if (panel.hidden) clearSignInReview();
  }

  async function toggleSignInReview() {
    syncSignInReview();
    const button = $("viewSignIns");
    const list = $("signInCounts");
    const status = $("signInStatus");
    if ($("signInReview").hidden || button.disabled) return;
    if (!list.hidden) return clearSignInReview();
    const request = ++signInRequest;
    button.disabled = true;
    status.textContent = "Checking sign-ins…";
    try {
      const { signInAudit } = await api("/admin/snapshot?view=sign-in-audit");
      if (request !== signInRequest) return;
      const rows = [
        ["unknown", "Unknown account"], ["invalid", "Invalid details"],
        ["suspended", "Suspended account"], ["limited", "Rate limited"],
        ["ownerViews", "Owner views"], ["deniedViews", "Denied views"],
      ].map(([key, label]) => {
        const { count, lastMinute } = signInAudit.counts[key];
        if (!Number.isSafeInteger(count) || count < 0 ||
          (count && !Number.isSafeInteger(lastMinute))) throw new Error();
        const row = element("li");
        row.append(element("strong", "", label + " · " + count));
        if (count) row.append(element("span", "", "Latest " + formatWhen(lastMinute)));
        return row;
      });
      if (!Number.isSafeInteger(signInAudit.asOf)) throw new Error();
      list.replaceChildren(...rows);
      list.hidden = false;
      button.setAttribute("aria-expanded", "true");
      button.textContent = "Hide counts";
      status.textContent = "As of " + formatWhen(signInAudit.asOf) + " in your local time. Views include this check.";
    } catch (error) {
      if (request !== signInRequest) return;
      if (error?.status === 401 || error?.status === 403) {
        state.canReviewSignIns = false;
        syncSignInReview();
      } else {
        status.textContent = "Sign-in counts are unavailable. Try again.";
      }
    } finally {
      if (request === signInRequest) button.disabled = false;
    }
  }

  function renderAudit() {
    const list = $("auditList");
    clear(list);
    const entries = state.snapshot?.audit || [];
    if (!entries.length) {
      list.appendChild(element("div", "empty-state", "No administrative audit entries loaded."));
      return;
    }
    entries.slice(0, 80).forEach((entry) => {
      const row = element("article", "audit-entry");
      row.appendChild(element("time", "", formatWhen(entry.at)));
      const copy = element("div");
      copy.append(element("strong", "", entry.action || "Administrative action"), element("small", "", entry.summary || "No summary."));
      row.appendChild(copy);
      list.appendChild(row);
    });
  }

  function updateMetrics() {
    const onlineCount = state.snapshot?.onlineAccountIds?.length ?? 0;
    const roomCount = controlRooms().length;
    const clients = Number(state.health?.connectedClients) || 0;
    const spectators = state.rooms.reduce((sum, room) => sum + (Number(room.spectatorCount) || 0), 0);
    const uptime = formatUptime(state.health?.uptimeSeconds);

    $("metricPlayers").textContent = String(onlineCount);
    $("metricRooms").textContent = String(roomCount);
    $("metricClients").textContent = String(clients);
    $("metricSpectators").textContent = String(spectators);
    $("metricUptime").textContent = uptime;
    $("perfClients").textContent = String(clients);
    $("perfPlayers").textContent = String(onlineCount);
    $("perfRooms").textContent = String(roomCount);
    $("perfUptime").textContent = uptime;
    $("serverVersion").textContent = `Version ${state.health?.version || "—"}`;
    $("serverBadge").textContent = state.health?.status === "online" ? "Online" : "Checking";

    const sample = { clients, players: onlineCount, rooms: roomCount };
    const last = state.samples[state.samples.length - 1];
    if (!last || last.clients !== sample.clients || last.players !== sample.players || last.rooms !== sample.rooms || Date.now() - last.at > 1800) {
      state.samples.push({ ...sample, at: Date.now() });
      if (state.samples.length > 31) state.samples.shift();
    }
    drawCharts();
  }

  function svgNode(name, attrs = {}) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", name);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value)));
    return node;
  }

  function renderChart(svg, width, height) {
    if (!svg) return;
    clear(svg);
    const pad = 16;
    for (let index = 0; index <= 4; index += 1) {
      const y = pad + ((height - pad * 2) / 4) * index;
      svg.appendChild(svgNode("line", { x1: pad, y1: y, x2: width - pad, y2: y, class: "chart-grid" }));
    }
    const samples = state.samples;
    if (!samples.length) {
      const waiting = svgNode("text", { x: width / 2, y: height / 2, class: "chart-sampling-hint", "text-anchor": "middle" });
      waiting.textContent = "Awaiting first live sample";
      svg.appendChild(waiting);
      return;
    }
    const maximum = Math.max(4, ...samples.flatMap((sample) => [sample.clients, sample.players, sample.rooms]));
    const point = (value, index) => {
      const x = samples.length === 1 ? width / 2 : pad + ((width - pad * 2) * index) / (samples.length - 1);
      const y = height - pad - ((height - pad * 2) * Number(value || 0)) / maximum;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    };
    [
      ["clients", "chart-line-a"],
      ["players", "chart-line-b"],
      ["rooms", "chart-line-c"],
    ].forEach(([key, className]) => {
      const points = samples.map((sample, index) => point(sample[key], index)).join(" ");
      if (samples.length > 1) svg.appendChild(svgNode("polyline", { points, class: className }));
      // A single sample has no line segment and was previously invisible.
      // Keep every current measure visible as a point while history accumulates.
      const last = samples[samples.length - 1];
      const [x, y] = point(last[key], samples.length - 1).split(",");
      svg.appendChild(svgNode("circle", {
        cx: x, cy: y, r: samples.length === 1 ? 5 : 3.5,
        class: `chart-point ${className}`,
      }));
    });
    if (samples.length === 1) {
      const hint = svgNode("text", { x: width / 2, y: pad + 16, class: "chart-sampling-hint", "text-anchor": "middle" });
      hint.textContent = "Collecting activity history";
      svg.appendChild(hint);
    }
  }

  function drawCharts() {
    renderChart($("activityChart"), 720, 220);
    renderChart($("performanceChart"), 960, 280);
  }

  function renderAll() {
    renderIdentity();
    renderNowPlaying();
    renderRooms();
    renderPlayers();
    renderPersonalStats();
    renderAudit();
    updateMetrics();
  }

  async function refreshCore() {
    const [snapshotResult, roomsResult, statsResult, healthResult] = await Promise.allSettled([
      api("/admin/snapshot"),
      api("/accounts/live-games"),
      api("/accounts/me/stats"),
      api("/health"),
    ]);
    if (snapshotResult.status === "fulfilled") state.snapshot = snapshotResult.value;
    state.canReviewSignIns = snapshotResult.status === "fulfilled" && snapshotResult.value?.canReviewSignIns === true;
    syncSignInReview();
    roomListFresh = roomsResult.status === "fulfilled";
    if (roomListFresh) state.rooms = roomsResult.value.rooms || [];
    if (statsResult.status === "fulfilled") state.stats = statsResult.value.stats || null;
    if (healthResult.status === "fulfilled") state.health = healthResult.value;
    $("cloudState").classList.toggle("is-live", healthResult.status === "fulfilled");
    $("cloudState").querySelector("b").textContent = healthResult.status === "fulfilled" ? "HGR Cloud connected" : "HGR Cloud unavailable";
    $("cloudDetail").textContent = healthResult.status === "fulfilled" ? "Authenticated admin session" : "Unable to reach server";
    $("cloudBadge").textContent = healthResult.status === "fulfilled" ? "Online" : "Offline";
    await refreshTicTacToeRooms();
    renderAll();
  }

  async function refreshHealthOnly() {
    try {
      state.health = await api("/health");
      const roomsResult = await api("/accounts/live-games");
      state.rooms = roomsResult.rooms || [];
      roomListFresh = true;
      await refreshTicTacToeRooms();
      updateMetrics();
      renderNowPlaying();
      renderRooms();
      $("cloudState").classList.add("is-live");
      $("cloudState").querySelector("b").textContent = "HGR Cloud connected";
    } catch {
      roomListFresh = false;ticTacToeListFresh=false;
      renderRooms();
      $("cloudState").classList.remove("is-live");
      $("cloudState").querySelector("b").textContent = "HGR Cloud unavailable";
    }
  }

  function normaliseOperation(value) {
    if (!value || typeof value !== "object") return null;
    const progress = Math.max(0, Math.min(100, Number(value.progress) || 0));
    const stateValue = ["running", "succeeded", "failed", "rejected"].includes(value.state) ? value.state : "running";
    return {
      id: String(value.id || "operation"),
      action: ["update", "start", "restart", "close"].includes(value.action) ? value.action : "unknown",
      title: String(value.title || (value.action === "update" ? "Updating HGR" : "HGR operation")),
      phase: String(value.phase || "Working…"),
      reason: String(value.reason || "").trim(),
      progress,
      state: stateValue,
      startedAt: value.startedAt || null,
      updatedAt: value.updatedAt || null,
      taskTiming: value.action === "update" && value.taskTiming?.basis === "historical" ? value.taskTiming : null,
      taskTelemetry: value.action==="update" && value.taskTelemetry?.schema===1 && Array.isArray(value.taskTelemetry.tasks) && value.taskTelemetry.tasks.length===11 ? value.taskTelemetry : null,
    };
  }

  function operationDismissalKey() {
    // UI dismissal is scoped to the signed-in administrator. It never affects
    // the durable Control audit log or the owner's server-side operation state.
    return OPERATION_DISMISSED_KEY_PREFIX + String(state.account?.id || "unauthenticated");
  }

  function dismissedOperationIds() {
    try {
      const stored = JSON.parse(localStorage.getItem(operationDismissalKey()) || "[]");
      return Array.isArray(stored)
        ? stored.filter((id) => typeof id === "string" && id.length < 160).slice(-80)
        : [];
    } catch { return []; }
  }

  function acknowledgeOperation(operation) {
    if (!operation || operation.state === "running" || !state.account) return;
    const key = operation.id + ":" + operation.state;
    const ids = dismissedOperationIds().filter((id) => id !== key);
    ids.push(key);
    try { localStorage.setItem(operationDismissalKey(), JSON.stringify(ids.slice(-80))); }
    catch { /* Private browsing may disable storage; session still dismisses. */ }
  }

  function operationIsOldOrDismissed(operation) {
    if (!operation || !state.account) return false;
    if (operation.state === "running") {
      observedRunningOperationIds.add(operation.id);
      return false;
    }
    if (dismissedOperationIds().includes(operation.id + ":" + operation.state)) return true;
    // The relay can replay a *recently* completed operation after navigation.
    // A completion without an observed running state must have STARTED in this
    // Control document, not merely finished within a grace period before load.
    // Historical/replayed completions remain available in the audit, not a toast.
    if (!observedRunningOperationIds.has(operation.id)) {
      const startedAt = Date.parse(String(operation.startedAt || ""));
      if (!Number.isFinite(startedAt) || startedAt < CONTROL_SESSION_OPENED_AT) return true;
    }
    return false;
  }

  function operationToastIsMobile() {
    return window.matchMedia("(max-width: 720px)").matches;
  }

  function setOperationToastCorner(value, persist = true) {
    const toast = $("operationToast");
    if (!toast) return;
    const corner = OPERATION_TOAST_CORNERS.has(value) ? value : "bottom-right";
    toast.dataset.corner = corner;
    for (const property of ["left", "right", "top", "bottom", "transform"]) toast.style.removeProperty(property);
    if (persist) {
      try { localStorage.setItem(OPERATION_TOAST_CORNER_KEY, corner); } catch { /* Storage is optional. */ }
    }
  }

  function syncOperationToastHost() {
    const toast = $("operationToast");
    const operations = document.querySelector('.control-section[data-panel="operations"]');
    if (!toast || !operations) return;
    const inline = operationToastIsMobile() && !toast.hidden && !toast.classList.contains("is-minimized");
    toast.classList.toggle("is-inline", inline);
    if (inline) {
      // Keep expanded mobile receipts below the tab panels, never inside a hidden panel.
      const anchor = operations.querySelector(".development-jump");
      if (anchor && toast.nextElementSibling !== anchor) anchor.before(toast);
      if (state.currentSection !== "operations") setSection("operations");
    } else if (toast.parentElement !== document.body) {
      document.body.insertBefore(toast, document.querySelector(".control-mobile-nav"));
    }
  }

  function setOperationToastMinimized(value, persist = true) {
    const toast = $("operationToast");
    if (!toast) return;
    const minimized = Boolean(value);
    toast.classList.toggle("is-minimized", minimized);
    const minimize = $("operationToastMinimize");
    if (minimize) minimize.hidden = minimized;
    if (!minimized) {
      for (const property of ["left", "right", "top", "bottom", "transform"]) toast.style.removeProperty(property);
    }
    if (persist) {
      try { localStorage.setItem(OPERATION_TOAST_MINIMIZED_KEY, minimized ? "1" : "0"); } catch { /* Storage is optional. */ }
    }
    syncOperationToastHost();
  }

  function restoreOperationToastLayout() {
    let minimized = false;
    let corner = "bottom-right";
    try {
      minimized = localStorage.getItem(OPERATION_TOAST_MINIMIZED_KEY) === "1";
      const savedCorner = localStorage.getItem(OPERATION_TOAST_CORNER_KEY);
      if (savedCorner && OPERATION_TOAST_CORNERS.has(savedCorner)) corner = savedCorner;
    } catch { /* Storage is optional. */ }
    setOperationToastCorner(corner, false);
    setOperationToastMinimized(minimized, false);
  }

  function bindOperationToastDrag() {
    const toast = $("operationToast");
    const summary = $("operationToastToggle");
    if (!toast || !summary) return;
    let drag = null;

    summary.addEventListener("pointerdown", (event) => {
      if (!toast.classList.contains("is-minimized")) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      const rect = toast.getBoundingClientRect();
      drag = {
        pointerId: event.pointerId,
        offsetX: event.clientX - rect.left,
        offsetY: event.clientY - rect.top,
        startX: event.clientX,
        startY: event.clientY,
        moved: false,
      };
      summary.setPointerCapture?.(event.pointerId);
    });

    summary.addEventListener("pointermove", (event) => {
      if (!drag || drag.pointerId !== event.pointerId) return;
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 6) drag.moved = true;
      if (!drag.moved) return;
      const rect = toast.getBoundingClientRect();
      const left = Math.max(8, Math.min(window.innerWidth - rect.width - 8, event.clientX - drag.offsetX));
      const bottomInset = operationToastIsMobile() ? 92 : 8;
      const top = Math.max(8, Math.min(window.innerHeight - rect.height - bottomInset, event.clientY - drag.offsetY));
      toast.style.left = `${left}px`;
      toast.style.top = `${top}px`;
      toast.style.right = "auto";
      toast.style.bottom = "auto";
      toast.style.transform = "none";
    });

    const finishDrag = (event) => {
      if (!drag || drag.pointerId !== event.pointerId) return;
      const moved = drag.moved;
      drag = null;
      summary.releasePointerCapture?.(event.pointerId);
      if (!moved) return;
      operationToastClickSuppressedUntil = Date.now() + 350;
      const rect = toast.getBoundingClientRect();
      const vertical = rect.top + rect.height / 2 < window.innerHeight / 2 ? "top" : "bottom";
      const horizontal = rect.left + rect.width / 2 < window.innerWidth / 2 ? "left" : "right";
      setOperationToastCorner(`${vertical}-${horizontal}`);
    };
    summary.addEventListener("pointerup", finishDrag);
    summary.addEventListener("pointercancel", finishDrag);
  }

  function renderTaskEvidence(operation) {
    const details=$("operationTaskEvidence");
    if(!details)return;
    const snapshot=operation?.taskTelemetry;
    details.hidden=!snapshot;
    if(!snapshot){details.textContent="";return;}
    details.textContent="";
    const passed=snapshot.tasks.filter(t=>t.state==="passed").length;
    const skipped=snapshot.tasks.filter(t=>t.state==="skipped").length;
    const head=element("strong","",passed+" passed · "+skipped+" skipped · 11 tasks");
    details.append(head);
    const elapsed=element("small","","");
    elapsed.id="operationTaskElapsed";
    details.append(elapsed);
    const estimate=element("small","");
    estimate.id="operationTaskEstimate";
    details.append(estimate);
    const list=element("ol","operation-task-list");
    for(const task of snapshot.tasks){
      const item=element("li","operation-task-row");
      item.dataset.taskState=task.state;
      const duration=Date.parse(task.finishedAt)-Date.parse(task.startedAt);
      const measured=Number.isFinite(duration)&&duration>=0 ? " · "+formatTaskDuration(duration) : "";
      item.append(element("span","",task.label),element("b","",task.state[0].toUpperCase()+task.state.slice(1)+measured));
      list.append(item);
    }
    details.append(list);
    refreshTaskElapsed();
  }
  function formatTaskDuration(ms) {
    if (ms < 1000) return "<1s";
    const seconds = Math.floor(ms / 1000);
    return seconds < 60 ? seconds + "s" : Math.floor(seconds / 60) + "m " + seconds % 60 + "s";
  }
  function refreshTaskElapsed(){
    const node=$("operationTaskElapsed"), operation=state.activeOperation;
    if(!node||!operation?.taskTelemetry)return;
    const start=Date.parse(operation.startedAt),end=operation.state==="running"?Date.now():Date.parse(operation.updatedAt);
    const seconds=Math.max(0,Math.floor((end-start)/1000));
    const elapsed=Number.isFinite(seconds)?Math.floor(seconds/60)+"m "+seconds%60+"s":"Unavailable";
    const last=Date.parse(operation.taskTelemetry.observedAt);
    const age=Number.isFinite(last)?Math.max(0,Math.floor((Date.now()-last)/1000)):null;
    const running=operation.state==="running";
    node.textContent="Elapsed: "+elapsed+(running&&age!==null?" · Last task checkpoint "+age+"s ago":"");
    const estimate=$("operationTaskEstimate");
    if(!estimate)return;
    const remaining=operation.taskTiming?.remainingMs;
    const basis=operation.taskTiming ? "Progress weighted by past durations" : "Progress by task count";
    const timing=age===null||age>=30 ? "Waiting for the next checkpoint"
      : Number.isFinite(remaining)&&remaining>0 ? "Estimated remaining at checkpoint: "+formatTaskDuration(remaining)
      : "Time estimate unavailable";
    estimate.textContent=running ? basis+" · "+timing : basis;
    const active=$("operationTaskEvidence").querySelector('[data-task-state="running"] b');
    const task=operation.taskTelemetry.tasks.find(t=>t.state==="running");
    if(active&&task){
      const duration=Date.now()-Date.parse(task.startedAt);
      active.textContent=!running ? "Unconfirmed" : Number.isFinite(duration)&&duration>=0 ? "Running · "+formatTaskDuration(duration) : "Running";
    }
  }

  function setOperation(value) {
    const operation = normaliseOperation(value);
    if (operationIsOldOrDismissed(operation)) return;
    const previous = state.activeOperation;
    if(previous?.id===operation?.id&&previous?.taskTelemetry&&operation?.state==="running"&&(!operation.taskTelemetry||operation.taskTelemetry.sequence<previous.taskTelemetry.sequence))return;
    state.activeOperation = operation;
    renderTaskEvidence(operation);
    if (!operation) {
      $("operationToast").hidden = true;
      syncOperationToastHost();
      return;
    }
    $("operationToast").hidden = false;
    $("operationToast").dataset.state = operation.state;
    $("operationToast").dataset.action = operation.action;
    const lifecycleLabel = operation.action === "start" ? "Open HGR window"
      : operation.action === "restart" ? "Restart HGR window"
        : operation.action === "close" ? "Close HGR window" : operation.action === "update" ? "Update HGR" : "Control action";
    // A failed historic operation is not the live site's release status:
    // someone may have independently deployed a newer verified version.
    $("operationTitle").textContent = operation.state === "succeeded" ? `${lifecycleLabel} complete`
      : operation.state === "failed" && operation.action === "update" ? "Last update attempt failed"
      : operation.state === "failed" ? `${lifecycleLabel} failed`
      : operation.state === "rejected" ? `${lifecycleLabel} not started` : operation.title;
    const terminalReason = operation.state === "failed" || operation.state === "rejected" ? operation.reason : "";
    // The header must stay short: the full rejection/failure reason belongs
    // inside the user-expanded diagnostics, not across the mobile controls.
    $("operationPhase").textContent = operation.state === "rejected"
      ? "Not started · tap for reason"
      : operation.state === "failed" ? "Stopped · tap for details" : operation.phase;
    const displayedProgress = operation.state === "rejected" ? 0 : operation.progress;
    const isUpdate = operation.action === "update";
    const percentLabel = $("operationPercent");
    const progressTrack = $("operationProgressBar")?.parentElement;
    percentLabel.hidden = !isUpdate;
    if (progressTrack) progressTrack.hidden = !isUpdate;
    percentLabel.textContent = !isUpdate || operation.state === "rejected" ? "—" : `${Math.round(displayedProgress)}%`;
    $("operationProgressBar").style.width = isUpdate ? `${displayedProgress}%` : "0%";
    if (progressTrack) {
      progressTrack.setAttribute("aria-hidden", String(!isUpdate));
      if (isUpdate) progressTrack.setAttribute("aria-valuenow", String(Math.round(displayedProgress)));
    }
    $("operationToastToggle").title = terminalReason || operation.phase;
    $("operationDetailAction").textContent = operation.title;
    $("operationStarted").textContent = operation.startedAt ? formatWhen(operation.startedAt) : "Unavailable";
    $("operationUpdated").textContent = operation.updatedAt ? `Last update: ${formatWhen(operation.updatedAt)}` : "Awaiting progress timestamp";
    $("operationUpdated").dateTime = operation.updatedAt || "";
    $("operationState").textContent = operation.state[0].toUpperCase() + operation.state.slice(1);
    $("operationDismiss").hidden = operation.state === "running";
    const newTerminal = operationToastIsMobile()
      && operation.state !== "running"
      && (!previous || previous.id !== operation.id || previous.state !== operation.state);
    if (newTerminal || (operationToastIsMobile() && (!previous || previous.id !== operation.id))) {
      // Terminal results and fresh mobile updates start as a compact chip.
      // Never re-expand a persistent, failed status across the action tiles.
      const details = $("operationDetails");
      details.hidden = true;
      $("operationToastToggle").setAttribute("aria-expanded", "false");
      setOperationToastMinimized(true, false);
    } else {
      syncOperationToastHost();
    }
  }

  function bindOperationChannels() {
    window.addEventListener("hgr-control-operation", (event) => setOperation(event.detail));
    try {
      const channel = new BroadcastChannel("hgr-control-operations");
      channel.addEventListener("message", (event) => setOperation(event.data));
    } catch { /* BroadcastChannel is optional. */ }

    const connectOperationStream = () => {
      if (typeof window.io !== "function") return;
      try {
        const socket = window.io({ withCredentials: true, auth: { hgrControl: true } });
        socket.on("control:operation", setOperation);
      } catch { /* Optional realtime relay; Control remains usable. */ }
    };
    if (document.readyState === "complete") connectOperationStream();
    else window.addEventListener("load", connectOperationStream, { once: true });
  }

  async function refreshPublicAccess() {
    if (state.account?.role !== "owner" || publicAccessBusy) return;
    const card = $("publicAccessCard");
    if (!card) return;
    card.hidden = false;
    try {
      const result = await api("/admin/public-access");
      publicAccessState = result.state;
      const closed = publicAccessState?.closed === true;
      const knownRoomCount = Number.isInteger(result.activeRooms) && result.activeRooms >= 0;
      const active = knownRoomCount ? result.activeRooms : null;
      const window = publicAccessState?.scheduledWindow || null;
      const pending = window && ["scheduled", "waiting-for-rooms"].includes(window.status);
      const activeWindow = window && window.status === "active";
      const deadline = closed && Number.isSafeInteger(publicAccessState?.reopenAt)
        ? publicAccessState.reopenAt : null;
      $("publicAccessStatus").textContent = closed
        ? "Public Game Room is closed for visitors. Control remains accessible."
        : "Public Game Room is open.";
      $("publicAccessDeadline").hidden = !deadline;
      $("publicAccessDeadline").textContent = deadline
        ? "Reopens at: " + (activeWindow
          ? formatMaintenanceZone(deadline, window.endTimeZone)
          : formatUkMaintenanceDeadline(deadline))
        : "";
      const detail = window
        ? "Start: " + formatMaintenanceZone(window.startAt, window.startTimeZone)
          + " · End: " + formatMaintenanceZone(window.endAt, window.endTimeZone)
        : "";
      const statusLabels = {
        scheduled: "Scheduled for the selected start time.",
        "waiting-for-rooms": knownRoomCount && active > 0
          ? "Scheduled start has passed. " + active + " live room(s) are preventing closure. Existing games are protected; the end time will not be extended."
          : knownRoomCount
            ? "Scheduled start has passed with zero live rooms reported, but closure has not activated. Oracle is retrying; inspect scheduler diagnostics."
            : "Scheduled start has passed, but live-room occupancy could not be confirmed. Closure is deferred safely; the end time will not be extended.",
        active: "Maintenance currently active; scheduled reopening is fixed.",
        completed: "Last maintenance window completed.",
        missed: "The scheduled window elapsed without activation. It will not close late; review the room count, saved window and Oracle scheduler health.",
      };
      const scheduler = result.scheduler;
      const warning = scheduler && !scheduler.ready
        ? " Warning: Oracle maintenance scheduler has not started."
        : scheduler?.error ? " Scheduler warning: " + scheduler.error : "";
      $("publicAccessScheduleStatus").textContent = (window
        ? (statusLabels[window.status] || "Schedule state unavailable.") + " " + detail
        : "No maintenance window scheduled.") + warning;
      $("publicAccessSchedule").disabled = closed || Boolean(pending) || Boolean(activeWindow);
      $("publicAccessCancelSchedule").hidden = !pending;
      $("publicAccessCancelSchedule").disabled = !pending;
      for (const id of ["publicAccessStart", "publicAccessEnd", "publicAccessStartZone", "publicAccessEndZone"]) {
        $(id).disabled = closed || Boolean(pending) || Boolean(activeWindow);
      }
      $("publicAccessRooms").textContent = knownRoomCount
        ? active + " live room" + (active === 1 ? "" : "s") + "."
        : "Live-room count unavailable. Closure remains blocked for safety.";
      if (document.activeElement !== $("publicAccessReason") && closed) {
        $("publicAccessReason").value = publicAccessState.reason || "";
      }
      const button = $("publicAccessToggle");
      button.textContent = closed ? "Reopen Public Game Room" : "Close Public Game Room";
      button.disabled = !closed && (!knownRoomCount || active > 0 || Boolean(pending));
      button.title = !closed && pending ? "Cancel the pending schedule before using immediate Close."
        : !closed && !knownRoomCount ? "Cannot confirm that all rooms are empty."
        : !closed && active > 0 ? "Close is blocked while live rooms are occupied." : "";
      button.dataset.state = closed ? "closed" : "open";
    } catch (error) {
      $("publicAccessStatus").textContent = error instanceof Error ? error.message : "Unable to read public access state.";
      $("publicAccessToggle").disabled = true;
    }
  }
  async function togglePublicAccess() {
    if (state.account?.role !== "owner" || publicAccessBusy || !publicAccessState) return;
    const closing = !publicAccessState.closed;
    const phrase = closing ? "CLOSE PUBLIC GAME ROOM" : "REOPEN PUBLIC GAME ROOM";
    // The text area above already captures the visitor-facing maintenance
    // reason. Do not ask for it again in a browser prompt, which previously
    // caused owners to type that reason instead of the hidden sentinel phrase.
    // The server still requires owner authentication, same-origin mutation and
    // the action-specific confirmation token sent below.
    if (!window.confirm(closing
      ? "Close the PUBLIC Game Room for maintenance? Visitors will see the reason from the text box, all new game connections will be refused, and HGR Control stays available. Closing is blocked while any room is active. This does NOT close the owner-PC window or run an Update."
      : "Reopen the PUBLIC Game Room to all visitors? This does NOT run Update or restart the owner-PC window.")) return;
    publicAccessBusy = true;
    let failureReason = "";
    let verifiedOutcome = "";
    $("publicAccessToggle").disabled = true;
    $("publicAccessStatus").textContent = closing ? "Applying public closure…" : "Reopening the Game Room…";
    try {
      const response = await fetch("/admin/public-access", {
        method: "POST", credentials: "include", cache: "no-store",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({
          state: closing ? "closed" : "open",
          confirmation: phrase,
          reason: $("publicAccessReason").value.trim(),
          reopenAt: null,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok) throw Error(result.reason || "Public access could not be changed.");
      if (result.state?.closed !== closing) {
        throw Error("Public access reply does not match the requested state. Refresh Control and check access.");
      }
      publicAccessState = result.state;
      // A successful POST alone is not evidence that the public website gate
      // really reached visitors. Probe an uncached, same-origin HTML route.
      const gateCheck = await fetch("/?hgr-public-access-check=" + Date.now(), {
        method: "GET", credentials: "include", cache: "no-store",
        headers: { "Accept": "text/html", "Cache-Control": "no-cache" },
      });
      if (closing ? gateCheck.status !== 503 : !gateCheck.ok) {
        throw Error(closing
          ? "Public closure was recorded, but the website did not return its maintenance page. Do not assume visitors are blocked; check the public server/proxy."
          : "Reopen was recorded, but the public website did not return a normal page. Check deployment and server status.");
      }
      verifiedOutcome = closing
        ? "Verified: public website is serving HTTP 503 maintenance. Owner Control stays available."
        : "Verified: public website has reopened.";
    } catch (error) {
      failureReason = error instanceof Error ? error.message : "The public access request failed.";
    } finally {
      publicAccessBusy = false;
      await refreshPublicAccess();
      // Do not erase the actionable 409 reason with the normal "site open"
      // status. The owner needs to know that a live match blocked closure.
      if (failureReason) $("publicAccessStatus").textContent = failureReason;
      else if (verifiedOutcome) $("publicAccessStatus").textContent = verifiedOutcome;
    }
  }

  async function schedulePublicAccessWindow() {
    if (state.account?.role !== "owner" || publicAccessBusy || !publicAccessState || publicAccessState.closed) return;
    const startLocal = $("publicAccessStart").value;
    const endLocal = $("publicAccessEnd").value;
    const startTimeZone = $("publicAccessStartZone").value.trim();
    const endTimeZone = $("publicAccessEndZone").value.trim();
    if (!startLocal || !endLocal || !startTimeZone || !endTimeZone) {
      $("publicAccessScheduleStatus").textContent = "Enter both dates, both local times and both time zones.";
      return;
    }
    if (publicAccessState.scheduledWindow &&
      ["scheduled", "waiting-for-rooms", "active"].includes(publicAccessState.scheduledWindow.status)) return;
    const summary = "Schedule a PUBLIC Game Room closure?\n\n"
      + "Start: " + startLocal + " (" + startTimeZone + ")\n"
      + "End: " + endLocal + " (" + endTimeZone + ")\n\n"
      + "Live rooms will not be interrupted. The closure never extends beyond the chosen end. Control remains accessible.";
    if (!window.confirm(summary)) return;
    publicAccessBusy = true;
    $("publicAccessSchedule").disabled = true;
    $("publicAccessScheduleStatus").textContent = "Saving the exact maintenance window…";
    let errorText = "";
    try {
      const response = await fetch("/admin/public-access/schedule", {
        method: "POST", credentials: "include", cache: "no-store",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({
          confirmation: "SCHEDULE PUBLIC MAINTENANCE",
          startLocal, startTimeZone, endLocal, endTimeZone,
          reason: $("publicAccessReason").value.trim(),
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok || !result.state?.scheduledWindow)
        throw Error(result.reason || "The schedule was not saved.");
      publicAccessState = result.state;
    } catch (error) {
      errorText = error instanceof Error ? error.message : "Could not save the schedule.";
    } finally {
      publicAccessBusy = false;
      await refreshPublicAccess();
      if (errorText) $("publicAccessScheduleStatus").textContent = errorText;
    }
  }

  async function cancelPublicAccessWindow() {
    if (state.account?.role !== "owner" || publicAccessBusy || !publicAccessState?.scheduledWindow) return;
    if (!window.confirm("Cancel the scheduled maintenance window? This will not close or reopen the Game Room.")) return;
    publicAccessBusy = true;
    $("publicAccessCancelSchedule").disabled = true;
    let errorText = "";
    try {
      const response = await fetch("/admin/public-access/schedule/cancel", {
        method: "POST", credentials: "include", cache: "no-store",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ confirmation: "CANCEL PUBLIC MAINTENANCE" }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok) throw Error(result.reason || "Cancellation failed.");
      publicAccessState = result.state;
    } catch (error) {
      errorText = error instanceof Error ? error.message : "Cancellation failed.";
    } finally {
      publicAccessBusy = false;
      await refreshPublicAccess();
      if (errorText) $("publicAccessScheduleStatus").textContent = errorText;
    }
  }

  // Operations have separate scopes. Maintenance is the mobile-first default;
  // switching tabs never triggers a command or changes existing server state.
  function setOperationCategory(category, focusTab = false) {
    const allowed = ["maintenance", "update", "laptop"];
    if (!allowed.includes(category)) return;
    queryAll("[data-operation-tab]").forEach((tab) => {
      const active = tab.dataset.operationTab === category;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      if (active && focusTab) tab.focus();
    });
    queryAll("[data-operation-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.operationPanel !== category;
    });
  }

  function bindUi() {
    setOperationCategory("maintenance");
    queryAll("[data-operation-tab]").forEach((tab) => {
      tab.addEventListener("click", () => setOperationCategory(tab.dataset.operationTab));
      tab.addEventListener("keydown", (event) => {
        if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
        const tabs = queryAll("[data-operation-tab]");
        const current = tabs.indexOf(tab);
        const target = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
          : (current + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
        event.preventDefault();
        setOperationCategory(tabs[target].dataset.operationTab, true);
      });
    });
    queryAll("[data-section]").forEach((button) => button.addEventListener("click", () => setSection(button.dataset.section)));
    const moreTrigger = $("controlMobileMoreButton");
    const morePanel = $("controlMobileMore");
    moreTrigger?.addEventListener("click", () => {
      if (!morePanel) return;
      if (!morePanel.hidden) { closeMobileMore(); return; }
      morePanel.hidden = false;
      moreTrigger.setAttribute("aria-expanded", "true");
      morePanel.querySelector("button[data-section]")?.focus();
    });
    $("controlMobileMoreClose")?.addEventListener("click", () => closeMobileMore(true));
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && closeMobileMore(true)) event.preventDefault();
    });
    document.addEventListener("pointerdown", (event) => {
      if (morePanel && !morePanel.hidden && !morePanel.contains(event.target) &&
          !moreTrigger?.contains(event.target)) closeMobileMore();
    });
    window.matchMedia("(min-width: 961px)").addEventListener("change", (event) => {
      if (event.matches) closeMobileMore();
    });
    $("publicAccessToggle")?.addEventListener("click", () => void togglePublicAccess());
    $("publicAccessSchedule")?.addEventListener("click", () => void schedulePublicAccessWindow());
    $("publicAccessCancelSchedule")?.addEventListener("click", () => void cancelPublicAccessWindow());
    queryAll("[data-jump]").forEach((button) => button.addEventListener("click", () => setSection(button.dataset.jump)));
    $("refreshLive")?.addEventListener("click", () => void refreshCore());
    $("closeAllGameRooms")?.addEventListener("click", () => void closeAllGameRooms());
    $("refreshAudit")?.addEventListener("click", () => void refreshCore());
    $("exportFeedback")?.addEventListener("click", () => void exportFeedback());
    $("viewSignIns")?.addEventListener("click", () => void toggleSignInReview());
    document.addEventListener("visibilitychange", syncSignInReview);
    window.addEventListener("pagehide", clearSignInReview);
    restoreOperationToastLayout();
    bindOperationToastDrag();
    $("operationToastToggle")?.addEventListener("click", () => {
      if (Date.now() < operationToastClickSuppressedUntil) return;
      const toast = $("operationToast");
      if (toast.classList.contains("is-minimized")) {
        if (operationToastIsMobile() && state.activeOperation) {
          setOperationCategory(state.activeOperation.action === "update" ? "update" : "laptop");
        }
        setOperationToastMinimized(false, false);
        const details = $("operationDetails");
        details.hidden = false;
        $("operationToastToggle").setAttribute("aria-expanded", "true");
        if (operationToastIsMobile()) toast.scrollIntoView({ block: "nearest" });
        return;
      }
      const details = $("operationDetails");
      details.hidden = !details.hidden;
      $("operationToastToggle").setAttribute("aria-expanded", String(!details.hidden));
    });
    $("operationToastMinimize")?.addEventListener("click", () => {
      const details = $("operationDetails");
      details.hidden = true;
      $("operationToastToggle").setAttribute("aria-expanded", "false");
      setOperationToastMinimized(true);
    });
    window.addEventListener("resize", restoreOperationToastLayout);
    $("operationDismiss")?.addEventListener("click", () => {
      if (state.activeOperation?.state !== "running") {
        acknowledgeOperation(state.activeOperation);
        setOperation(null);
      }
    });
  }

  async function initialise() {
    bindUi();
    showAccess("Checking administrative access…", "Control uses your normal Halieus account. Owner or administrator access is required.");
    try {
      const auth = await api("/auth/status");
      if (!auth?.authenticated || !auth.account) {
        showAccess("Sign in to use HGR Control", "Open Halieus Game Room and sign into an owner or administrator account first.");
        return;
      }
      if (auth.account.role !== "owner" && auth.account.role !== "admin") {
        showAccess("Administrator access required", "This Halieus account can play games, but it does not have permission to open HGR Control.");
        return;
      }
      state.account = auth.account;
      hideAccess();
      renderIdentity();
      window.dispatchEvent(new Event("hgr-control-authorized"));
      bindOperationChannels();
      if (auth.account.role === "owner") {
        $("publicAccessCard").hidden = false;
        void refreshPublicAccess();
        window.setInterval(() => void refreshPublicAccess(), 10000);
      }
      await refreshCore();
      window.setInterval(() => void refreshHealthOnly(), 2000);
      window.setInterval(refreshTaskElapsed,1000);
      window.setInterval(() => void refreshCore(), 10000);
    } catch (error) {
      showAccess("HGR Control is unavailable", error instanceof Error ? error.message : "Unable to verify your Halieus account.");
    }
  }

  void initialise();
})();
