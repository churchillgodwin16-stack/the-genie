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
  let selectedMode = "local-human";
  const glyphs = {
    wk:"♔", wq:"♕", wr:"♖", wb:"♗", wn:"♘", wp:"♙",
    bk:"♚", bq:"♛", br:"♜", bb:"♝", bn:"♞", bp:"♟︎"
  };

  function setGamesArea() {
    workspace.classList.add("has-selected-mode", "games-mode");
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
    workspace.classList.remove("games-mode", "chess-active");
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
    if (matchWaitTimer) clearInterval(matchWaitTimer);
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

  const chessCard = library.querySelector('[data-open-game="chess"]');
  chessCard?.addEventListener("click", openChessSetup);

  function openChessSetup(initialMode = "local-human") {
    if (typeof window.Chess !== "function") {
      showLibraryMessage("Chess is loading. Check your internet connection and try again.");
      return;
    }
    const panel = document.createElement("section");
    library.hidden = true;
    library.setAttribute("aria-hidden", "true");
    workspace.classList.add("has-selected-mode", "games-mode", "chess-active");
    panel.className = "cam-game-lobby";
    panel.setAttribute("aria-label", "Chess match setup");
    panel.innerHTML = `
      <div class="cam-game-lobby-top">
        <button type="button" class="cam-game-back" data-game-back>← Games</button>
        <span class="cam-game-kicker">MATCH SETUP</span>
      </div>
      <div class="cam-game-lobby-title"><span class="cam-game-piece">♟</span><h2>Chess</h2><p>Choose who will play this match.</p></div>
      <div class="cam-game-mode-list" role="group" aria-label="Choose the two chess players">
        <button type="button" class="cam-game-mode is-selected" data-game-mode="local-human" aria-pressed="true">
          <span class="cam-game-mode-icon">♙♟</span><span><strong>Two people · Same device</strong><small>Two real people take turns on this board.</small></span><span class="cam-game-mode-state">Ready</span>
        </button>
        <button type="button" class="cam-game-mode" data-game-mode="human-genie" aria-pressed="false">
          <span class="cam-game-mode-icon">♙✦</span><span><strong>You versus your Genie</strong><small>One person plays; their Genie takes the other side.</small></span><span class="cam-game-mode-state">Ready</span>
        </button>
        <button type="button" class="cam-game-mode" data-game-mode="online-human-human" aria-pressed="false">
          <span class="cam-game-mode-icon">♙♟</span><span><strong>Human versus Human · Online</strong><small>Play on separate devices. Your accepted room invite is selected automatically.</small></span><span class="cam-game-mode-state">Online</span>
        </button>
        <button type="button" class="cam-game-mode" data-game-mode="online-human-genie" aria-pressed="false">
          <span class="cam-game-mode-icon">♙✦</span><span><strong>Human versus Genie</strong><small>You play; the other person's Genie plays.</small></span><span class="cam-game-mode-state">Online</span>
        </button>
        <button type="button" class="cam-game-mode" data-game-mode="online-genie-human" aria-pressed="false">
          <span class="cam-game-mode-icon">✦♟</span><span><strong>Genie versus Human</strong><small>Your Genie plays; the other person plays.</small></span><span class="cam-game-mode-state">Online</span>
        </button>
        <button type="button" class="cam-game-mode" data-game-mode="online-genie-genie" aria-pressed="false">
          <span class="cam-game-mode-icon">✦✦</span><span><strong>Genie versus Genie</strong><small>Each person's Genie plays for its owner.</small></span><span class="cam-game-mode-state">Online</span>
        </button>
      </div>
      <div class="cam-game-time-settings">
        <label>Clock <select data-chess-time><option value="0">No clock</option><option value="60">1 minute</option><option value="180">3 minutes</option><option value="300">5 minutes</option><option value="600" selected>10 minutes</option><option value="900">15 minutes</option><option value="1800">30 minutes</option></select></label>
        <label>Increment <select data-chess-increment><option value="0" selected>+0 seconds</option><option value="1">+1 second</option><option value="2">+2 seconds</option><option value="3">+3 seconds</option><option value="5">+5 seconds</option><option value="10">+10 seconds</option></select></label>
        <label>Your colour <select data-chess-color><option value="random" selected>Random</option><option value="white">White</option><option value="black">Black</option></select></label>
      </div>
      <section class="cam-game-online-finder" data-online-finder hidden>
        <strong>Choose your opponent</strong>
        <p>If you already invited someone to this room, their account appears below automatically after they accept. You do not need to search for them again. Search is only for inviting a new person.</p>
        <label class="cam-chess-room-opponent">Opponent in this room
          <select data-chess-room-opponent><option value="">Loading room players…</option></select>
          <button type="button" data-refresh-room-players>Refresh players</button>
        </label>
        <input type="search" data-chess-player-search placeholder="Search any username or GENIE-12345678" autocomplete="off">
        <div class="cam-chess-player-results" data-chess-player-results></div>
        <small data-chess-invite-status aria-live="polite"></small>
      </section>
      <div class="cam-game-lobby-note" data-game-note>Choose the two sides. Online matches require two signed-in accounts in the same chess room.</div>
      <button type="button" class="cam-game-start" data-start-chess>Start chess match <span>→</span></button>
    `;
    panel.querySelector("[data-game-back]").addEventListener("click", restoreStage);
    const onlineFinder = panel.querySelector("[data-online-finder]");
    const playerSearch = panel.querySelector("[data-chess-player-search]");
    const playerResults = panel.querySelector("[data-chess-player-results]");
    const inviteStatus = panel.querySelector("[data-chess-invite-status]");
    const roomOpponentSelect = panel.querySelector("[data-chess-room-opponent]");
    const refreshRoomPlayersButton = panel.querySelector("[data-refresh-room-players]");
    let searchTimer = null;
    async function refreshRoomPlayers() {
      if (!roomOpponentSelect) return;
      roomOpponentSelect.replaceChildren();
      const loading = document.createElement("option"); loading.value = ""; loading.textContent = "Loading room players…"; roomOpponentSelect.append(loading);
      try {
        if (!window.CamEraOnlineChess?.getContext) throw new Error("Online Chess is still loading. Refresh and try again.");
        const context = await window.CamEraOnlineChess.getContext();
        if (!context?.userId || !context?.roomId) throw new Error("Open the room invitation you accepted, then try Chess again.");
        const roomPlayers = Array.isArray(context.players) ? context.players : [];
        const opponents = roomPlayers.filter(player => player?.userId && player.userId !== context.userId);
        roomOpponentSelect.replaceChildren();
        if (!opponents.length) {
          const waiting = document.createElement("option"); waiting.value = ""; waiting.textContent = "Waiting for another person to join"; roomOpponentSelect.append(waiting);
          if (playerSearch) playerSearch.hidden = false;
          if (playerResults) playerResults.hidden = false;
          if (inviteStatus) inviteStatus.textContent = "Invite someone or wait for your room invitation to be accepted.";
          return;
        }
        opponents.forEach(player => {
          const option = document.createElement("option"); option.value = player.userId; option.textContent = player.name; roomOpponentSelect.append(option);
        });
        if (opponents.length === 1) roomOpponentSelect.value = opponents[0].userId;
        if (playerSearch) playerSearch.hidden = opponents.length > 0;
        if (playerResults) playerResults.hidden = opponents.length > 0;
        if (inviteStatus) inviteStatus.textContent = opponents.length === 1 ? opponents[0].name + " is already in this room and ready to play. No second search is needed." : opponents.length + " possible opponents in this room. Choose one from the list.";
      } catch (error) {
        roomOpponentSelect.replaceChildren();
        const waiting = document.createElement("option"); waiting.value = ""; waiting.textContent = "Open a shared room first"; roomOpponentSelect.append(waiting);
        if (inviteStatus) inviteStatus.textContent = error.message || "Room players could not load.";
      }
    }
    refreshRoomPlayersButton?.addEventListener("click", refreshRoomPlayers);
    panel.querySelectorAll("[data-game-mode]:not(:disabled)").forEach(button => {
      button.addEventListener("click", () => {
        selectedMode = button.dataset.gameMode;
        panel.querySelectorAll("[data-game-mode]").forEach(item => {
          const active = item === button;
          item.classList.toggle("is-selected", active);
          item.setAttribute("aria-pressed", active ? "true" : "false");
        });
        onlineFinder.hidden = !selectedMode.startsWith("online-");
        if (selectedMode.startsWith("online-")) refreshRoomPlayers();
        const note = panel.querySelector("[data-game-note]");
        if (note) {
          const notes = {
            "local-human":"Two real people share this device and take turns.",
            "human-genie":"You play one colour. Your signed-in Genie plays the other and explains its moves.",
            "online-human-human":"Both people accept the room invitation. The inviter starts the match; moves sync live between devices.",
            "online-human-genie":"You play as a human. The invited opponent's Genie makes the other side's moves. The inviter starts the match.",
            "online-genie-human":"Your Genie plays your side. The invited person controls the other side. The inviter starts the match.",
            "online-genie-genie":"Each owner's signed-in Genie plays its own side. The inviter starts after both accounts join."
          };
          note.textContent = notes[selectedMode] || "Choose the two players for this match.";
        }
      });
    });
    selectedMode = initialMode;
    const initialModeButton = panel.querySelector('[data-game-mode="' + selectedMode + '"]') || panel.querySelector('[data-game-mode="local-human"]');
    initialModeButton?.click();
    playerSearch?.addEventListener("input", () => {
      if (searchTimer) clearTimeout(searchTimer);
      const query = playerSearch.value.trim();
      if (query.length < 2) { playerResults.replaceChildren(); if (inviteStatus) inviteStatus.textContent = "Enter at least two characters to find a player."; return; }
      if (inviteStatus) inviteStatus.textContent = "Searching CAM ERA members…";
      searchTimer = setTimeout(async () => {
        try {
          const people = await window.CamEraOnlineChess.searchPlayers(query);
          playerResults.replaceChildren();
          if (!people.length) { if (inviteStatus) inviteStatus.textContent = "No matching CAM ERA member found."; return; }
          people.forEach(person => {
            const row = document.createElement("div"); row.className = "cam-chess-player-result";
            const identity = document.createElement("span");
            const name = document.createElement("strong"); name.textContent = person.username ? "@"+person.username : (person.genie_id || "CAM ERA player");
            const id = document.createElement("small"); id.textContent = person.genie_id || "CAM ERA member";
            identity.append(name,id);
            const invite = document.createElement("button"); invite.type = "button"; invite.textContent = "Invite";
            invite.addEventListener("click", async () => {
              invite.disabled = true; invite.textContent = "Sending…";
              try {
                const result = await window.CamEraOnlineChess.invitePlayer(person.user_id, selectedMode);
                if (inviteStatus) inviteStatus.textContent = "Chess invitation sent to "+result.name+". Waiting for them to accept and join.";
                if (playerSearch) playerSearch.value = "";
                playerResults.replaceChildren();
              } catch (error) {
                invite.disabled = false; invite.textContent = "Invite";
                if (inviteStatus) inviteStatus.textContent = error.message || "The invitation could not be sent.";
              }
            });
            row.append(identity,invite); playerResults.append(row);
          });
          if (inviteStatus) inviteStatus.textContent = "Found "+people.length+" CAM ERA member"+(people.length===1?"":"s")+".";
        } catch (error) { if (inviteStatus) inviteStatus.textContent = error.message || "Player search is unavailable."; }
      }, 280);
    });
    panel.querySelector("[data-start-chess]").addEventListener("click", async event => {
      const button = event.currentTarget;
      button.disabled = true;
      button.textContent = "Preparing match…";
      const config = {
        myKind: selectedMode === "online-genie-human" || selectedMode === "online-genie-genie" ? "genie" : "human",
        opponentKind: selectedMode === "online-human-genie" || selectedMode === "online-genie-genie" ? "genie" : "human",
        opponentUserId: roomOpponentSelect?.value || null,
        myColor: panel.querySelector("[data-chess-color]")?.value || "random",
        timeControlSeconds: Number(panel.querySelector("[data-chess-time]")?.value || 600),
        incrementSeconds: Number(panel.querySelector("[data-chess-increment]")?.value || 0)
      };
      try { await startChess(selectedMode, "normal", null, config); }
      catch (error) { const note=panel.querySelector("[data-game-note]"); if(note)note.textContent=error.message||"The chess match could not start."; }
      finally { button.disabled = false; button.innerHTML = 'Start chess match <span>→</span>'; }
    });
    showStage(panel, "Chess match setup", "Choose the players before starting.");
    activeGame = "chess-setup";
  }

  async function startChess(mode, difficulty, onlineSetup = null, matchConfig = {}) {
    if (typeof window.Chess !== "function") return;
    if (mode.startsWith("online-") && !onlineSetup) {
      if (!window.CamEraOnlineChess) throw new Error("Online Chess is still loading. Refresh and try again.");
      const context = await window.CamEraOnlineChess.getContext();
      if (!context?.userId || !context?.roomId) throw new Error("Open the room invitation you accepted, then try Chess again.");
      const roomPlayers = Array.isArray(context.players) ? context.players : [];
      if (roomPlayers.length < 2) throw new Error("Waiting for the other person to accept the room invitation and join this room.");
      if (roomPlayers.length === 2) matchConfig = { ...matchConfig, opponentUserId: roomPlayers.find(player => player.userId !== context.userId)?.userId || null };
      if (roomPlayers.length > 2 && !matchConfig.opponentUserId) throw new Error("Choose one opponent from the people already in this room.");
      if (matchConfig.opponentUserId && !roomPlayers.some(player => player.userId === matchConfig.opponentUserId)) throw new Error("That opponent is not a member of this room. Refresh the room members and try again.");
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
    shell.className = "cam-chess-game";
    shell.setAttribute("aria-label", "Playable chess game");
    shell.innerHTML = `
      <div class="cam-chess-top">
        <button type="button" class="cam-game-back" data-chess-back>← Games</button>
        <div><span class="cam-game-kicker">CAM ERA GAMES</span><strong>Chess</strong></div>
        <button type="button" class="cam-chess-flip" data-flip-board aria-label="Flip board">⇅</button>
      </div>
      <div class="cam-chess-status" data-chess-status aria-live="polite">White to move</div>
      <section class="cam-chess-genie-commentary" data-genie-commentary hidden aria-live="polite">
        <div><strong data-genie-title>Genie's move</strong><p data-genie-explanation>Genie is studying the position.</p></div>
        <button type="button" data-genie-retry hidden>Ask Genie again</button>
      </section>
      <div class="cam-chess-clock-row">
        <div class="cam-chess-clock" data-clock-panel="b"><span>BLACK</span><strong data-clock="b">10:00</strong></div>
        <div class="cam-chess-clock" data-clock-panel="w"><span>WHITE</span><strong data-clock="w">10:00</strong></div>
        <button type="button" data-sound-toggle aria-pressed="true">Sound on</button>
      </div>
      <div class="cam-chess-main">
        <div class="cam-chess-board-wrap"><div class="cam-chess-board" data-chess-board role="group" aria-label="Interactive chessboard"></div>
          <div class="cam-chess-promotion" data-promotion hidden><div class="cam-chess-promotion-card"><strong>Choose promotion</strong><div class="cam-chess-promotion-options"></div></div></div>
        </div>
        <aside class="cam-chess-side">
          <div class="cam-chess-players">
            <div class="cam-chess-player is-active" data-player="b"><span class="cam-chess-player-piece">♚</span><span><strong>Black</strong><small>Player 2</small></span></div>
            <div class="cam-chess-player" data-player="w"><span class="cam-chess-player-piece">♔</span><span><strong>White</strong><small>Player 1</small></span></div>
          </div>
          <div class="cam-chess-captures" data-captures><strong>Captured pieces</strong><div data-captured="w">White: —</div><div data-captured="b">Black: —</div><small data-material-score>Material even</small></div>
          <div class="cam-chess-history"><strong>Move history</strong><ol data-chess-history><li>Game started</li></ol></div>
          <div class="cam-chess-controls">
            <button type="button" data-undo>Undo move</button>
            <button type="button" data-offer-draw>Offer draw</button>
            <button type="button" data-decline-draw hidden>Decline draw</button>
            <button type="button" data-claim-time hidden>Claim win on time</button>
            <button type="button" data-resign>Resign</button>
            <button type="button" data-restart>New game</button>
          </div>
        </aside>
      </div>
      <p class="cam-chess-footnote">Legal moves, castling, en passant and promotion are enforced by the chess rules engine. Select a piece, then a highlighted square.</p>
    `;
    const boardEl = shell.querySelector("[data-chess-board]");
    const statusEl = shell.querySelector("[data-chess-status]");
    const historyEl = shell.querySelector("[data-chess-history]");
    const promotionEl = shell.querySelector("[data-promotion]");
    const promotionOptions = shell.querySelector(".cam-chess-promotion-options");
    let selected = null;
    let legalTargets = [];
    let flipped = false;
    let pendingPromotion = null;
    let aiTimer = null;
    let aiThinking = false;
    let onlineSaving = false;
    let unsubscribeOnline = null;
    let clockTimer = null;
    let clockTickAt = Date.now();
    let clockFlagged = null;
    let localClocks = { w: timeControlSeconds * 1000, b: timeControlSeconds * 1000 };
    let lastGenieAttemptPly = -1;
    let lastSoundPly = -1;
    let soundEnabled = true;
    let audioContext = null;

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
    function isFinished() {
      return game.game_over() || Boolean(clockFlagged) || (online && onlineMatch && onlineMatch.status !== "active");
    }
    function currentStatus() {
      if (aiThinking) return "Genie is thinking through the position…";
      if (onlineSaving) return "Confirming your move…";
      if (online && onlineMatch?.status === "draw") return "Draw agreed — the match is over.";
      if (online && onlineMatch?.status === "completed" && onlineMatch.result) return "Match finished · " + onlineMatch.result + (onlineMatch.result === "1-0" ? " White wins." : onlineMatch.result === "0-1" ? " Black wins." : "");
      if (online && !isOnlineParticipant) return "You are watching this match. Only the two selected players can make moves or match decisions.";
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
        const settings = { move:[520,0.055], capture:[300,0.11], check:[740,0.15], mate:[880,0.22] }[kind] || [520,0.06];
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
    function drawMatchControls() {
      const undo = shell.querySelector("[data-undo]");
      const restart = shell.querySelector("[data-restart]");
      const offer = shell.querySelector("[data-offer-draw]");
      const decline = shell.querySelector("[data-decline-draw]");
      const resign = shell.querySelector("[data-resign]");
      if (undo) undo.disabled = online || game.history().length === 0;
      if (restart) {
        const canStartRematch = online && onlineMatch?.created_by === onlineContext?.userId;
        restart.disabled = online && (!isFinished() || !canStartRematch);
        restart.textContent = online ? (isFinished() ? (canStartRematch ? "New match" : "Waiting for rematch") : "Match in progress") : "New game";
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
    }
    function drawBoard() {
      const matrix = game.board();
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
        button.disabled = (online && (!isOnlineHumanTurn() || onlineSaving || aiThinking || isFinished())) ||
          (versusComputer && (aiThinking || game.turn() !== humanColor || isFinished())) || (!online && !versusComputer && isFinished());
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
        button.addEventListener("click", () => clickSquare(square));
        boardEl.append(button);
      }));
      statusEl.textContent = currentStatus();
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
      playChessSound(game.in_checkmate() ? "mate" : game.in_check() ? "check" : result.captured ? "capture" : "move");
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
          try { await restoreConfirmedPosition(); }
          catch (restoreError) { console.warn("Online Chess recovery:", restoreError); }
          statusEl.textContent = error.message || "Your move could not be synchronised. Please try again.";
        } finally {
          onlineSaving = false;
          drawBoard();
          maybeRunOnlineGenieMove();
        }
        return;
      }
      drawBoard();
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
    function applyRemoteMatch(latest) {
      if (!online || !latest) return;
      if (Number(latest.ply || 0) < Number(onlineMatch.ply || 0)) return;
      if (Number(latest.ply || 0) === Number(onlineMatch.ply || 0) && latest.updated_at === onlineMatch.updated_at) return;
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
      if (isFinished() || pendingPromotion || aiThinking || onlineSaving ||
          (versusComputer && game.turn() !== humanColor) || (online && !isOnlineHumanTurn())) return;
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
      } else clearSelection();
      drawBoard();
    }
    shell.querySelector("[data-chess-back]").addEventListener("click", () => {
      if (aiTimer) clearTimeout(aiTimer);
      if (clockTimer) clearInterval(clockTimer);
      aiTimer = null; clockTimer = null; aiThinking = false;
      if (unsubscribeOnline) unsubscribeOnline();
      unsubscribeOnline = null;
      restoreStage();
    });
    shell.querySelector("[data-flip-board]").addEventListener("click", () => { flipped = !flipped; drawBoard(); });
    shell.querySelector("[data-genie-retry]")?.addEventListener("click", () => {
      const retry = shell.querySelector("[data-genie-retry]");
      if (retry) retry.hidden = true;
      lastGenieAttemptPly = -1;
      scheduleAiMove();
    });
    shell.querySelector("[data-sound-toggle]")?.addEventListener("click", event => {
      soundEnabled = !soundEnabled;
      event.currentTarget.textContent = soundEnabled ? "Sound on" : "Sound off";
      event.currentTarget.setAttribute("aria-pressed", soundEnabled ? "true" : "false");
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
      try { onlineMatch = await window.CamEraOnlineChess.claimTimeout(onlineMatch.id); drawBoard(); }
      catch (error) { button.disabled = false; statusEl.textContent = error.message || "A timeout could not be claimed."; drawBoard(); }
    });
    shell.querySelector("[data-resign]")?.addEventListener("click", async () => {
      if (!online || isFinished() || !window.confirm("Resign this chess match?")) return;
      const button = shell.querySelector("[data-resign]"); button.disabled = true;
      try { onlineMatch = await window.CamEraOnlineChess.resign(onlineMatch.id); drawBoard(); }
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
      if (online) {
        if (!isFinished()) return;
        if (unsubscribeOnline) { unsubscribeOnline(); unsubscribeOnline = null; }
        try { await startChess(mode, difficulty, null, matchConfig); }
        catch (error) { statusEl.textContent = error.message || "A new match could not start."; }
        return;
      }
      if (aiTimer) clearTimeout(aiTimer);
      aiTimer = null; aiThinking = false;
      game.reset(); clearSelection(); pendingPromotion = null; promotionEl.hidden = true;
      clockFlagged = null; localClocks = { w: timeControlSeconds * 1000, b: timeControlSeconds * 1000 }; clockTickAt = Date.now();
      const commentary = shell.querySelector("[data-genie-commentary]");
      if (commentary) commentary.hidden = !versusGenie;
      const explanation = shell.querySelector("[data-genie-explanation]");
      if (explanation && versusGenie) explanation.textContent = "A new match. Your Genie is ready.";
      const retry = shell.querySelector("[data-genie-retry]");
      if (retry) retry.hidden = true;
      drawBoard();
    });
    showStage(shell, "Chess is on the shared board",
      online ? "Live two-account match · Moves sync through your shared room."
      : versusGenie ? "You are White · Your signed-in CAM ERA Genie is Black · Moves are checked by the chess rules engine."
      : versusAI ? "You are White · Local chess AI is Black · No external AI credits."
      : "Local two-player match.");
    activeGame = "chess";
    activeMatchId = onlineMatch?.id || null;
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
    if (!matchId || activeMatchId === matchId || activeGame === "chess" || joiningMatchId === matchId) return;
    if (!window.CamEraOnlineChess?.getContext || !window.CamEraOnlineChess?.loadMatch) throw new Error("Online Chess is still loading.");
    joiningMatchId = matchId;
    try {
      const context = await window.CamEraOnlineChess.getContext();
      const match = await window.CamEraOnlineChess.loadMatch(matchId);
      if (!context?.userId || !context?.roomId || match.conversation_id !== context.roomId) return;
      const whiteIsMe = match.player_white_id === context.userId;
      const blackIsMe = match.player_black_id === context.userId;
      if (!whiteIsMe && !blackIsMe) return;
      const myKind = (whiteIsMe ? match.player_white_kind : match.player_black_kind) === "genie" ? "genie" : "human";
      const opponentKind = (whiteIsMe ? match.player_black_kind : match.player_white_kind) === "genie" ? "genie" : "human";
      const mode = "online-" + myKind + "-" + opponentKind;
      const myColor = whiteIsMe ? "white" : "black";
      return await startChess(mode, "normal", { context, match }, { myColor });
    } finally { if (joiningMatchId === matchId) joiningMatchId = null; }
  }
  async function waitForOnlineMatch() {
    if (activeGame === "chess") return;
    if (!window.CamEraOnlineChess?.getContext) throw new Error("Online Chess is still loading.");
    if (matchWaitTimer) clearInterval(matchWaitTimer);
    const waiting = document.createElement("section");
    waiting.className = "cam-game-waiting";
    waiting.setAttribute("role", "status");
    waiting.innerHTML = '<span class="cam-game-waiting-piece">♟</span><strong>Chess room ready</strong><p>Your invitation has been accepted. The person who invited you is preparing the match.</p><span class="cam-game-waiting-pulse">Waiting for the game to start…</span>';
    showStage(waiting, "Chess", "Waiting for the room owner to start the match.");
    activeGame = "chess-waiting";
    const check = async () => {
      if (matchWaitChecking || activeGame !== "chess-waiting") return;
      matchWaitChecking = true;
      try {
        const context = await window.CamEraOnlineChess.getContext();
        if (!context?.roomId) return;
        matchWaitRoomId = context.roomId;
        const match = await window.CamEraOnlineChess.findMatch(context.roomId);
        if (match?.id) await joinOnlineMatch(match.id);
      } catch (error) { console.warn("Waiting for Chess match:", error); }
      finally { matchWaitChecking = false; }
    };
    await check();
    if (activeGame === "chess-waiting") matchWaitTimer = setInterval(check, 2200);
  }
  window.CamEraGames = {
    openChess: openChessSetup,
    waitForOnlineMatch,
    joinOnlineMatch,
    get activeGame() { return activeGame; },
    closeGame: restoreStage
  };
})();
