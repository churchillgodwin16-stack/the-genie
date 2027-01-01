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
  }
  function setMediaArea() {
    workspace.classList.remove("games-mode");
    library.hidden = true;
    library.setAttribute("aria-hidden", "true");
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
    if (!savedStage) return;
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

  function openChessSetup() {
    if (typeof window.Chess !== "function") {
      showLibraryMessage("Chess is loading. Check your internet connection and try again.");
      return;
    }
    const panel = document.createElement("section");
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
          <span class="cam-game-mode-icon">♙♟</span><span><strong>Human versus Human</strong><small>Two real people, each on their own device.</small></span><span class="cam-game-mode-state">Online</span>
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
        <strong>Find an opponent</strong>
        <p>Search any CAM ERA member by username or Genie ID, then send a chess invitation. They can accept it from Join a room.</p>
        <input type="search" data-chess-player-search placeholder="Search username or GENIE-12345678" autocomplete="off">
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
    let searchTimer = null;
    panel.querySelectorAll("[data-game-mode]:not(:disabled)").forEach(button => {
      button.addEventListener("click", () => {
        selectedMode = button.dataset.gameMode;
        panel.querySelectorAll("[data-game-mode]").forEach(item => {
          const active = item === button;
          item.classList.toggle("is-selected", active);
          item.setAttribute("aria-pressed", active ? "true" : "false");
        });
        onlineFinder.hidden = !selectedMode.startsWith("online-");
        const note = panel.querySelector("[data-game-note]");
        if (note) {
          const notes = {
            "local-human":"Two real people share this device and take turns.",
            "human-genie":"You play one colour. Your signed-in Genie plays the other and explains its moves.",
            "online-human-human":"Both people must accept the chess room invitation. The match then syncs live between their devices.",
            "online-human-genie":"You play as a human. The invited opponent's Genie makes the other side's moves.",
            "online-genie-human":"Your Genie plays your side. The invited person controls the other side.",
            "online-genie-genie":"Both accounts must be in the room. Each owner's signed-in Genie plays its own side."
          };
          note.textContent = notes[selectedMode] || "Choose the two players for this match.";
        }
      });
    });
    selectedMode = "local-human";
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
                const result = await window.CamEraOnlineChess.invitePlayer(person.user_id);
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
        myColor: panel.querySelector("[data-chess-color]")?.value || "random",
        timeControlSeconds: Number(panel.querySelector("[data-chess-time]")?.value || 600),
        incrementSeconds: Number(panel.querySelector("[data-chess-increment]")?.value || 0)
      };
      try { await startChess(selectedMode, "normal", null, config); }
      catch (error) { showLibraryMessage(error.message || "The chess match could not start."); }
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
      let match = await window.CamEraOnlineChess.findMatch(context.roomId);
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
    const humanColor = matchConfig.myColor === "black" ? "b" : "w";
    const aiColor = humanColor === "w" ? "b" : "w";
    const timeControlSeconds = Number(matchConfig.timeControlSeconds ?? 600);
    const incrementSeconds = Number(matchConfig.incrementSeconds ?? 0);
    const onlineContext = onlineSetup?.context || null;
    let onlineMatch = onlineSetup?.match || null;
    const onlineColor = online && onlineMatch
      ? (onlineMatch.player_white_id === onlineContext.userId ? "w" : "b")
      : null;
    const opponentId = online && onlineMatch
      ? (onlineMatch.player_white_id === onlineContext.userId ? onlineMatch.player_black_id : onlineMatch.player_white_id)
      : null;
    const opponentName = online
      ? (onlineContext.players.find(player => player.userId === opponentId)?.name || "the other player")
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
        sideOwner(game.turn()) === onlineContext.userId && onlineMatch.status === "active";
    }
    function isOnlineHumanTurn() {
      return online && onlineMatch && sideKind(game.turn()) === "human" &&
        sideOwner(game.turn()) === onlineContext.userId && onlineMatch.status === "active";
    }
    function isFinished() {
      return game.game_over() || Boolean(clockFlagged) || (online && onlineMatch && onlineMatch.status !== "active");
    }
    function currentStatus() {
      if (aiThinking) return "Genie is thinking through the position…";
      if (onlineSaving) return "Confirming your move…";
      if (online && onlineMatch?.status === "draw") return "Draw agreed — the match is over.";
      if (online && onlineMatch?.status === "completed" && onlineMatch.result) return "Match finished · " + onlineMatch.result + (onlineMatch.result === "1-0" ? " White wins." : onlineMatch.result === "0-1" ? " Black wins." : "");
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
    function drawBoard() {
      const matrix = game.board();
      boardEl.replaceChildren();
      const rows = [...Array(8).keys()];
      const cols = [...Array(8).keys()];
      if (flipped) { rows.reverse(); cols.reverse(); }
      const targets = new Set(legalTargets.map(move => move.to));
      rows.forEach(row => cols.forEach(col => {
        const square = squareName(row, col);
        const piece = matrix[row][col];
        const button = document.createElement("button");
        button.type = "button";
        button.className = "cam-chess-square " + ((row + col) % 2 === 0 ? "is-light" : "is-dark");
        button.dataset.square = square;
        button.disabled = (online && (onlineSaving || game.turn() !== onlineColor || game.game_over())) ||
          (versusComputer && (aiThinking || game.turn() !== humanColor || game.game_over()));
        button.setAttribute("aria-label", square + (piece ? " " + (piece.color === "w" ? "white " : "black ") + piece.type : " empty"));
        if (selected === square) button.classList.add("is-selected");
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
        const black = shell.querySelector('[data-player="b"]');
        const white = shell.querySelector('[data-player="w"]');
        if (black) {
          black.querySelector("strong").textContent = versusGenie ? "Your Genie" : "Chess AI";
          black.querySelector("small").textContent = versusGenie ? "CAM ERA opponent" : "Computer opponent";
        }
        if (white) { white.querySelector("strong").textContent = "You"; white.querySelector("small").textContent = "White pieces"; }
      }
      if (online && onlineMatch) {
        for (const color of ["w", "b"]) {
          const player = shell.querySelector('[data-player="' + color + '"]');
          const playerId = color === "w" ? onlineMatch.player_white_id : onlineMatch.player_black_id;
          const label = onlineContext.players.find(item => item.userId === playerId)?.name || "Player";
          if (player) {
            player.querySelector("strong").textContent = playerId === onlineContext.userId ? "You" : label;
            player.querySelector("small").textContent = (color === "w" ? "White" : "Black") + (playerId === onlineContext.userId ? " · Your pieces" : "");
          }
        }
        const undo = shell.querySelector("[data-undo]");
        if (undo) undo.disabled = true;
        const restart = shell.querySelector("[data-restart]");
        if (restart) {
          restart.textContent = game.game_over() ? "New match" : "Match in progress";
          restart.disabled = !game.game_over();
        }
      }
      drawHistory();
    }
    function clearSelection() { selected = null; legalTargets = []; }
    async function finishMove(from, to, promotion) {
      const result = game.move({ from, to, ...(promotion ? { promotion } : {}) });
      if (!result) return;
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
          onlineMatch = await window.CamEraOnlineChess.submitMove({
            matchId: onlineMatch.id,
            expectedPly: Number(onlineMatch.ply || 0),
            san: result.san,
            fen: game.fen(),
            pgn: game.pgn(),
            status: nextStatus,
            result: resultText
          });
        } catch (error) {
          try { await restoreConfirmedPosition(); }
          catch (restoreError) { console.warn("Online Chess recovery:", restoreError); }
          statusEl.textContent = error.message || "Your move could not be synchronised. Please try again.";
        } finally {
          onlineSaving = false;
          drawBoard();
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
      if (!online || !latest || Number(latest.ply || 0) <= Number(onlineMatch.ply || 0)) return;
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
    }
    async function scheduleAiMove() {
      if (!versusComputer || game.game_over() || game.turn() !== aiColor || aiThinking) return;
      aiThinking = true;
      const commentary = shell.querySelector("[data-genie-commentary]");
      const explanation = shell.querySelector("[data-genie-explanation]");
      const retry = shell.querySelector("[data-genie-retry]");
      if (versusGenie) {
        commentary.hidden = false;
        explanation.textContent = "Genie is reviewing the board and legal moves…";
        retry.hidden = true;
      }
      statusEl.textContent = versusGenie ? "Your Genie is thinking…" : "Chess AI is thinking…";
      boardEl.querySelectorAll("button").forEach(button => { button.disabled = true; });
      aiTimer = setTimeout(async () => {
        try {
          let choice;
          if (versusGenie) {
            const legalMoves = game.moves({ verbose: true });
            const answer = await window.CamEraChessGenie.chooseMove({
              fen: game.fen(),
              turn: game.turn(),
              moveNumber: Math.floor(game.history().length / 2) + 1,
              history: game.history(),
              legalMoves
            });
            choice = legalMoves.find(move => move.san === answer.san);
            if (!choice) throw new Error("Genie's move was not in the legal move list. Please retry.");
            if (!game.game_over() && game.turn() === aiColor) game.move(choice.san);
            if (explanation) explanation.textContent = answer.explanation || "I chose this move to improve my position.";
          } else {
            choice = window.CamEraChessAI.chooseMove(game.fen(), difficulty);
            if (choice && !game.game_over() && game.turn() === aiColor) game.move(choice.san);
          }
        } catch (error) {
          console.error("CAM ERA chess opponent:", error);
          if (versusGenie) {
            if (explanation) explanation.textContent = error.message || "Genie could not respond. Please try again.";
            if (retry) retry.hidden = false;
          } else {
            const legalFallbacks = game.moves();
            if (legalFallbacks.length && !game.game_over() && game.turn() === aiColor) {
              game.move(legalFallbacks[Math.floor(Math.random() * legalFallbacks.length)]);
            }
          }
        } finally {
          aiThinking = false;
          aiTimer = null;
          drawBoard();
        }
      }, versusGenie ? 80 : 120);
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
      if (game.game_over() || pendingPromotion || aiThinking || onlineSaving ||
          (versusAI && game.turn() !== humanColor) || (online && game.turn() !== onlineColor)) return;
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
      aiTimer = null; aiThinking = false;
      if (unsubscribeOnline) unsubscribeOnline();
      unsubscribeOnline = null;
      restoreStage();
    });
    shell.querySelector("[data-flip-board]").addEventListener("click", () => { flipped = !flipped; drawBoard(); });
    shell.querySelector("[data-genie-retry]")?.addEventListener("click", () => {
      const retry = shell.querySelector("[data-genie-retry]");
      if (retry) retry.hidden = true;
      scheduleAiMove();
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
        if (!game.game_over()) return;
        if (unsubscribeOnline) { unsubscribeOnline(); unsubscribeOnline = null; }
        try { await startChess("online-human", difficulty); }
        catch (error) { statusEl.textContent = error.message || "A new match could not start."; }
        return;
      }
      if (aiTimer) clearTimeout(aiTimer);
      aiTimer = null; aiThinking = false;
      game.reset(); clearSelection(); pendingPromotion = null; promotionEl.hidden = true;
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
    drawBoard();
    if (online && onlineMatch) {
      unsubscribeOnline = window.CamEraOnlineChess.subscribe(onlineMatch.id, applyRemoteMatch);
    }
  }

  // Keep the game shelf below the shared display. The existing Genie conversation,
  // room chat, invite controls and composer are not replaced by this module.
  const status = library.querySelector(".game-library-status");
  if (status) status.textContent = "Choose a game to display it on the shared board.";
  window.CamEraGames = {
    openChess: openChessSetup,
    get activeGame() { return activeGame; },
    closeGame: restoreStage
  };
})();
