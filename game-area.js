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
      <div class="cam-game-mode-list" role="group" aria-label="Choose chess players">
        <button type="button" class="cam-game-mode is-selected" data-game-mode="local-human" aria-pressed="true">
          <span class="cam-game-mode-icon">♙</span><span><strong>Two human players</strong><small>Take turns on this device. White and Black share the board.</small></span><span class="cam-game-mode-state">Ready</span>
        </button>
        <button type="button" class="cam-game-mode" data-game-mode="human-ai" aria-pressed="false">
          <span class="cam-game-mode-icon">♙✦</span><span><strong>Human versus chess AI</strong><small>Play against the built-in chess engine offline.</small></span><span class="cam-game-mode-state">Ready</span>
        </button>
        <button type="button" class="cam-game-mode" data-game-mode="human-genie" aria-pressed="false">
          <span class="cam-game-mode-icon">♙🤖</span><span><strong>Play against your Genie</strong><small>Your signed-in Genie studies the board, makes a move and explains its thinking.</small></span><span class="cam-game-mode-state">Ready</span>
        </button>
        <button type="button" class="cam-game-mode" data-game-mode="online-human" aria-pressed="false">
          <span class="cam-game-mode-icon">♟♙</span><span><strong>Two human players online</strong><small>Play from separate devices in your active shared room.</small></span><span class="cam-game-mode-state">Ready</span>
        </button>
        <button type="button" class="cam-game-mode is-upcoming" data-game-mode="ai-ai" disabled>
          <span class="cam-game-mode-icon">✦✦</span><span><strong>Genie versus Genie</strong><small>Invite another person's AI to play your AI.</small></span><span class="cam-game-mode-state">Next stage</span>
        </button>
      </div>
      <div class="cam-game-ai-settings" data-ai-settings hidden>
        <label for="camChessDifficulty">Opponent strength</label>
        <select id="camChessDifficulty"><option value="easy">Easy</option><option value="normal" selected>Standard</option><option value="strong">Challenging</option></select>
        <small>You play White. The built-in chess engine plays Black. This mode works separately from your conversational Genie.</small>
      </div>
      <div class="cam-game-lobby-note" data-game-note>Online play uses your active shared room. Invite one other CAM ERA account, then have them accept and join.</div>
      <button type="button" class="cam-game-start" data-start-chess>Start chess match <span>→</span></button>
    `;
    panel.querySelector("[data-game-back]").addEventListener("click", restoreStage);
    const aiSettings = panel.querySelector("[data-ai-settings]");
    panel.querySelectorAll("[data-game-mode]:not(:disabled)").forEach(button => {
      button.addEventListener("click", () => {
        selectedMode = button.dataset.gameMode;
        panel.querySelectorAll("[data-game-mode]").forEach(item => {
          const active = item === button;
          item.classList.toggle("is-selected", active);
          item.setAttribute("aria-pressed", active ? "true" : "false");
        });
        aiSettings.hidden = selectedMode !== "human-ai";
        const note = panel.querySelector("[data-game-note]");
        if (note) {
          if (selectedMode === "online-human") note.textContent = "Both accounts must be signed in and members of the same shared room. The room must contain exactly two people.";
          else if (selectedMode === "human-genie") note.textContent = "Your CAM ERA account must be signed in. Genie receives the current board, move history and legal moves, then returns a move that the chess rules engine verifies.";
          else if (selectedMode === "human-ai") note.textContent = "This built-in opponent runs locally on your device and does not use external AI credits.";
          else note.textContent = "Choose two players on this device and take turns using the same board.";
        }
      });
    });
    selectedMode = "local-human";
    panel.querySelector("[data-start-chess]").addEventListener("click", async event => {
      const button = event.currentTarget;
      button.disabled = true;
      button.textContent = "Preparing match…";
      try { await startChess(selectedMode, panel.querySelector("#camChessDifficulty")?.value || "normal"); }
      catch (error) { showLibraryMessage(error.message || "The chess match could not start."); }
      finally { button.disabled = false; button.innerHTML = 'Start chess match <span>→</span>'; }
    });
    showStage(panel, "Chess match setup", "Choose the players before starting.");
    activeGame = "chess-setup";
  }

  async function startChess(mode, difficulty, onlineSetup = null) {
    if (typeof window.Chess !== "function") return;
    if (mode === "online-human" && !onlineSetup) {
      if (!window.CamEraOnlineChess) throw new Error("Online Chess is still loading. Refresh and try again.");
      const context = await window.CamEraOnlineChess.getContext();
      let match = await window.CamEraOnlineChess.findMatch(context.roomId);
      if (!match) match = await window.CamEraOnlineChess.createMatch(context.roomId);
      return startChess("online-human", difficulty, { context, match });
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
    const online = mode === "online-human";
    const humanColor = "w";
    const aiColor = "b";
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
        <div><strong>Genie's move</strong><p data-genie-explanation>Genie is studying the position.</p></div>
        <button type="button" data-genie-retry hidden>Ask Genie again</button>
      </section>
      <div class="cam-chess-main">
        <div class="cam-chess-board-wrap"><div class="cam-chess-board" data-chess-board role="group" aria-label="Chessboard"></div>
          <div class="cam-chess-promotion" data-promotion hidden><div class="cam-chess-promotion-card"><strong>Choose promotion</strong><div class="cam-chess-promotion-options"></div></div></div>
        </div>
        <aside class="cam-chess-side">
          <div class="cam-chess-players"><div class="cam-chess-player is-active" data-player="b"><span class="cam-chess-player-piece">♚</span><span><strong>Black</strong><small>Player 2</small></span></div><div class="cam-chess-player" data-player="w"><span class="cam-chess-player-piece">♔</span><span><strong>White</strong><small>Player 1</small></span></div></div>
          <div class="cam-chess-history"><strong>Moves</strong><ol data-chess-history><li>Game started</li></ol></div>
          <div class="cam-chess-controls"><button type="button" data-undo>Undo move</button><button type="button" data-restart>New game</button></div>
        </aside>
      </div>
      <p class="cam-chess-footnote">Two-player pass-and-play · White moves first · Select a piece, then its highlighted destination.</p>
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

    const squareName = (row, col) => String.fromCharCode(97 + col) + (8 - row);
    const pieceGlyph = piece => piece ? glyphs[(piece.color === "w" ? "w" : "b") + piece.type] : "";
    function currentStatus() {
      if (aiThinking) return versusGenie ? "Your Genie is thinking…" : "Chess AI is thinking…";
      if (onlineSaving) return "Sending your move to the other player…";
      if (online && game.turn() !== onlineColor && !game.game_over()) return "Waiting for " + opponentName + " to move…";
      if (game.in_checkmate()) return "Checkmate — " + (game.turn() === "w" ? "Black" : "White") + " wins.";
      if (game.in_stalemate()) return "Draw — stalemate.";
      if (game.in_draw()) return "Draw — the game is drawn.";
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
