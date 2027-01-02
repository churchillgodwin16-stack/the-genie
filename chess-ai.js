/* CAM ERA local chess opponent: bounded iterative-deepening alpha-beta engine. No paid API required. */
(() => {
  "use strict";
  const VALUE = { p:100, n:320, b:335, r:500, q:900, k:20000 };
  const MATE = 100000;
  const CENTER = (r,c) => 7 - (Math.abs(3.5-r) + Math.abs(3.5-c));
  function evaluate(position) {
    if (position.in_checkmate()) return -MATE;
    if (position.game_over()) return 0;
    const board = position.board();
    let score = 0;
    for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
      const p=board[r][c]; if(!p) continue;
      const sign=p.color===position.turn()?1:-1;
      const advance=p.color==="w"?6-r:r-1;
      const center=CENTER(r,c);
      let positional=0;
      if(p.type==="p") positional=advance*8+center*2;
      if(p.type==="n") positional=center*9;
      if(p.type==="b") positional=center*5;
      if(p.type==="q") positional=center*2;
      if(p.type==="k") positional=advance<2? -center*2 : center*3;
      score += sign*(VALUE[p.type]+positional);
    }
    return score;
  }
  function movePriority(m) {
    const capture=m.captured ? 10000+VALUE[m.captured]*10-VALUE[m.piece] : 0;
    const promotion=m.promotion ? 9000+VALUE[m.promotion] : 0;
    const castle=(m.flags && (m.flags.includes("k")||m.flags.includes("q"))) ? 80 : 0;
    return capture+promotion+castle;
  }
  function ordered(moves) { return moves.sort((a,b)=>movePriority(b)-movePriority(a)); }
  function quiescence(pos,alpha,beta,ply,state) {
    if (++state.nodes>state.maxNodes || Date.now()>state.deadline) return evaluate(pos);
    const stand=evaluate(pos);
    if(stand>=beta) return beta;
    if(stand>alpha) alpha=stand;
    if(ply>=5) return alpha;
    const inCheck=pos.in_check();
    let moves=pos.moves({verbose:true});
    if(!inCheck) moves=moves.filter(m=>m.captured||m.promotion);
    for(const move of ordered(moves)){
      pos.move(move.san);
      const score=-quiescence(pos,-beta,-alpha,ply+1,state);
      pos.undo();
      if(score>=beta) return beta;
      if(score>alpha) alpha=score;
      if(state.nodes>state.maxNodes || Date.now()>state.deadline) break;
    }
    return alpha;
  }
  function search(pos,depth,alpha,beta,ply,state) {
    if(++state.nodes>state.maxNodes || Date.now()>state.deadline) return evaluate(pos);
    if(pos.in_checkmate()) return -MATE+ply;
    if(pos.game_over()) return 0;
    if(depth<=0) return quiescence(pos,alpha,beta,0,state);
    const inCheck=pos.in_check();
    if(inCheck) depth++;
    let moves=ordered(pos.moves({verbose:true}));
    if(!moves.length) return inCheck ? -MATE+ply : 0;
    let best=-Infinity;
    for(const move of moves){
      pos.move(move.san);
      const score=-search(pos,depth-1,-beta,-alpha,ply+1,state);
      pos.undo();
      if(score>best) best=score;
      if(score>alpha) alpha=score;
      if(alpha>=beta) break;
      if(state.nodes>state.maxNodes || Date.now()>state.deadline) break;
    }
    return best;
  }
  function chooseMove(fen,level) {
    if(typeof window.Chess!=="function") throw new Error("Chess rules engine is unavailable.");
    const pos=new window.Chess(fen);
    const moves=ordered(pos.moves({verbose:true}));
    if(!moves.length) return null;
    let best=moves[0], bestScore=-Infinity;
    const strong=level==="strong";
    const state={nodes:0,maxNodes:strong?24000:14000,deadline:Date.now()+(strong?280:170)};
    const maxDepth=strong?4:3;
    for(let depth=1;depth<=maxDepth;depth++){
      let iterationBest=best,iterationScore=-Infinity;
      for(const move of moves){
        if(state.nodes>=state.maxNodes || Date.now()>state.deadline) break;
        pos.move(move.san);
        const score=-search(pos,depth-1,-Infinity,Infinity,1,state);
        pos.undo();
        if(score>iterationScore){iterationScore=score;iterationBest=move;}
      }
      if(iterationScore>-Infinity){best=iterationBest;bestScore=iterationScore;}
      if(state.nodes>=state.maxNodes || Date.now()>state.deadline) break;
    }
    return {from:best.from,to:best.to,promotion:best.promotion||null,san:best.san,score:bestScore,nodes:state.nodes};
  }
  window.CamEraChessAI={chooseMove};
})();
