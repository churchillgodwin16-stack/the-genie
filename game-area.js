/* CAM ERA Game Area — Chess: local, built-in AI, and room-based online play.
   The shared stage remains the display surface; the catalogue stays below it. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const workspace = $("createShareWorkspace");
  const gamesChoice = $("createShareGamesChoice");
  const mediaChoice = $("createShareMediaChoice");
  const library = $("createShareGameLibrary");
  const note = $("createShareGamesNote");
  const stage = $("createShareStage");
  const stageHost = $("createShareStageContent");
  const welcome = $("createShareStageWelcome");
  const footer = $("createShareStageFooter");
  if (!workspace || !gamesChoice || !library || !stageHost || !welcome) return;

  let savedStage = null;
  let activeGame = null;
  let activeMatchId = null;
  let joiningMatchId = null;
  let matchWaitTimer = null;
  let matchWaitRoomId = null;
  let matchWaitChecking = false;
  let spectatorNextMatchTimer = null;
  let setupRefreshFn = null;
  let setupPollTimer = null;
  let pendingSetupTimer = null;
  const glyphs = {
    wk:"♚", wq:"♛", wr:"♜", wb:"♝", wn:"♞", wp:"♟︎",
    bk:"♚", bq:"♛", br:"♜", bb:"♝", bn:"♞", bp:"♟︎"
  };

  function setGamesArea() {
    workspace.classList.add("has-selected-mode", "games-mode");
    workspace.classList.remove("join-all-categories");
    if (note) note.hidden = true;
    library.hidden = false;
    library.setAttribute("aria-hidden", "false");
    const genieComposer = $("messageForm");
    if (genieComposer) genieComposer.hidden = true;
    const cameraPanel = $("createShareCameraPanel");
    if (cameraPanel) cameraPanel.hidden = true;
    const cameraPreview = $("liveCameraPanel");
    if (cameraPreview) cameraPreview.hidden = true;
  }
  function setMediaArea() {
    workspace.classList.remove("games-mode", "chess-active", "join-all-categories");
    library.hidden = true;
    library.setAttribute("aria-hidden", "true");
    const genieComposer = $("messageForm");
    if (genieComposer) genieComposer.hidden = false;
  }
  gamesChoice.addEventListener("click", () => setTimeout(setGamesArea, 0));
  mediaChoice?.addEventListener("click", () => setTimeout(setMediaArea, 0));
  $("createShareMediaBack")?.addEventListener("click", () => setTimeout(setMediaArea, 0));
  $("createShareChoiceBack")?.addEventListener("click", setMediaArea);
  $("createShareGamesBack")?.addEventListener("click", () => { if (note) note.hidden = true; });

  function rememberStage() {
    if (savedStage) return;
    const fragment = document.createDocumentFragment();
    while (stageHost.firstChild) fragment.append(stageHost.firstChild);
    savedStage = {
      fragment,
      hostHidden: stageHost.hidden,
      welcomeHidden: welcome.hidden,
      footerHidden: footer?.hidden ?? true,
      footerTitle: footer?.querySelector("span")?.textContent || "",
      footerText: footer?.querySelector("small")?.textContent || ""
    };
  }
  function restoreStage() {
    window.CamEraChessActiveContext = null;
    window.CamEraSetGameChatRole?.(false);
    if (matchWaitTimer) clearInterval(matchWaitTimer);
    if (spectatorNextMatchTimer) clearInterval(spectatorNextMatchTimer);
    spectatorNextMatchTimer = null;
    if (setupPollTimer) clearInterval(setupPollTimer);
    if (pendingSetupTimer) clearInterval(pendingSetupTimer);
    pendingSetupTimer = null;
    setupPollTimer = null; setupRefreshFn = null;
    matchWaitTimer = null; matchWaitRoomId = null; matchWaitChecking = false; activeMatchId = null; joiningMatchId = null;
    workspace.classList.remove("chess-active");
    library.hidden = false;
    library.setAttribute("aria-hidden", "false");
    if (!savedStage) { activeGame = null; return; }
    stageHost.replaceChildren(savedStage.fragment);
    stageHost.hidden = savedStage.hostHidden;
    welcome.hidden = savedStage.welcomeHidden;
    if (footer) {
      footer.hidden = savedStage.footerHidden;
      const title = footer.querySelector("span"), detail = footer.querySelector("small");
      if (title) title.textContent = savedStage.footerTitle;
      if (detail) detail.textContent = savedStage.footerText;
    }
    savedStage = null;
    activeGame = null;
  }
  function showStage(node, label, detail) {
    rememberStage();
    library.hidden = true;
    library.setAttribute("aria-hidden", "true");
    workspace.classList.add("has-selected-mode", "games-mode", "chess-active");
    stageHost.replaceChildren(node);
    stageHost.hidden = false;
    welcome.hidden = true;
    if (footer) {
      footer.hidden = false;
      const title = footer.querySelector("span"), small = footer.querySelector("small");
      if (title) title.textContent = label;
      if (small) small.textContent = detail;
    }
  }
  function showLibraryMessage(message) {
    const existing = library.querySelector(".game-library-status");
    if (existing) existing.textContent = message;
  }

  let chessLaunchBusy = false;
  library.addEventListener("click", event => {
    const card = event.target.closest?.('[data-open-game="chess"]');
    if (!card) return;
    event.preventDefault();
    event.stopPropagation();
    openChessSetup();
  });

  async function openChessSetup() {
    if (chessLaunchBusy || activeGame === "chess") return;
    chessLaunchBusy = true;
    const card = library.querySelector('[data-open-game="chess"]');
    if (card) card.disabled = true;
    showLibraryMessage("Opening Chess…");
    try {
      setGamesArea();
      if (typeof window.Chess !== "function") throw new Error("Chess is still loading. Please try again.");
      if (!window.CamEraOnlineChess?.ensureRoom || !window.CamEraOnlineChess?.getContext) throw new Error("Chess room is still loading. Please refresh and try again.");
      const roomId = await window.CamEraOnlineChess.ensureRoom();
      const context = await window.CamEraOnlineChess.getContext();
      if (!roomId || !context?.roomId || !context?.userId) throw new Error("The Games room could not be opened. Please try again.");
      await window.CamEraOnlineChess.setActiveGame(context.roomId, "chess");
      let match = null;
      try {
        match = await window.CamEraOnlineChess.findMatch?.(context.roomId) || null;
      } catch (lookupError) {
        console.warn("Chess match lookup failed; opening the ready board anyway:", lookupError);
      }
      if (match?.id) {
        await joinOnlineMatch(match.id);
      } else {
        await startChess("online-human-human", "normal", { context, match: null, roomOwnerLaunch: true }, {
          myColor: "random", timeControlSeconds: 600, incrementSeconds: 0
        });
      }
    } catch (error) {
      workspace.classList.remove("chess-active");
      library.hidden = false;
      library.setAttribute("aria-hidden", "false");
      stageHost.hidden = true;
      showLibraryMessage(error?.message || "Chess could not open. Please try again.");
      const status = workspace.querySelector(".game-library-status");
      if (status) status.scrollIntoView?.({ block: "nearest" });
      console.error("CAM ERA Chess could not open:", error);
    } finally {
      chessLaunchBusy = false;
      if (card) card.disabled = false;
    }
  }

  async function startChess(mode, difficulty, onlineSetup = null, matchConfig = {}) {
    if (typeof window.Chess !== "function") return;
    if (mode.startsWith("online-") && !onlineSetup) {
      if (!window.CamEraOnlineChess) throw new Error("Online Chess is still loading. Refresh and try again.");
      const context = await window.CamEraOnlineChess.getContext();
      if (!context?.userId || !context?.roomId) throw new Error("Open the room invitation you accepted, then try Chess again.");
      const roomPlayers = Array.isArray(context.players) ? context.players : [];
      const invitedPlayers = roomPlayers.filter(player => player?.userId && player.userId !== context.userId && player.memberRole !== "spectator");
      if (context.roomCreatorId !== context.userId) throw new Error("Only the room creator can start the Chess match.");
      if (invitedPlayers.length !== 1) throw new Error("Chess needs exactly one invited player. Invite one person to play and everyone else to watch.");
      if (!matchConfig.opponentUserId) matchConfig.opponentUserId = invitedPlayers[0].userId;
      if (matchConfig.opponentUserId !== invitedPlayers[0].userId) throw new Error("The opponent must be the person invited to play in this room.");
      matchConfig.opponentKind = invitedPlayers[0].gamePlayerKind || matchConfig.opponentKind || "human";
      matchConfig.myKind = matchConfig.myKind || "human";
      let match = await window.CamEraOnlineChess.findMatch(context.roomId);
      if (!match && context.roomCreatorId !== context.userId) {
        throw new Error("The person who sent the chess invitation will start the match. Stay in this room and wait for them to begin.");
      }
      if (!match) match = await window.CamEraOnlineChess.createMatch(context.roomId, matchConfig);
      return startChess(mode, difficulty, { context, match }, matchConfig);
    }
    if (mode === "human-ai" && !window.CamEraChessAI) {
      showLibraryMessage("The chess opponent is still loading. Please try again.");
      return;
    }
    if (mode === "human-genie" && !window.CamEraChessGenie) {
      throw new Error("Your Genie connection is still loading. Refresh and try again.");
    }
    const versusAI = mode === "human-ai";
    const versusGenie = mode === "human-genie";
    const versusComputer = versusAI || versusGenie;
    const online = mode.startsWith("online-");
    const humanColor = matchConfig.myColor === "black" ? "b" : matchConfig.myColor === "white" ? "w" : (Math.random() < 0.5 ? "w" : "b");
    const aiColor = humanColor === "w" ? "b" : "w";
    const onlineContext = onlineSetup?.context || null;
    let onlineMatch = onlineSetup?.match || null;
    const timeControlSeconds = online && onlineMatch ? Number(onlineMatch.time_control_seconds || 0) : Number(matchConfig.timeControlSeconds ?? 600);
    const incrementSeconds = online && onlineMatch ? Number(onlineMatch.increment_seconds || 0) : Number(matchConfig.incrementSeconds ?? 0);
    const isOnlineParticipant = Boolean(online && onlineMatch &&
      (onlineMatch.player_white_id === onlineContext.userId || onlineMatch.player_black_id === onlineContext.userId));
    const onlineColor = isOnlineParticipant
      ? (onlineMatch.player_white_id === onlineContext.userId ? "w" : "b")
      : null;
    const opponentId = isOnlineParticipant
      ? (onlineMatch.player_white_id === onlineContext.userId ? onlineMatch.player_black_id : onlineMatch.player_white_id)
      : null;
    const opponentName = online
      ? ((Array.isArray(onlineContext?.players) ? onlineContext.players : []).find(player => player?.userId === opponentId)?.name || "the other player")
      : "";
    const game = new window.Chess();
    if (online && onlineMatch) {
      game.reset();
      for (const move of (onlineMatch.move_history || [])) {
        if (!game.move(move.san)) break;
      }
      if (game.history().length !== Number(onlineMatch.ply || 0)) game.load(onlineMatch.fen);
    }
    const shell = document.createElement("section");
    const selfRoomPlayer = (Array.isArray(onlineContext?.players) ? onlineContext.players : [])
      .find(player => player?.userId === onlineContext?.userId);
    // The room creator is never a spectator, even if an old/default membership
    // role says "spectator". Room ownership is authoritative for the launch UI.
    const isRoomCreator = Boolean(online && onlineContext?.userId &&
      onlineContext.userId === onlineContext.roomCreatorId);
    const isSpectatorView = Boolean(online && !isRoomCreator && selfRoomPlayer?.memberRole === "spectator");
    shell.className = "cam-chess-game" + (isSpectatorView ? " is-spectator-view" : "");
    shell.setAttribute("aria-label", "Playable chess game");
    shell.innerHTML = `
      <div class="cam-chess-top">
        <button type="button" class="cam-game-back" data-chess-back>← Games</button>
        <div><span class="cam-game-kicker">CAM ERA GAMES</span><strong>Chess</strong></div>
        <button type="button" class="cam-chess-flip" data-flip-board aria-label="Flip board">⇅</button>
      </div>
      <section class="cam-chess-pending-setup" data-pending-match hidden aria-live="polite">
        <span data-pending-status>Chess board ready. Invite one player to begin.</span>
        <div class="cam-game-choice-actions" data-pending-choices hidden>
          <button type="button" data-pending-kind="human">I'll play</button>
          <button type="button" data-pending-kind="genie">My Genie will play</button>
        </div>
        <div class="cam-game-choice-actions"><button type="button" data-start-match hidden>Start</button></div>
      </section>
      <div class="cam-chess-status" data-chess-status aria-live="polite">White to move</div>
      <section class="cam-chess-result" data-chess-result hidden aria-live="assertive" aria-atomic="true"></section>
      <div class="cam-chess-live-notice" data-game-notice role="status" aria-live="polite" hidden></div>
      <section class="cam-chess-next-queue" data-next-queue hidden aria-label="Request to play next">
        <button type="button" data-next-queue-button>Request to play next</button>
        <p data-next-queue-status></p>
        <ol data-next-queue-list></ol>
      </section>
      <section class="cam-chess-genie-commentary" data-genie-commentary hidden aria-live="polite">
        <div><strong data-genie-title>Genie's move</strong><p data-genie-explanation>Genie is studying the position.</p></div>
        <button type="button" data-genie-retry hidden>Ask Genie again</button>
      </section>
      <div class="cam-chess-clock-row">
        <div class="cam-chess-clock" data-clock-panel="b"><div class="cam-chess-clock-heading"><span>BLACK</span></div><strong data-clock="b">10:00</strong>
          <div class="cam-chess-clock-settings" data-clock-setting="b">
            <div class="cam-chess-clock-editor"><input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3" placeholder="10 min" value="10" data-clock-minutes="b" aria-label="Black time in minutes"><button type="button" data-clock-set="b">Set</button></div>
            <small data-clock-setting-status="b">Enter minutes and tap Set</small></div></div>
        <div class="cam-chess-clock" data-clock-panel="w"><div class="cam-chess-clock-heading"><span>WHITE</span></div><strong data-clock="w">10:00</strong>
          <div class="cam-chess-clock-settings" data-clock-setting="w">
            <div class="cam-chess-clock-editor"><input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3" placeholder="10 min" value="10" data-clock-minutes="w" aria-label="White time in minutes"><button type="button" data-clock-set="w">Set</button></div>
            <small data-clock-setting-status="w">Enter minutes and tap Set</small></div></div>
        
        <button type="button" class="cam-chess-sound-toggle" data-sound-toggle aria-label="Mute chess sounds" title="Mute chess sounds" aria-pressed="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3Z"></path><path d="M16 9a5 5 0 0 1 0 6M19 5a10 10 0 0 1 0 14"></path></svg></button>
        
      </div>
      <div class="cam-chess-main">
        <div class="cam-chess-board-wrap"><div class="cam-chess-board" data-chess-board role="group" aria-label="Interactive chessboard"></div>
          <div class="cam-chess-promotion" data-promotion hidden><div class="cam-chess-promotion-card"><strong>Choose promotion</strong><div class="cam-chess-promotion-options"></div></div></div>
        </div>
        <aside class="cam-chess-side">
          <div class="cam-chess-players">
            <div class="cam-chess-player is-active" data-player="b"><span class="cam-chess-player-piece">♚</span><span class="cam-chess-player-name"><strong>Black</strong><small>Player 2</small></span><span class="cam-chess-mode-indicator" data-mode-indicator="b" hidden>HUMAN</span></div>
            <div class="cam-chess-player" data-player="w"><span class="cam-chess-player-piece">♔</span><span class="cam-chess-player-name"><strong>White</strong><small>Player 1</small></span><span class="cam-chess-mode-indicator" data-mode-indicator="w" hidden>HUMAN</span></div>
            <div class="cam-chess-player-actions">
              <div class="cam-chess-mode-picker" data-mode-picker-wrap hidden><span>You play as</span><div class="cam-chess-mode-switch" role="group" aria-label="Choose player mode"><button type="button" data-player-mode-choice="human">HUMAN</button><button type="button" data-player-mode-choice="genie">GENIE</button></div></div>
              <button type="button" class="cam-chess-restart-inline" data-restart aria-label="Restart this Chess match for both players" title="Restart game">↻</button>
            </div>
          </div>
          <div class="cam-chess-captures" data-captures><strong>Captured pieces</strong><div data-captured="w">White: —</div><div data-captured="b">Black: —</div><small data-material-score>Material even</small></div>
          <div class="cam-chess-history"><div class="cam-chess-history-head"><strong>Move history</strong><button type="button" data-copy-pgn disabled>Copy PGN</button></div><ol data-chess-history><li>Game started</li></ol></div>
          <div class="cam-chess-controls">
            <button type="button" data-undo>Undo move</button>
            <button type="button" data-offer-draw>Offer draw</button>
            <button type="button" data-decline-draw hidden>Decline draw</button>
            <button type="button" data-claim-time hidden>Claim win on time</button>
            <button type="button" data-resign>Resign</button>
          </div>
        </aside>
      </div>
      <p class="cam-chess-footnote">Legal moves, castling, en passant and promotion are enforced by the chess rules engine. Select a piece, then a highlighted square.</p>
    `;
    const footnote = shell.querySelector(".cam-chess-footnote");
    if (footnote && isSpectatorView) footnote.textContent = "You are watching this live match. The board is view-only; use the room conversation below to chat.";
    const boardEl = shell.querySelector("[data-chess-board]");
    const statusEl = shell.querySelector("[data-chess-status]");
    const pendingPanel = shell.querySelector("[data-pending-match]");
    const pendingStatus = shell.querySelector("[data-pending-status]");
    const pendingChoices = shell.querySelector("[data-pending-choices]");
    const startMatchButton = shell.querySelector("[data-start-match]");
    let pendingSetupBusy = false;
    const clockSaveBusy = { b:false, w:false };
    const queuePanel = shell.querySelector("[data-next-queue]");
    const queueButton = shell.querySelector("[data-next-queue-button]");
    const queueStatus = shell.querySelector("[data-next-queue-status]");
    const queueList = shell.querySelector("[data-next-queue-list]");
    const historyEl = shell.querySelector("[data-chess-history]");
    const promotionEl = shell.querySelector("[data-promotion]");
    const promotionOptions = shell.querySelector(".cam-chess-promotion-options");
    let selected = null;
    let legalTargets = [];
    let dragFrom = null;
    let suppressBoardClickUntil = 0;
    let flipped = false;
    let pendingPromotion = null;
    let aiTimer = null;
    let aiThinking = false;
    let onlineSaving = false;
    let unsubscribeOnline = null;
    let unsubscribeQueue = null;
    let nextGameAdvancing = false;
    let queueBusy = false;
    let queueRows = [];
    let lastMyQueueStatus = null;
    let acceptedSetupOpening = false;
    let clockTimer = null;
    let clockTickAt = Date.now();
    let clockFlagged = null;
    let localClocks = { w: timeControlSeconds * 1000, b: timeControlSeconds * 1000 };
    let lastGenieAttemptPly = -1;
    let lastSoundPly = -1;
    let soundEnabled = true;
    let audioContext = null;
    let gameNoticeTimer = null;
    let modeChangeBusy = false;
    let restartBusy = false;
    let aiRunToken = 0;
    let resultPresentationTimer = null;
    let resultPresentationKey = null;
    let nextGameAdvanceTimer = null;

    const squareName = (row, col) => String.fromCharCode(97 + col) + (8 - row);
    const pieceGlyph = piece => piece ? glyphs[(piece.color === "w" ? "w" : "b") + piece.type] : "";
    function sideKind(color) {
      if (!online || !onlineMatch) return color === aiColor && versusGenie ? "genie" : "human";
      return onlineMatch[color === "w" ? "player_white_kind" : "player_black_kind"] || "human";
    }
    function sideOwner(color) {
      if (!online || !onlineMatch) return null;
      return color === "w" ? onlineMatch.player_white_id : onlineMatch.player_black_id;
    }
    function isOnlineGenieTurn() {
      return online && onlineMatch && sideKind(game.turn()) === "genie" &&
        sideOwner(game.turn()) === onlineContext?.userId && onlineMatch.status === "active";
    }
    function isOnlineHumanTurn() {
      return online && onlineMatch && sideKind(game.turn()) === "human" &&
        sideOwner(game.turn()) === onlineContext?.userId && onlineMatch.status === "active";
    }
    async function refreshNextQueue({ quiet = false } = {}) {
      const queueRoomId = onlineMatch?.conversation_id || onlineContext?.roomId;
      const isRoomHost = Boolean(online && onlineContext &&
        (onlineContext.userId === onlineContext.roomCreatorId || onlineContext.userId === onlineMatch?.created_by));
      if (!online || !queuePanel || !queueRoomId) return;
      try {
        queueRows = await window.CamEraOnlineChess.getNextQueue(queueRoomId);
        const myRequest = queueRows.find(row => row.user_id === onlineContext.userId);
        if (!isRoomHost && myRequest?.status && myRequest.status !== lastMyQueueStatus) {
          const messages = {
            called: "Your play request was accepted. You are now a player — your Chess setup is opening.",
            queued: "The room creator kept your request in the queue. You will be notified when accepted.",
            denied: "The room creator declined your play request."
          };
          if (messages[myRequest.status]) showGameNotice(messages[myRequest.status]);
          lastMyQueueStatus = myRequest.status;
        }
        if (!isRoomHost && myRequest?.status === "called" && !isOnlineParticipant) {
          void openAcceptedPlayerSetup();
        }
        queueList.replaceChildren();
        if (isRoomHost) {
          queueButton.hidden = true;
          const pendingCount = queueRows.filter(row => row.status === "pending").length;
          const queuedCount = queueRows.filter(row => row.status === "queued").length;
          const approved = queueRows.some(row => row.status === "called");
          queueStatus.textContent = pendingCount
            ? pendingCount + (pendingCount === 1 ? " play request needs" : " play requests need") + " your decision."
            : queuedCount
              ? queuedCount + (queuedCount === 1 ? " person is" : " people are") + " waiting in your queue."
              : approved ? "A player has been approved for the next game."
              : "No new play requests.";
        } else {
          const requestStatus = myRequest?.status;
          queueStatus.textContent = requestStatus === "called"
            ? "Request accepted. Opening your player setup…"
            : requestStatus === "queued"
              ? "You are still in the queue. The room creator has kept your request for a later game."
              : requestStatus === "denied"
                ? "Your request was denied by the room creator."
                : requestStatus === "pending"
                  ? "Your request is sent and waiting for the room creator."
                  : "Request to play when you're ready.";
          // Once sent, the request is a status item, not a cancel button.
          // Acceptance removes this panel when the playable setup opens.
          queueButton.hidden = Boolean(myRequest);
          queueButton.textContent = "Request to play next";
          queueButton.disabled = false;
        }
        queueRows.forEach((row,index) => {
          const item = document.createElement("li");
          const name = document.createElement("span");
          const statusLabel = row.status === "pending" ? " · PENDING" : row.status === "queued" ? " · IN QUEUE" : row.status === "called" ? " · ACCEPTED" : row.status === "denied" ? " · DECLINED" : "";
          name.textContent = (index + 1) + ". " + row.name + statusLabel;
          if (row.user_id === onlineContext.userId) item.classList.add("is-you");
          item.append(name);
          if (isRoomHost && ["pending", "queued"].includes(row.status)) {
            const addAction = (label, decision, className) => {
              const action = document.createElement("button");
              action.type = "button";
              action.textContent = label;
              if (className) action.className = className;
              action.addEventListener("click", async () => {
                action.disabled = true;
                action.textContent = decision === "accept" ? "Accepting…" : decision === "queue" ? "Adding…" : "Declining…";
                try {
                  await window.CamEraOnlineChess.decideNextQueueRequest(queueRoomId, row.id, decision);
                  await refreshNextQueue();
                } catch (error) {
                  action.disabled = false;
                  action.textContent = label;
                  queueStatus.textContent = error.message || "Could not update this play request.";
                }
              });
              item.append(action);
            };
            if (row.status === "pending") addAction("Accept", "accept", "is-queue-accept");
            if (row.status === "pending") addAction("Add to queue", "queue", "is-queue-hold");
            if (row.status === "queued") addAction("Accept", "accept", "is-queue-accept");
            addAction("Deny", "deny", "is-queue-deny");
          }
          queueList.append(item);
        });
      } catch (error) {
        if (!queueBusy && !quiet) queueStatus.textContent = error.message || "The next-player queue is unavailable.";
      }
    }
    async function openAcceptedPlayerSetup() {
      if (acceptedSetupOpening || !shell.isConnected || !onlineContext?.roomId) return;
      acceptedSetupOpening = true;
      try {
        const latestContext = await window.CamEraOnlineChess.getContext();
        if (latestContext?.roomId !== onlineContext.roomId) return;
        const self = (latestContext.players || []).find(player => player.userId === latestContext.userId);
        if (!self || self.memberRole === "spectator") return;
        onlineContext.players = latestContext.players || [];
        if (pendingSetupTimer) clearInterval(pendingSetupTimer);
        pendingSetupTimer = null;
        // Leave the spectator board, then create the complete fresh player setup.
        shell.querySelector("[data-chess-back]")?.click();
        await startChess("online-human-human", "normal", { context: latestContext, match: null }, {
          myColor: "random", timeControlSeconds: 600, incrementSeconds: 0
        });
        const playerShell = workspace.querySelector(".cam-chess-game");
        const status = playerShell?.querySelector("[data-pending-status]");
        if (status) status.textContent = "REQUEST ACCEPTED — You are now a player. Choose Human or Genie, set your clock, then get ready to play.";
        playerShell?.classList.add("is-approved-player-setup");
        playerShell?.querySelector(".cam-chess-main")?.scrollIntoView({ behavior: "smooth", block: "start" });
        playerShell?.querySelector("[data-pending-match]")?.scrollIntoView({ behavior: "smooth", block: "start" });
      } catch (error) {
        acceptedSetupOpening = false;
        showGameNotice(error?.message || "Your request was accepted, but your player setup could not open. Tap Chess to reopen it.");
      }
    }
    function isFinished() {
      return game.game_over() || Boolean(clockFlagged) || (online && onlineMatch && onlineMatch.status !== "active");
    }
    function currentStatus() {
      if (aiThinking) return "Genie is thinking through the position…";
      if (onlineSaving) return "Confirming your move…";
      if (online && onlineMatch?.status === "draw") return "Draw agreed — the match is over.";
      if (online && onlineMatch?.status === "completed" && onlineMatch.result) return "Match finished · " + onlineMatch.result + (onlineMatch.result === "1-0" ? " White wins." : onlineMatch.result === "0-1" ? " Black wins." : "");
      if (online && !onlineMatch && isSpectatorView) return "Spectator view — waiting for the players to start Chess.";
      if (online && !onlineMatch) return "Board ready. Both players must choose HUMAN or GENIE, then the room host taps Start.";
      if (online && !isOnlineParticipant) return "Spectator view — only the two selected players can move.";
      if (online && game.turn() !== onlineColor) return "Waiting for " + opponentName + " (" + (game.turn() === "w" ? "White" : "Black") + ") to move.";
      if (online && isOnlineGenieTurn()) return "Your Genie is playing this turn. Choose HUMAN to move yourself.";
      if (online && isOnlineHumanTurn()) return "Your move — tap a piece and a highlighted square, or drag it.";

      if (online && onlineMatch?.draw_offer_by && onlineMatch.draw_offer_by !== onlineContext.userId) return "Your opponent offered a draw. Accept or decline.";
      if (clockFlagged) return (clockFlagged === "w" ? "White" : "Black") + " ran out of time.";
      if (game.in_checkmate()) return "Checkmate — " + (game.turn() === "w" ? "Black" : "White") + " wins.";
      if (game.in_stalemate()) return "Draw — stalemate.";
      if (game.in_draw()) return "Draw — the game is drawn.";
      if (online && game.turn() !== onlineColor) return "Waiting for " + opponentName + " to move…";
      if (isOnlineGenieTurn()) return "Your Genie is preparing its move…";
      return (game.turn() === "w" ? "White" : "Black") + " to move" + (game.in_check() ? " · Check" : "");
    }
    function drawHistory() {
      const moves = game.history();
      const copyPgnButton = shell.querySelector("[data-copy-pgn]");
      if (copyPgnButton) copyPgnButton.disabled = moves.length === 0;
      historyEl.replaceChildren();
      if (!moves.length) {
        const li = document.createElement("li"); li.textContent = "Game started"; historyEl.append(li); return;
      }
      for (let i = 0; i < moves.length; i += 2) {
        const li = document.createElement("li");
        li.textContent = (Math.floor(i / 2) + 1) + ". " + moves[i] + (moves[i + 1] ? "   " + moves[i + 1] : "");
        historyEl.append(li);
      }
      historyEl.scrollTop = historyEl.scrollHeight;
    }
    function formatClock(milliseconds) {
      if (!timeControlSeconds) return "∞";
      const ms = Math.max(0, Number(milliseconds) || 0);
      const seconds = Math.ceil(ms / 1000);
      const minutes = Math.floor(seconds / 60);
      const remainder = seconds % 60;
      const tenths = ms < 10000 ? "." + Math.floor((ms % 1000) / 100) : "";
      return String(minutes) + ":" + String(remainder).padStart(2, "0") + tenths;
    }
    function remainingClock(color) {
      if (!timeControlSeconds) return 0;
      if (online && onlineMatch) {
        const base = Number(color === "w" ? onlineMatch.white_time_ms : onlineMatch.black_time_ms) || 0;
        const started = Date.parse(onlineMatch.last_move_at || "");
        const elapsed = onlineMatch.status === "active" && game.turn() === color && Number.isFinite(started) ? Math.max(0, Date.now() - started) : 0;
        return Math.max(0, base - elapsed);
      }
      return Math.max(0, Number(localClocks[color]) || 0);
    }
    function drawClocks() {
      ["w","b"].forEach(color => {
        const value = shell.querySelector('[data-clock="' + color + '"]');
        const panel = shell.querySelector('[data-clock-panel="' + color + '"]');
        if (value) value.textContent = formatClock(remainingClock(color));
        if (panel) panel.classList.toggle("is-running", !isFinished() && game.turn() === color && (online ? onlineMatch?.status === "active" : timeControlSeconds > 0));
        if (panel) panel.classList.toggle("is-low", timeControlSeconds > 0 && remainingClock(color) <= 10000);
      });
    }
    function drawCaptures() {
      const moves = game.history({ verbose: true });
      const taken = { w: [], b: [] };
      moves.forEach(move => { if (move.captured) taken[move.color].push(move.captured); });
      const value = { p:1, n:3, b:3, r:5, q:9 };
      const total = color => taken[color].reduce((sum,piece) => sum + (value[piece] || 0), 0);
      ["w","b"].forEach(color => {
        const host = shell.querySelector('[data-captured="' + color + '"]');
        if (!host) return;
        host.textContent = (color === "w" ? "White: " : "Black: ") + (taken[color].length ? taken[color].map(piece => glyphs[(color === "w" ? "b" : "w") + piece]).join(" ") : "—");
      });
      const board = game.board(); let white=0, black=0;
      board.flat().forEach(piece => { if (!piece) return; const points=value[piece.type]||0; if(piece.color==="w")white+=points;else black+=points; });
      const score = shell.querySelector("[data-material-score]");
      if (score) score.textContent = white===black ? "Material even" : (white>black ? "White +" + (white-black) : "Black +" + (black-white)) + " material";
    }
    function playChessSound(kind) {
      if (!soundEnabled) return;
      try {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) return;
        audioContext = audioContext || new Audio();
        if (audioContext.state === "suspended") audioContext.resume();
        const settings = {
          select:[410,0.025], move:[520,0.055], capture:[300,0.11],
          check:[740,0.15], mate:[880,0.22], castle:[620,0.12], promotion:[790,0.17]
        }[kind] || [520,0.06];
        const oscillator = audioContext.createOscillator(), gain = audioContext.createGain();
        oscillator.type = kind === "capture" ? "triangle" : "sine";
        oscillator.frequency.setValueAtTime(settings[0], audioContext.currentTime);
        if (kind === "mate") oscillator.frequency.exponentialRampToValueAtTime(440, audioContext.currentTime + settings[1]);
        gain.gain.setValueAtTime(0.0001, audioContext.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.12, audioContext.currentTime + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + settings[1]);
        oscillator.connect(gain); gain.connect(audioContext.destination);
        oscillator.start(); oscillator.stop(audioContext.currentTime + settings[1] + 0.02);
      } catch (_) {}
    }
    function showGameNotice(message) {
      const notice = shell.querySelector("[data-game-notice]");
      if (!notice) return;
      notice.textContent = message;
      notice.hidden = false;
      notice.classList.remove("is-visible");
      requestAnimationFrame(() => notice.classList.add("is-visible"));
      if (gameNoticeTimer) clearTimeout(gameNoticeTimer);
      gameNoticeTimer = setTimeout(() => {
        notice.classList.remove("is-visible");
        setTimeout(() => { if (!notice.classList.contains("is-visible")) notice.hidden = true; }, 180);
      }, 2300);
    }
    function drawPlayerModeControl() {
      const selfRoomPlayer = (Array.isArray(onlineContext?.players) ? onlineContext.players : [])
        .find(player => player?.userId === onlineContext?.userId);
      const canChooseRoomRole = online && !onlineMatch && Boolean(onlineContext?.roomId) && selfRoomPlayer?.memberRole !== "spectator";
      const canSwitch = (online && isOnlineParticipant && Boolean(onlineMatch) && onlineMatch.status === "active") || canChooseRoomRole;
      const pickerWrap = shell.querySelector("[data-mode-picker-wrap]");
      const currentKind = isOnlineParticipant && onlineMatch
        ? sideKind(onlineColor)
        : (selfRoomPlayer?.gamePlayerKind || "human");
      if (pickerWrap) pickerWrap.hidden = !online || isSpectatorView;
      shell.querySelectorAll("[data-player-mode-choice]").forEach(button => {
        const selected = button.dataset.playerModeChoice === currentKind;
        button.classList.toggle("is-selected", selected);
        button.classList.toggle("is-human", button.dataset.playerModeChoice === "human");
        button.classList.toggle("is-genie", button.dataset.playerModeChoice === "genie");
        button.disabled = !canSwitch || modeChangeBusy || restartBusy || onlineSaving || selected;
        button.setAttribute("aria-pressed", selected ? "true" : "false");
      });
      ["b","w"].forEach(color => {
        const kind = sideKind(color);
        const indicator = shell.querySelector('[data-mode-indicator="' + color + '"]');
        const player = shell.querySelector('[data-player="' + color + '"]');
        if (indicator) {
          indicator.hidden = !online || !onlineMatch;
          indicator.classList.toggle("is-genie", kind === "genie");
          indicator.classList.toggle("is-human", kind !== "genie");
          indicator.textContent = kind === "genie" ? "GENIE" : "HUMAN";
          indicator.setAttribute("aria-label", kind === "genie" ? "Genie is playing this side" : "Human is playing this side");
        }
        if (player) {
          player.classList.toggle("is-genie", kind === "genie");
          player.classList.toggle("is-human", kind !== "genie");
          player.dataset.playerMode = kind;
        }
      });
    }
    function drawClockSettings(context = onlineContext) {
      ["b","w"].forEach(color => {
        const details = shell.querySelector('[data-clock-setting="' + color + '"]');
        const input = shell.querySelector('[data-clock-minutes="' + color + '"]');
        const button = shell.querySelector('[data-clock-set="' + color + '"]');
        const status = shell.querySelector('[data-clock-setting-status="' + color + '"]');
        if (!input || !button || !status) return;
        const userId = String(context?.userId ?? "");
        const creatorId = String(context?.roomCreatorId ?? "");
        const owner = color === "w"
          ? context?.players?.find(player => String(player.userId ?? player.user_id ?? "") === creatorId)
          : context?.players?.find(player => String(player.userId ?? player.user_id ?? "") !== creatorId && player.memberRole !== "spectator" && player.member_role !== "spectator");
        const currentPlayer = context?.players?.find(player => String(player.userId ?? player.user_id ?? "") === userId);
        const isPlayer = Boolean(currentPlayer &&
          currentPlayer.memberRole !== "spectator" && currentPlayer.member_role !== "spectator");
        const isMine = Boolean(online && !onlineMatch && userId && owner &&
          String(owner.userId ?? owner.user_id ?? "") === userId && isPlayer);
        const canEdit = Boolean(online && !onlineMatch && isPlayer);
        const minutes = owner?.gameClockSeconds || owner?.game_clock_seconds
          ? Math.round(Number(owner.gameClockSeconds ?? owner.game_clock_seconds) / 60) : null;
        if (details) details.hidden = !online || Boolean(onlineMatch);
        // Keep both fields tappable so iPhone users can always open the keyboard.
        // The Set action checks ownership before saving; the server remains authoritative.
        input.disabled = !canEdit || Boolean(clockSaveBusy[color]);
        button.hidden = false;
        button.disabled = !canEdit || Boolean(clockSaveBusy[color]);
        button.dataset.canSet = isMine ? "true" : "false";
        if (!input.dataset.dirty && minutes) input.value = String(minutes);
        status.textContent = minutes
          ? (isMine ? "Your time is set" : "This player's time is set")
          : isMine
            ? "Enter minutes and tap Set"
            : !owner
              ? "Waiting for this player to join"
              : "Waiting for this player to set a time";
      });
    }
    function showFinishedResult() {
      const panel = shell.querySelector("[data-chess-result]");
      if (!panel || !isFinished()) return;
      const key = onlineMatch?.id ? String(onlineMatch.id) + ":" + String(onlineMatch.status) + ":" + String(onlineMatch.result || "") : "local:" + game.pgn();
      if (resultPresentationKey === key && !panel.hidden) return;
      resultPresentationKey = key;
      const draw = onlineMatch?.status === "draw" || game.in_stalemate() || game.in_draw() || onlineMatch?.result === "1/2-1/2";
      const winnerColor = draw ? null : (onlineMatch?.result === "1-0" ? "w" : onlineMatch?.result === "0-1" ? "b" : (game.turn() === "w" ? "b" : "w"));
      const people = Array.isArray(onlineContext?.players) ? onlineContext.players : [];
      const makePlayer = color => {
        const id = onlineMatch ? (color === "w" ? onlineMatch.player_white_id : onlineMatch.player_black_id) : null;
        const person = people.find(item => String(item.userId) === String(id));
        const kind = onlineMatch ? (color === "w" ? onlineMatch.player_white_kind : onlineMatch.player_black_kind) : "human";
        const label = kind === "genie" ? (person?.name ? person.name + "’s Genie" : "Genie") : (person?.name || (color === "w" ? "White" : "Black"));
        const avatar = person?.avatarUrl || "";
        const card = document.createElement("div"); card.className = "cam-chess-result-player" + (color === winnerColor ? " is-winner" : "");
        const face = document.createElement("span"); face.className = "cam-chess-result-avatar";
        if (avatar) { const img = document.createElement("img"); img.src = avatar; img.alt = label; img.loading = "eager"; face.append(img); }
        else face.textContent = kind === "genie" ? "✦" : (label.replace(/^@/,"").charAt(0).toUpperCase() || (color === "w" ? "W" : "B"));
        const name = document.createElement("strong"); name.textContent = label;
        const side = document.createElement("small"); side.textContent = color === "w" ? "WHITE" : "BLACK";
        card.append(face,name,side); return card;
      };
      panel.replaceChildren();
      const heading = document.createElement("strong"); heading.className = "cam-chess-result-heading";
      heading.textContent = draw ? (game.in_stalemate() ? "STALEMATE · DRAW" : "IT’S A DRAW") : "CHECKMATE · " + (winnerColor === "w" ? "WHITE WINS" : "BLACK WINS");
      const players = document.createElement("div"); players.className = "cam-chess-result-players";
      if (draw) players.append(makePlayer("w"),makePlayer("b"));
      else { players.append(makePlayer(winnerColor)); const caption = document.createElement("span"); caption.className = "cam-chess-result-vs"; caption.textContent = "WINS"; players.append(caption); }
      panel.append(heading,players); panel.hidden = false;
    }
    function scheduleFinishedResult() {
      if (!isFinished()) { const panel = shell.querySelector("[data-chess-result]"); if (panel) panel.hidden = true; resultPresentationKey = null; if (resultPresentationTimer) clearTimeout(resultPresentationTimer); resultPresentationTimer = null; return; }
      if (resultPresentationTimer || resultPresentationKey) return;
      resultPresentationTimer = setTimeout(() => { resultPresentationTimer = null; showFinishedResult(); }, 1800);
    }
    function drawMatchControls() {
      const undo = shell.querySelector("[data-undo]");
      const restart = shell.querySelector("[data-restart]");
      const offer = shell.querySelector("[data-offer-draw]");
      const decline = shell.querySelector("[data-decline-draw]");
      const resign = shell.querySelector("[data-resign]");
      if (undo) { undo.disabled = online || game.history().length === 0; undo.hidden = online; }
      if (restart) {
        restart.hidden = false;
        restart.disabled = restartBusy || (online && (!onlineMatch || !isOnlineParticipant));
        restart.textContent = "↻";
        restart.title = online ? "Restart this game for both players" : "Restart game";
        restart.setAttribute("aria-label", online ? "Restart this Chess match for both players" : "Restart this game");
      }
      const canActOnline = online && isOnlineParticipant;
      const incomingOffer = canActOnline && onlineMatch?.draw_offer_by && onlineMatch.draw_offer_by !== onlineContext?.userId && !isFinished();
      if (offer) {
        offer.hidden = !canActOnline;
        offer.disabled = !canActOnline || isFinished() || (onlineMatch?.draw_offer_by === onlineContext?.userId);
        offer.textContent = incomingOffer ? "Accept draw" : (onlineMatch?.draw_offer_by === onlineContext?.userId ? "Draw offered" : "Offer draw");
      }
      if (decline) {
        decline.hidden = !incomingOffer;
        decline.textContent = "Decline draw";
      }
      const claimTime = shell.querySelector("[data-claim-time]");
      const timeExpired = canActOnline && !isFinished() && game.turn() !== onlineColor && timeControlSeconds > 0 && remainingClock(game.turn()) <= 0;
      if (claimTime) { claimTime.hidden = !timeExpired; claimTime.disabled = !timeExpired; }
      if (resign) { resign.hidden = !canActOnline; resign.disabled = !canActOnline || isFinished(); }
      drawPlayerModeControl();
    }
    function drawBoard() {
      const matrix = game.board();
      if (online && isOnlineParticipant) {
        window.CamEraChessActiveContext = {
          roomId: onlineContext.roomId,
          matchId: onlineMatch?.id,
          fen: game.fen(),
          pgn: game.pgn(),
          turn: game.turn() === "w" ? "White" : "Black",
          yourSide: onlineColor === "w" ? "White" : "Black",
          legalMoves: game.moves(),
          moveNumber: game.history().length + 1,
          status: onlineMatch?.status || "active"
        };
      } else {
        window.CamEraChessActiveContext = null;
      }
      boardEl.replaceChildren();
      const rows = [...Array(8).keys()];
      const cols = [...Array(8).keys()];
      if (flipped) { rows.reverse(); cols.reverse(); }
      const targets = new Set(legalTargets.map(move => move.to));
      const lastMove = game.history({ verbose: true }).slice(-1)[0] || null;
      let checkedKing = null;
      if (game.in_check()) {
        for (let r=0;r<8;r++) for (let col=0;col<8;col++) {
          const piece=matrix[r][col];
          if (piece && piece.type==="k" && piece.color===game.turn()) checkedKing=squareName(r,col);
        }
      }
      rows.forEach(row => cols.forEach(col => {
        const square = squareName(row, col);
        const piece = matrix[row][col];
        const button = document.createElement("button");
        button.type = "button";
        button.className = "cam-chess-square " + ((row + col) % 2 === 0 ? "is-light" : "is-dark");
        button.dataset.square = square;
        // Keep the board tappable while waiting so the player gets a clear reason,
        // rather than a silent row of disabled squares. clickSquare enforces turn rules.
        button.disabled = isFinished() || pendingPromotion || (online && (!onlineMatch || !isOnlineParticipant));
        button.setAttribute("aria-disabled", button.disabled ? "true" : "false");
        button.setAttribute("aria-label", square + (piece ? " " + (piece.color === "w" ? "white " : "black ") + piece.type : " empty"));
        if (selected === square) button.classList.add("is-selected");
        if (lastMove && (lastMove.from === square || lastMove.to === square)) button.classList.add("is-last-move");
        if (checkedKing === square) button.classList.add("is-in-check");
        if (targets.has(square)) button.classList.add(piece ? "is-capture-target" : "is-legal-target");
        const glyph = document.createElement("span");
        glyph.className = "cam-chess-piece " + (piece?.color === "w" ? "is-white" : "is-black");
        glyph.textContent = pieceGlyph(piece);
        button.append(glyph);
        if ((flipped ? row === 0 : row === 7)) {
          const file = document.createElement("small"); file.className = "cam-chess-coordinate"; file.textContent = square[0]; button.append(file);
        }
        if ((flipped ? col === 7 : col === 0)) {
          const rank = document.createElement("small"); rank.className = "cam-chess-rank"; rank.textContent = square[1]; button.append(rank);
        }
        button.draggable = Boolean(piece && piece.color === game.turn() && !isFinished() && !pendingPromotion);
        button.addEventListener("click", () => {
          if (Date.now() < suppressBoardClickUntil) return;
          clickSquare(square);
        });
        button.addEventListener("dragstart", event => {
          const currentPiece = game.get(square);
          if (!currentPiece || currentPiece.color !== game.turn() || isFinished() || pendingPromotion || aiThinking || onlineSaving ||
              (online && !isOnlineHumanTurn()) || (versusComputer && game.turn() !== humanColor)) {
            event.preventDefault();
            return;
          }
          dragFrom = square;
          selected = square;
          legalTargets = game.moves({ square, verbose: true });
          button.classList.add("is-selected");
          legalTargets.forEach(move => {
            const target = boardEl.querySelector('[data-square="' + move.to + '"]');
            if (target) target.classList.add(game.get(move.to) ? "is-capture-target" : "is-legal-target");
          });
          if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", square);
          }
        });
        button.addEventListener("dragover", event => {
          if (dragFrom && legalTargets.some(move => move.to === square)) {
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
          }
        });
        button.addEventListener("drop", event => {
          if (!dragFrom) return;
          event.preventDefault();
          const from = dragFrom;
          dragFrom = null;
          suppressBoardClickUntil = Date.now() + 450;
          selected = from;
          const choices = legalTargets.filter(move => move.to === square);
          if (choices.some(move => move.flags.includes("p"))) choosePromotion(from, square);
          else if (choices.length) finishMove(from, square);
          else clickSquare(square);
        });
        button.addEventListener("dragend", () => {
          dragFrom = null;
          if (selected) drawBoard();
        });
        boardEl.append(button);
      }));
      statusEl.textContent = currentStatus();
      scheduleFinishedResult();
      shell.querySelectorAll("[data-player]").forEach(el => el.classList.toggle("is-active", el.dataset.player === game.turn() && !game.game_over()));
      if (versusComputer) {
        ["w","b"].forEach(color => {
          const player = shell.querySelector('[data-player="' + color + '"]');
          if (!player) return;
          const human = color === humanColor;
          player.querySelector("strong").textContent = human ? "You" : (versusGenie ? "Your Genie" : "Chess AI");
          player.querySelector("small").textContent = (color === "w" ? "White" : "Black") + (human ? " · Your pieces" : " · Opponent");
        });
      }
      if (online && onlineMatch) {
        for (const color of ["w", "b"]) {
          const player = shell.querySelector('[data-player="' + color + '"]');
          const playerId = color === "w" ? onlineMatch.player_white_id : onlineMatch.player_black_id;
          const label = (Array.isArray(onlineContext?.players) ? onlineContext.players : []).find(item => item?.userId === playerId)?.name || "Player";
          const kind = sideKind(color);
          if (player) {
            player.querySelector("strong").textContent = kind === "genie" ? (playerId === onlineContext.userId ? "Your Genie" : label + "'s Genie") : (playerId === onlineContext.userId ? "You" : label);
            player.querySelector("small").textContent = (color === "w" ? "White" : "Black") + (kind === "genie" ? " · CAM ERA Genie" : " · Human player");
          }
        }
      }
      drawHistory();
      drawClocks();
      drawCaptures();
      drawMatchControls();
    }
    function clearSelection() { selected = null; legalTargets = []; }
    async function finishMove(from, to, promotion) {
      if (isFinished() || clockFlagged) return;
      const result = game.move({ from, to, ...(promotion ? { promotion } : {}) });
      if (!result) return;
      clockTickAt = Date.now();
      if (!online && timeControlSeconds > 0) localClocks[result.color] = Math.max(0, localClocks[result.color]) + incrementSeconds * 1000;
      const specialSound = result.flags?.includes("k") || result.flags?.includes("q") ? "castle"
        : result.flags?.includes("p") ? "promotion"
        : result.flags?.includes("e") || result.captured ? "capture"
        : game.in_checkmate() ? "mate" : game.in_check() ? "check" : "move";
      playChessSound(specialSound);
      try { if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate(game.in_checkmate() ? [35,25,60] : result.captured ? 22 : 10); } catch (_) {}
      pendingPromotion = null;
      promotionEl.hidden = true;
      clearSelection();
      if (online) {
        onlineSaving = true;
        drawBoard();
        let nextStatus = "active", resultText = null;
        if (game.in_checkmate()) {
          nextStatus = "completed";
          resultText = result.color === "w" ? "1-0" : "0-1";
        } else if (game.in_draw() || game.in_stalemate()) {
          nextStatus = "draw";
          resultText = "1/2-1/2";
        }
        let moveFailure = "";
        try {
          const expectedPly = Number(onlineMatch.ply || 0);
          onlineMatch = await window.CamEraOnlineChess.submitMove({
            matchId: onlineMatch.id,
            expectedPly,
            san: result.san,
            fen: game.fen(),
            pgn: game.pgn(),
            status: nextStatus,
            result: resultText
          });
          if (Number(onlineMatch.ply || 0) === expectedPly) await restoreConfirmedPosition();
        } catch (error) {
          moveFailure = error.message || "Your move could not be synchronised. Please try again.";
          try { await restoreConfirmedPosition(); }
          catch (restoreError) {
            console.warn("Online Chess recovery:", restoreError);
            moveFailure += " The latest board could not be reloaded; leave and reopen the match.";
          }
        } finally {
          onlineSaving = false;
          drawBoard();
          if (moveFailure) showGameNotice(moveFailure);
          else showSpecialMoveNotice(result);
          maybeRunOnlineGenieMove();
          await advanceIfFinished();
        }
        return;
      }
      drawBoard();
      showSpecialMoveNotice(result);
      if (versusComputer) scheduleAiMove();
    }
    async function restoreConfirmedPosition() {
      const latest = await window.CamEraOnlineChess.loadMatch(onlineMatch.id);
      onlineMatch = latest;
      game.reset();
      for (const move of (latest.move_history || [])) {
        if (!game.move(move.san)) break;
      }
      if (game.history().length !== Number(latest.ply || 0)) game.load(latest.fen);
      clearSelection();
      pendingPromotion = null;
      promotionEl.hidden = true;
    }
    async function advanceIfFinished() {
      if (!online || !onlineMatch || onlineMatch.status === "active" ||
          onlineContext?.userId !== onlineMatch.created_by || nextGameAdvancing) return;
      if (nextGameAdvanceTimer) clearTimeout(nextGameAdvanceTimer);
      nextGameAdvanceTimer = setTimeout(async () => {
      if (nextGameAdvancing) return;
      nextGameAdvancing = true;
      try {
        const nextMatchId = await window.CamEraOnlineChess.advanceNextQueue(onlineMatch.id);
        if (!nextMatchId) return;
        if (unsubscribeOnline) unsubscribeOnline();
        if (unsubscribeQueue) unsubscribeQueue();
        if (clockTimer) clearInterval(clockTimer);
        if (aiTimer) clearTimeout(aiTimer);
        await window.CamEraGames?.joinOnlineMatch?.(nextMatchId);
      } catch (error) {
        console.warn("Next Chess player handover:", error);
      } finally {
        nextGameAdvancing = false;
      }
      }, 4200);
    }
    function applyRemoteMatch(latest) {
      if (!online || !latest) return;
      if (Number(latest.ply || 0) < Number(onlineMatch.ply || 0) && Number(latest.restart_count || 0) <= Number(onlineMatch.restart_count || 0)) return;
      if (Number(latest.ply || 0) === Number(onlineMatch.ply || 0) && latest.updated_at === onlineMatch.updated_at) return;
      const previous = onlineMatch;
      const whiteChanged = previous.player_white_kind !== latest.player_white_kind;
      const blackChanged = previous.player_black_kind !== latest.player_black_kind;
      const restarted = Number(latest.restart_count || 0) > Number(previous.restart_count || 0);
      if (whiteChanged || blackChanged) {
        const changedColor = whiteChanged ? "w" : "b";
        const changedId = whiteChanged ? latest.player_white_id : latest.player_black_id;
        const changedKind = whiteChanged ? latest.player_white_kind : latest.player_black_kind;
        const previousKind = whiteChanged ? previous.player_white_kind : previous.player_black_kind;
        const actor = changedId === onlineContext?.userId ? "You" : opponentName;
        const changedPlayer = shell.querySelector('[data-player="' + changedColor + '"]');
        if (changedPlayer) {
          changedPlayer.classList.add("is-mode-changed");
          setTimeout(() => changedPlayer.classList.remove("is-mode-changed"), 2600);
        }
        showGameNotice(actor + " switched from " + (previousKind === "genie" ? "Genie" : "Human") + " to " + (changedKind === "genie" ? "Genie" : "Human") + ".");
        if (changedId === onlineContext?.userId && changedKind === "human") {
          aiRunToken++;
          if (aiTimer) clearTimeout(aiTimer);
          aiTimer = null;
          aiThinking = false;
        }
      }
      if (restarted) {
        aiRunToken++;
        if (aiTimer) clearTimeout(aiTimer);
        aiTimer = null;
        aiThinking = false;
        showGameNotice("Game restarted for both players.");
      }
      onlineMatch = latest;
      game.reset();
      for (const move of (latest.move_history || [])) {
        if (!game.move(move.san)) break;
      }
      if (game.history().length !== Number(latest.ply || 0)) game.load(latest.fen);
      clearSelection();
      pendingPromotion = null;
      promotionEl.hidden = true;
      drawBoard();
      maybeRunOnlineGenieMove();
      advanceIfFinished();
      // Spectators stay attached to the room after a match ends. Follow the
      // next active match automatically once the owner completes the handover.
      if (isSpectatorView && latest.status !== "active" && !spectatorNextMatchTimer) {
        spectatorNextMatchTimer = setInterval(async () => {
          try {
            const nextMatch = await window.CamEraOnlineChess.findMatch(onlineContext.roomId);
            if (nextMatch?.id && nextMatch.id !== onlineMatch?.id) {
              clearInterval(spectatorNextMatchTimer);
              spectatorNextMatchTimer = null;
              await window.CamEraGames?.joinOnlineMatch?.(nextMatch.id);
            }
          } catch (error) {
            console.warn("Waiting for the next room match:", error);
          }
        }, 1500);
      }
    }
    function maybeRunOnlineGenieMove() {
      if (isOnlineGenieTurn() && !aiThinking && lastGenieAttemptPly !== Number(onlineMatch.ply || 0)) scheduleAiMove();
    }
    async function scheduleAiMove() {
      const localGenieTurn = versusGenie && game.turn() === aiColor;
      const onlineGenieTurn = isOnlineGenieTurn();
      if ((!localGenieTurn && !onlineGenieTurn) || isFinished() || aiThinking) return;
      const currentPly = Number(onlineMatch?.ply ?? game.history().length);
      if (onlineGenieTurn && lastGenieAttemptPly === currentPly) return;
      lastGenieAttemptPly = currentPly;
      const runToken = ++aiRunToken;
      aiThinking = true;
      const commentary = shell.querySelector("[data-genie-commentary]");
      const explanation = shell.querySelector("[data-genie-explanation]");
      const retry = shell.querySelector("[data-genie-retry]");
      if (commentary) commentary.hidden = false;
      if (explanation) explanation.textContent = "Genie is reviewing the board and legal moves…";
      if (retry) retry.hidden = true;
      statusEl.textContent = "Your Genie is thinking…";
      boardEl.querySelectorAll("button").forEach(button => { button.disabled = true; });
      aiTimer = setTimeout(async () => {
        try {
          const legalMoves = game.moves({ verbose: true });
          const request = window.CamEraChessGenie?.chooseMove;
          if (typeof request !== "function") throw new Error("Online Genie chess service is unavailable; switching to the built-in engine.");
          const answer = await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error("Genie chess service did not respond in time; switching to the built-in engine.")), 6500);
            Promise.resolve(request.call(window.CamEraChessGenie, {
              fen: game.fen(),
              turn: game.turn(),
              moveNumber: Math.floor(game.history().length / 2) + 1,
              history: game.history(),
              legalMoves
            })).then(value => { clearTimeout(timeout); resolve(value); }, error => { clearTimeout(timeout); reject(error); });
          });
          const choice = legalMoves.find(move => move.san === answer.san);
          if (onlineGenieTurn && (runToken !== aiRunToken || !isOnlineGenieTurn())) return;
          if (!choice) throw new Error("Genie's move was not in the legal move list. Please retry.");
          if (explanation) explanation.textContent = answer.explanation || "I chose this move to improve my position.";
          await finishMove(choice.from, choice.to, choice.promotion);
        } catch (error) {
          console.error("CAM ERA chess Genie:", error);
          // Keep Chess playable if the online Genie service is unavailable or out of credits.
          // This local search engine runs in the browser and does not call a paid AI API.
          try {
            const fallback = window.CamEraChessAI?.chooseMove(game.fen(), "normal");
            const fallbackMove = game.moves({ verbose: true }).find(move => move.san === fallback?.san);
            if (onlineGenieTurn && (runToken !== aiRunToken || !isOnlineGenieTurn())) return;
            if (!fallbackMove) throw error;
            if (explanation) explanation.textContent = "The online Genie service could not respond. The built-in chess engine has chosen a legal move so your game can continue. This fallback uses no AI API credits.";
            await finishMove(fallbackMove.from, fallbackMove.to, fallbackMove.promotion);
          } catch (fallbackError) {
            if (explanation) explanation.textContent = (fallbackError?.message || error?.message || "Genie could not respond.") + " You can ask Genie to try again.";
            if (retry) retry.hidden = false;
          }
        } finally {
          aiThinking = false;
          aiTimer = null;
          drawBoard();
          maybeRunOnlineGenieMove();
        }
      }, 120);
    }
    function showSpecialMoveNotice(move) {
      if (!move) return;
      if (move.san === "O-O") showGameNotice("Kingside castling — your king and rook moved together.");
      else if (move.san === "O-O-O") showGameNotice("Queenside castling — your king and rook moved together.");
      else if (move.flags?.includes("e")) showGameNotice("En passant capture!");
      else if (move.flags?.includes("p")) showGameNotice("Pawn promoted to " + (move.promotion || "queen") + "!");
      else if (move.captured) showGameNotice("Capture! " + move.san);
      else if (game.in_checkmate()) showGameNotice("Checkmate!");
      else if (game.in_check()) showGameNotice("Check!");
    }
    function choosePromotion(from, to) {
      pendingPromotion = { from, to };
      promotionOptions.replaceChildren();
      [["q","♕","Queen"],["r","♖","Rook"],["b","♗","Bishop"],["n","♘","Knight"]].forEach(([type,icon,label]) => {
        const button = document.createElement("button");
        button.type = "button"; button.textContent = icon; button.setAttribute("aria-label", label);
        button.addEventListener("click", () => finishMove(from, to, type));
        promotionOptions.append(button);
      });
      promotionEl.hidden = false;
    }
    function clickSquare(square) {
      if (isFinished()) { statusEl.textContent = currentStatus(); return; }
      if (pendingPromotion) return;
      if (aiThinking) { showGameNotice("Your Genie is thinking. The board will unlock when its move is complete."); return; }
      if (onlineSaving) { showGameNotice("Your move is being confirmed. Please wait a moment."); return; }
      if (versusComputer && game.turn() !== humanColor) {
        showGameNotice(versusGenie ? "Your Genie is playing this turn." : "The Chess opponent is thinking.");
        return;
      }
      if (online && !onlineMatch) {
        showGameNotice("The match has not started yet. Both players must choose a mode and the room host must tap Start.");
        return;
      }
      if (online && !isOnlineHumanTurn()) {
        if (!isOnlineParticipant) showGameNotice("You are watching this match. Only the two players can move.");
        else if (sideOwner(game.turn()) !== onlineContext?.userId) showGameNotice("It is " + (game.turn() === "w" ? "White" : "Black") + "'s turn. Wait for your opponent.");
        else if (sideKind(game.turn()) === "genie") showGameNotice("Your side is set to GENIE. Tap HUMAN above the board to take control.");
        else showGameNotice("Your move is syncing. Please wait a moment.");
        return;
      }
      if (selected) {
        const matching = legalTargets.filter(move => move.to === square);
        if (matching.length) {
          if (matching.some(move => move.flags.includes("p"))) choosePromotion(selected, square);
          else finishMove(selected, square);
          return;
        }
      }
      const piece = game.get(square);
      if (piece && piece.color === game.turn()) {
        selected = square;
        legalTargets = game.moves({ square, verbose: true });
        playChessSound("select");
      } else clearSelection();
      drawBoard();
    }
    shell.querySelector("[data-chess-back]").addEventListener("click", () => {
      if (aiTimer) clearTimeout(aiTimer);
      if (clockTimer) clearInterval(clockTimer);
      aiTimer = null; clockTimer = null; aiThinking = false;
      if (unsubscribeOnline) unsubscribeOnline();
      if (unsubscribeQueue) unsubscribeQueue();
      unsubscribeOnline = null; unsubscribeQueue = null;
      restoreStage();
    });
    shell.querySelector("[data-flip-board]").addEventListener("click", () => { flipped = !flipped; drawBoard(); });
    shell.querySelector("[data-copy-pgn]")?.addEventListener("click", async event => {
      const pgn = game.pgn({ max_width: 80, newline_char: "\n" });
      if (!pgn.trim()) {
        showGameNotice("Make at least one move before copying the game record.");
        return;
      }
      const button = event.currentTarget;
      button.disabled = true;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(pgn);
        } else {
          const field = document.createElement("textarea");
          field.value = pgn;
          field.setAttribute("readonly", "");
          field.style.position = "fixed";
          field.style.opacity = "0";
          document.body.append(field);
          field.select();
          const copied = document.execCommand("copy");
          field.remove();
          if (!copied) throw new Error("Clipboard access is unavailable on this device.");
        }
        showGameNotice("Game notation copied. You can paste and share it anywhere.");
        button.textContent = "Copied";
        setTimeout(() => { if (button.isConnected) button.textContent = "Copy PGN"; }, 1800);
      } catch (error) {
        showGameNotice(error?.message || "Could not copy the game notation.");
      } finally {
        button.disabled = game.history().length === 0;
      }
    });
    shell.querySelectorAll("[data-player-mode-choice]").forEach(button => {
      button.addEventListener("click", async () => {
        const nextKind = button.dataset.playerModeChoice === "genie" ? "genie" : "human";
        if (!online || modeChangeBusy || onlineSaving) return;
        const selfRoomPlayer = (Array.isArray(onlineContext?.players) ? onlineContext.players : [])
          .find(player => player?.userId === onlineContext?.userId);
        const choosingBeforeStart = !onlineMatch && Boolean(onlineContext?.roomId) && selfRoomPlayer?.memberRole !== "spectator";
        if (choosingBeforeStart) {
          const previousKind = selfRoomPlayer?.gamePlayerKind || "human";
          if (nextKind === previousKind) return;
          modeChangeBusy = true;
          drawMatchControls();
          try {
            await window.CamEraOnlineChess.chooseRoomRole(onlineContext.roomId, nextKind);
            const refreshed = await window.CamEraOnlineChess.getContext();
            onlineContext.players = refreshed.players || [];
            await refreshPendingSetup();
            showGameNotice("Your player is now set to " + (nextKind === "genie" ? "Genie" : "Human") + ".");
            drawBoard();
          } catch (error) {
            showGameNotice(error.message || "Your player choice could not be saved.");
          } finally {
            modeChangeBusy = false;
            drawBoard();
          }
          return;
        }
        if (!isOnlineParticipant || !onlineMatch || onlineMatch.status !== "active") return;
        const previousKind = sideKind(onlineColor);
        if (nextKind === previousKind) return;
        modeChangeBusy = true;
        drawMatchControls();
        try {
          if (nextKind === "genie") lastGenieAttemptPly = -1;
          if (nextKind === "human") {
            aiRunToken++;
            if (aiTimer) clearTimeout(aiTimer);
            aiTimer = null;
            aiThinking = false;
          }
          onlineMatch = await window.CamEraOnlineChess.setPlayerMode(onlineMatch.id, nextKind);
          showGameNotice("Your side changed from " + (previousKind === "genie" ? "Genie" : "Human") + " to " + (nextKind === "genie" ? "Genie" : "Human") + ".");
          drawBoard();
          if (nextKind === "genie") maybeRunOnlineGenieMove();
        } catch (error) {
          showGameNotice(error.message || "Your player mode could not be changed.");
        } finally {
          modeChangeBusy = false;
          drawBoard();
        }
      });
    });
    shell.querySelector("[data-genie-retry]")?.addEventListener("click", () => {
      const retry = shell.querySelector("[data-genie-retry]");
      if (retry) retry.hidden = true;
      lastGenieAttemptPly = -1;
      scheduleAiMove();
    });
    shell.querySelector("[data-sound-toggle]")?.addEventListener("click", event => {
      soundEnabled = !soundEnabled;
      const button = event.currentTarget;
      button.innerHTML = soundEnabled
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3Z"></path><path d="M16 9a5 5 0 0 1 0 6M19 5a10 10 0 0 1 0 14"></path></svg>'
        : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3Z"></path><path d="m16 9 5 6m0-6-5 6"></path></svg>';
      button.setAttribute("aria-pressed", soundEnabled ? "true" : "false");
      button.setAttribute("aria-label", soundEnabled ? "Mute chess sounds" : "Turn on chess sounds");
      button.title = soundEnabled ? "Mute chess sounds" : "Turn on chess sounds";
      if (soundEnabled) playChessSound("move");
    });
    shell.querySelector("[data-offer-draw]")?.addEventListener("click", async () => {
      if (!online || isFinished()) return;
      const button = shell.querySelector("[data-offer-draw]"); button.disabled = true;
      try {
        onlineMatch = onlineMatch.draw_offer_by && onlineMatch.draw_offer_by !== onlineContext.userId
          ? await window.CamEraOnlineChess.respondDraw(onlineMatch.id, true)
          : await window.CamEraOnlineChess.offerDraw(onlineMatch.id);
        drawBoard();
        await advanceIfFinished();
      } catch (error) { statusEl.textContent = error.message || "The draw action could not be completed."; drawBoard(); }
    });
    shell.querySelector("[data-decline-draw]")?.addEventListener("click", async () => {
      if (!online || isFinished()) return;
      try { onlineMatch = await window.CamEraOnlineChess.respondDraw(onlineMatch.id, false); drawBoard(); }
      catch (error) { statusEl.textContent = error.message || "The draw response could not be sent."; }
    });
    shell.querySelector("[data-claim-time]")?.addEventListener("click", async () => {
      if (!online || isFinished()) return;
      const button = shell.querySelector("[data-claim-time]"); button.disabled = true;
      try { onlineMatch = await window.CamEraOnlineChess.claimTimeout(onlineMatch.id); drawBoard(); await advanceIfFinished(); }
      catch (error) { button.disabled = false; statusEl.textContent = error.message || "A timeout could not be claimed."; drawBoard(); }
    });
    shell.querySelector("[data-resign]")?.addEventListener("click", async () => {
      if (!online || isFinished() || !window.confirm("Resign this chess match?")) return;
      const button = shell.querySelector("[data-resign]"); button.disabled = true;
      try { onlineMatch = await window.CamEraOnlineChess.resign(onlineMatch.id); drawBoard(); await advanceIfFinished(); }
      catch (error) { button.disabled = false; statusEl.textContent = error.message || "You could not resign."; }
    });
    shell.querySelector("[data-undo]").addEventListener("click", () => {
      if (online) return;
      if (aiTimer) clearTimeout(aiTimer);
      aiTimer = null; aiThinking = false;
      if (versusComputer) {
        if (game.turn() === humanColor) {
          game.undo();
          if (game.history().length) game.undo();
        } else game.undo();
        const commentary = shell.querySelector("[data-genie-commentary]");
        if (commentary) commentary.hidden = !versusGenie;
        const explanation = shell.querySelector("[data-genie-explanation]");
        if (explanation && versusGenie) explanation.textContent = "Your Genie is ready for the next move.";
        const retry = shell.querySelector("[data-genie-retry]");
        if (retry) retry.hidden = true;
      } else game.undo();
      clearSelection(); pendingPromotion = null; promotionEl.hidden = true; drawBoard();
    });
    shell.querySelector("[data-restart]").addEventListener("click", async () => {
      if (restartBusy || (online && (!onlineMatch || !isOnlineParticipant))) return;
      if (online && !window.confirm("Restart this game for both players?")) return;
      restartBusy = true;
      const restartButton = shell.querySelector("[data-restart]");
      if (restartButton) restartButton.disabled = true;
      aiRunToken++;
      if (aiTimer) clearTimeout(aiTimer);
      aiTimer = null;
      aiThinking = false;
      try {
        if (online) {
          onlineMatch = await window.CamEraOnlineChess.restartMatch(onlineMatch.id);
          showGameNotice("Game restarted for both players.");
        } else {
          game.reset();
          clockFlagged = null;
          localClocks = { w: timeControlSeconds * 1000, b: timeControlSeconds * 1000 };
          clockTickAt = Date.now();
          showGameNotice("Game restarted.");
        }
        clearSelection();
        pendingPromotion = null;
        promotionEl.hidden = true;
        lastGenieAttemptPly = -1;
        const commentary = shell.querySelector("[data-genie-commentary]");
        if (commentary) commentary.hidden = !versusGenie;
        const explanation = shell.querySelector("[data-genie-explanation]");
        if (explanation && versusGenie) explanation.textContent = "A new game. Your Genie is ready.";
        const retry = shell.querySelector("[data-genie-retry]");
        if (retry) retry.hidden = true;
        drawBoard();
        maybeRunOnlineGenieMove();
      } catch (error) {
        showGameNotice(error.message || "The game could not be restarted.");
      } finally {
        restartBusy = false;
        drawBoard();
      }
    });
    async function refreshPendingSetup() {
      if (!online || onlineMatch || !pendingPanel || !shell.isConnected || pendingSetupBusy) return;
      pendingSetupBusy = true;
      try {
        const latestContext = await window.CamEraOnlineChess.getContext();
        if (!latestContext?.roomId || latestContext.roomId !== onlineContext?.roomId) return;
        const match = await window.CamEraOnlineChess.findMatch(latestContext.roomId);
        const members = Array.isArray(latestContext.players) ? latestContext.players : [];
        onlineContext.players = members;
        const self = members.find(person => person.userId === latestContext.userId);
        // A spectator becoming an approved participant must prepare for the
        // next game, not be pulled back into the match they were watching.
        const isInThisMatch = Boolean(match?.id &&
          (match.player_white_id === latestContext.userId || match.player_black_id === latestContext.userId));
        if (isInThisMatch) {
          if (pendingSetupTimer) clearInterval(pendingSetupTimer);
          pendingSetupTimer = null;
          await window.CamEraGames?.joinOnlineMatch?.(match.id);
          return;
        }
        drawClockSettings(latestContext);
        const isCreator = latestContext.roomCreatorId === latestContext.userId;
        const opponents = members.filter(person => person.userId !== latestContext.userId && person.memberRole !== "spectator");
        if (self?.memberRole === "spectator") {
          pendingStatus.textContent = "You're watching. The Chess board will start when both players are ready.";
          pendingChoices.hidden = true;
          if (startMatchButton) startMatchButton.hidden = true;
          return;
        }
        if (isCreator && !opponents.length) {
          pendingStatus.textContent = "Your Chess board is ready. Invite one person to play.";
          pendingChoices.hidden = true;
          if (startMatchButton) startMatchButton.hidden = true;
          return;
        }
        if (opponents.length !== 1) {
          pendingStatus.textContent = "Invite one player to start this game.";
          pendingChoices.hidden = true;
          if (startMatchButton) startMatchButton.hidden = true;
          return;
        }
        pendingPanel.hidden = false;
        pendingChoices.hidden = false;
        const bothRolesReady = Boolean(self?.gamePlayerKind && opponents[0]?.gamePlayerKind);
        const bothClocksReady = Boolean(self?.gameClockSeconds && opponents[0]?.gameClockSeconds);
        const bothReady = bothRolesReady && bothClocksReady;
        pendingStatus.textContent = bothReady
          ? (isCreator ? "Both players are ready. Press Start to begin with your chosen times." : "Both clocks are set. Waiting for the room creator to start.")
          : !bothRolesReady
            ? (isCreator ? "Choose Human or Genie. Your invited player makes their choice too." : "Choose whether you or your Genie will play.")
            : (self?.gameClockSeconds ? "Your time is set. Waiting for the other player to set their own clock." : "Set your own clock above. Your opponent will set theirs separately.");
        if (startMatchButton) {
          startMatchButton.hidden = !isCreator || !bothReady;
          startMatchButton.disabled = !bothReady;
          startMatchButton.textContent = "Start Chess";
        }
        pendingChoices.querySelectorAll("button").forEach(button => {
          button.classList.toggle("is-selected", button.dataset.pendingKind === self?.gamePlayerKind);
        });

      } catch (error) {
        pendingStatus.textContent = error.message || "Waiting for the other player.";
      } finally {
        pendingSetupBusy = false;
      }
    }
    startMatchButton?.addEventListener("click", async () => {
      if (pendingSetupBusy || startMatchButton.hidden || !onlineContext?.roomId) return;
      pendingSetupBusy = true;
      startMatchButton.disabled = true;
      pendingStatus.textContent = "Starting Chess…";
      try {
        const latestContext = await window.CamEraOnlineChess.getContext();
        if (latestContext.roomCreatorId !== latestContext.userId) throw new Error("Only the room creator can start this match.");
        const players = (latestContext.players || []).filter(player => player.userId !== latestContext.userId && player.memberRole !== "spectator");
        const self = (latestContext.players || []).find(player => player.userId === latestContext.userId);
        if (players.length !== 1 || !self?.gamePlayerKind || !players[0]?.gamePlayerKind) {
          throw new Error("Both players must choose whether they or their Genie will play before starting.");
        }
        if (!self.gameClockSeconds || !players[0].gameClockSeconds) throw new Error("Both players must set their own clock before starting.");
        const created = await window.CamEraOnlineChess.createMatch(latestContext.roomId, {
          myKind: self.gamePlayerKind,
          opponentKind: players[0].gamePlayerKind,
          opponentUserId: players[0].userId,
          myColor: "white",
          incrementSeconds: 0
        });
        if (!created?.id) throw new Error("The Chess match could not be started.");
        if (pendingSetupTimer) clearInterval(pendingSetupTimer);
        pendingSetupTimer = null;
        await window.CamEraGames?.joinOnlineMatch?.(created.id);
      } catch (error) {
        pendingStatus.textContent = error.message || "Chess could not start. Please try again.";
        startMatchButton.disabled = false;
      } finally {
        pendingSetupBusy = false;
      }
    });
    shell.querySelectorAll("[data-clock-set]").forEach(button => {
      button.addEventListener("click", async () => {
        const color = button.dataset.clockSet;
        const input = shell.querySelector('[data-clock-minutes="' + color + '"]');
        const minutes = Number(input?.value);
        if (button.dataset.canSet !== "true") {
          showGameNotice("The " + (color === "w" ? "White" : "Black") + " player must set their own clock from their account.");
          return;
        }
        if (!online || !onlineContext?.roomId || !Number.isInteger(minutes) || minutes < 1 || minutes > 180) {
          showGameNotice("Enter a whole number from 1 to 180 minutes.");
          return;
        }
        clockSaveBusy[color] = true;
        drawClockSettings();
        try {
          await window.CamEraOnlineChess.chooseRoomClock(onlineContext.roomId, minutes);
          if (input) delete input.dataset.dirty;
          const refreshed = await window.CamEraOnlineChess.getContext();
          onlineContext.players = refreshed.players;
          drawClockSettings(refreshed);
          await refreshPendingSetup();
          showGameNotice((color === "w" ? "White" : "Black") + " clock set to " + minutes + " minutes.");
        } catch (error) {
          showGameNotice(error.message || "Your clock setting could not be saved.");
        } finally {
          clockSaveBusy[color] = false;
          drawClockSettings();
        }
      });
    });
    shell.querySelectorAll("[data-clock-minutes]").forEach(input => {
      input.addEventListener("input", () => { input.dataset.dirty = "true"; });
      input.addEventListener("focus", () => { input.dataset.dirty = "true"; });
    });
    drawClockSettings();
    pendingChoices?.querySelectorAll("[data-pending-kind]").forEach(button => {
      button.addEventListener("click", async () => {
        if (pendingSetupBusy || !onlineContext?.roomId) return;
        pendingSetupBusy = true;
        pendingChoices.querySelectorAll("button").forEach(item => item.disabled = true);
        try {
          await window.CamEraOnlineChess.chooseRoomRole(onlineContext.roomId, button.dataset.pendingKind);
          pendingStatus.textContent = "Choice saved. Checking player readiness…";
          await refreshPendingSetup();
        } catch (error) {
          pendingStatus.textContent = error.message || "Your choice could not be saved.";
        } finally {
          pendingSetupBusy = false;
          pendingChoices.querySelectorAll("button").forEach(item => item.disabled = false);
        }
      });
    });
    if (online && !onlineMatch) {
      pendingPanel.hidden = false;
      pendingStatus.textContent = "Chess board ready. Invite one player to begin.";
      pendingSetupTimer = setInterval(refreshPendingSetup, 1800);
      refreshPendingSetup();
    }
    showStage(shell, "Chess is on the shared board",
      online ? "Live two-account match · Moves sync through your shared room."
      : versusGenie ? "You are White · Your signed-in CAM ERA Genie is Black · Moves are checked by the chess rules engine."
      : versusAI ? "You are White · Local chess AI is Black · No external AI credits."
      : "Local two-player match.");
    activeGame = "chess";
    activeMatchId = onlineMatch?.id || null;
    window.CamEraSetGameChatRole?.(isOnlineParticipant);
    const isRoomHost = Boolean(online && onlineContext &&
      (onlineSetup?.roomOwnerLaunch === true || onlineContext.userId === onlineContext.roomCreatorId || onlineContext.userId === onlineMatch?.created_by));
    if (online && onlineContext && queuePanel) {
      // Queue requests are only for non-playing spectators watching an actual match.
      // A fresh board with no match is a creator/player setup, never a spectator queue.
      queuePanel.hidden = !(isRoomHost || (onlineMatch && !isOnlineParticipant));
      if (queueButton) {
        // A creator sees the request list, never the spectator request button.
        // Set this synchronously; do not wait for the first queue fetch to finish.
        queueButton.hidden = isRoomHost;
        queueButton.disabled = false;
        // Bind directly to the button property so the request action cannot be
        // lost behind duplicate/stale listeners when the shared chess stage is rebuilt.
        queueButton.onclick = async event => {
          event.preventDefault();
          event.stopPropagation();
          if (isRoomHost || queueBusy || queueButton.disabled) return;
          queueBusy = true;
          queueButton.disabled = true;
          queueButton.setAttribute("aria-busy", "true");
          queueButton.textContent = "Sending request…";
          queueStatus.textContent = "Sending your request to the room…";
          try {
            const existing = queueRows.find(row => row.user_id === onlineContext.userId);
            if (existing?.status === "called") {
              queueStatus.textContent = "Request approved. You will play after this match.";
              queueButton.textContent = "Approved for next game";
            } else if (existing) {
              await window.CamEraOnlineChess.leaveNextQueue(onlineMatch?.conversation_id || onlineContext.roomId);
              queueRows = queueRows.filter(row => row.user_id !== onlineContext.userId);
              queueStatus.textContent = "Your request has been withdrawn.";
              queueButton.textContent = "Request to play next";
            } else {
              const request = await window.CamEraOnlineChess.joinNextQueue(onlineMatch?.conversation_id || onlineContext.roomId);
              queueRows = [...queueRows.filter(row => row.user_id !== onlineContext.userId), {
                id: request.id,
                user_id: onlineContext.userId,
                status: request.status || "pending",
                requested_at: new Date().toISOString(),
                name: "You"
              }];
              queueStatus.textContent = "Request sent. Waiting for the room creator to accept, queue, or decline it.";
              queueButton.textContent = "Cancel request";
            }
            // Refresh the queue in the background; confirmation is already visible.
            void refreshNextQueue({ quiet: true });
          } catch (error) {
            queueStatus.textContent = error?.message || "Could not send your request. Please try again.";
            queueButton.textContent = "Request to play next";
          } finally {
            queueBusy = false;
            queueButton.removeAttribute("aria-busy");
            const approved = queueRows.some(row => row.user_id === onlineContext.userId && row.status === "called");
            queueButton.disabled = approved;
            if (!approved && queueRows.some(row => row.user_id === onlineContext.userId)) {
              queueButton.textContent = "Leave the queue";
            } else if (!approved) {
              queueButton.textContent = "Request to play next";
            }
          }
        };
      }
;
      refreshNextQueue();
      // Realtime delivery is not guaranteed on every client/network. Poll the
      // room queue as a fallback so accept/queue/deny decisions reach requesters.
      const queueDecisionPoll = setInterval(() => {
        if (shell.isConnected) void refreshNextQueue({ quiet: true });
      }, 1400);
      shell.addEventListener("cam-chess-cleanup", () => clearInterval(queueDecisionPoll), { once: true });
      if (isRoomHost && onlineMatch?.status && onlineMatch.status !== "active") advanceIfFinished();
      unsubscribeQueue = window.CamEraOnlineChess.subscribeNextQueue(onlineMatch?.conversation_id || onlineContext.roomId, async () => {
        await refreshNextQueue();
        if (isRoomHost && onlineMatch?.status !== "active") {
          advanceIfFinished();
          return;
        }
        if (isRoomHost || !shell.isConnected) return;
        const myRequest = queueRows.find(row => row.user_id === onlineContext.userId);
        if (myRequest?.status === "called" && !isOnlineParticipant) {
          await openAcceptedPlayerSetup();
        }
      });
    }
    if (matchWaitTimer) clearInterval(matchWaitTimer);
    matchWaitTimer = null; matchWaitRoomId = null; matchWaitChecking = false;
    library.hidden = true;
    library.setAttribute("aria-hidden", "true");
    workspace.classList.add("has-selected-mode", "games-mode", "chess-active");
    drawBoard();
    if (online && onlineMatch) {
      unsubscribeOnline = window.CamEraOnlineChess.subscribe(onlineMatch.id, applyRemoteMatch);
      maybeRunOnlineGenieMove();
    }
    if (versusGenie && game.turn() === aiColor) scheduleAiMove();
    clockTimer = setInterval(() => {
      if (!online && timeControlSeconds > 0 && !isFinished()) {
        const now = Date.now(), elapsed = Math.max(0, now - clockTickAt);
        clockTickAt = now;
        localClocks[game.turn()] = Math.max(0, localClocks[game.turn()] - elapsed);
        if (localClocks[game.turn()] <= 0) { clockFlagged = game.turn(); drawBoard(); }
      }
      drawClocks();
      drawMatchControls();
    }, 250);
  }

  // Keep the game shelf below the shared display. The existing Genie conversation,
  // room chat, invite controls and composer are not replaced by this module.
  const status = library.querySelector(".game-library-status");
  if (status) status.textContent = "Choose a game to display it on the shared board.";
  async function joinOnlineMatch(matchId) {
    if (!matchId || activeMatchId === matchId || joiningMatchId === matchId) return;
    if (spectatorNextMatchTimer) clearInterval(spectatorNextMatchTimer);
    spectatorNextMatchTimer = null;
    if (matchWaitTimer) clearInterval(matchWaitTimer);
    if (pendingSetupTimer) clearInterval(pendingSetupTimer);
    pendingSetupTimer = null;
    matchWaitTimer = null;
    if (!window.CamEraOnlineChess?.getContext || !window.CamEraOnlineChess?.loadMatch) throw new Error("Online Chess is still loading.");
    joiningMatchId = matchId;
    try {
      const context = await window.CamEraOnlineChess.getContext();
      const match = await window.CamEraOnlineChess.loadMatch(matchId);
      if (!context?.userId || !context?.roomId || match.conversation_id !== context.roomId) return;
      const whiteIsMe = match.player_white_id === context.userId;
      const blackIsMe = match.player_black_id === context.userId;
      const self = (context.players || []).find(player => player.userId === context.userId);
      const isSpectator = !whiteIsMe && !blackIsMe && self?.memberRole === "spectator";
      if (!whiteIsMe && !blackIsMe && !isSpectator) return;
      if ((whiteIsMe || blackIsMe) && !self?.gamePlayerKind) {
        // Keep the room's Chess board open while this player chooses Human or Genie.
        if (activeGame !== "chess" || activeMatchId) {
          return await startChess("online-human-human", "normal", { context, match: null }, { myColor: whiteIsMe ? "white" : "black" });
        }
        return;
      }
      const myKind = isSpectator ? "human" : (whiteIsMe ? match.player_white_kind : match.player_black_kind) === "genie" ? "genie" : "human";
      const opponentKind = (whiteIsMe ? match.player_black_kind : match.player_white_kind) === "genie" ? "genie" : "human";
      const mode = isSpectator ? "online-spectator" : "online-" + myKind + "-" + opponentKind;
      const myColor = whiteIsMe ? "white" : blackIsMe ? "black" : "white";
      return await startChess(mode, "normal", { context, match }, { myColor });
    } finally { if (joiningMatchId === matchId) joiningMatchId = null; }
  }
  async function openRoomChess() {
    if (typeof window.Chess !== "function") throw new Error("Chess is still loading. Please refresh the room.");
    if (!window.CamEraOnlineChess?.getContext) throw new Error("Online Chess is still loading.");
    const context = await window.CamEraOnlineChess.getContext();
    if (!context?.roomId || !context?.userId) throw new Error("The game room could not be opened.");
    const match = await window.CamEraOnlineChess.findMatch(context.roomId);
    if (match?.id) return joinOnlineMatch(match.id);
    const self = (context.players || []).find(player => player.userId === context.userId);
    // The creator owns the room and must always enter the creator/setup view.
    // A stale spectator role must never turn the creator into a queued guest.
    const isCreator = context.userId === context.roomCreatorId;
    const mode = !isCreator && self?.memberRole === "spectator" ? "online-spectator" : "online-human-human";
    return startChess(mode, "normal", { context, match: null, roomOwnerLaunch: isCreator }, {
      myColor: "random", timeControlSeconds: 600, incrementSeconds: 0
    });
  }
  async function waitForOnlineMatch() {
    if (activeGame === "chess" || activeGame === "chess-waiting") return;
    return openRoomChess();
  }

  window.CamEraGames = {
    openChess: openChessSetup,
    openRoomChess,
    waitForOnlineMatch,
    joinOnlineMatch,
    get activeGame() { return activeGame; },
    closeGame: restoreStage
  };
})();
