/* CAM ERA local chess opponent. This is a board-playing search engine, not the conversational Genie or a paid AI API. */
(() => {
  "use strict";
  const VALUES={p:100,n:320,b:335,r:500,q:900,k:20000}, MATE=100000;
  function evaluate(position,rootColor){
    if(position.in_checkmate()) return position.turn()===rootColor?-MATE:MATE;
    if(position.game_over()) return 0;
    const board=position.board(); let score=0;
    for(let row=0;row<8;row++) for(let col=0;col<8;col++){
      const piece=board[row][col]; if(!piece) continue;
      const sign=piece.color===rootColor?1:-1;
      const advance=piece.color==="w"?6-row:row-1;
      const center=3.5-(Math.abs(3.5-row)+Math.abs(3.5-col))/2;
      let positional=0;
      if(piece.type==="p") positional=advance*7+center*2;
      if(piece.type==="n") positional=center*11;
      if(piece.type==="b") positional=center*6;
      if(piece.type==="q") positional=center*2;
      score+=sign*(VALUES[piece.type]+positional);
    }
    return score;
  }
  function order(moves){
    return moves.sort((a,b)=>{
      const v=m=>(m.captured?VALUES[m.captured]*10-VALUES[m.piece]:0)+(m.promotion?VALUES[m.promotion]:0);
      return v(b)-v(a);
    });
  }
  function search(position,depth,alpha,beta,rootColor){
    if(depth<=0||position.game_over()) return evaluate(position,rootColor);
    const maximizing=position.turn()===rootColor, moves=order(position.moves({verbose:true}));
    if(!moves.length) return evaluate(position,rootColor);
    let best=maximizing?-Infinity:Infinity;
    for(const move of moves){
      position.move(move.san);
      const score=search(position,depth-1,alpha,beta,rootColor);
      position.undo();
      if(maximizing){best=Math.max(best,score);alpha=Math.max(alpha,best);}
      else{best=Math.min(best,score);beta=Math.min(beta,best);}
      if(beta<=alpha) break;
    }
    return best;
  }
  function chooseMove(fen,level){
    if(typeof window.Chess!=="function") throw new Error("Chess rules engine is unavailable.");
    const position=new window.Chess(fen), rootColor=position.turn();
    const moves=order(position.moves({verbose:true})); if(!moves.length) return null;
    const depth=level==="strong"?2:level==="normal"?1:0;
    let bestScore=-Infinity,bestMoves=[];
    for(const move of moves){
      position.move(move.san);
      const score=search(position,depth,-Infinity,Infinity,rootColor);
      position.undo();
      if(score>bestScore){bestScore=score;bestMoves=[move];}
      else if(score===bestScore) bestMoves.push(move);
    }
    const choice=bestMoves[Math.floor(Math.random()*bestMoves.length)]||moves[0];
    return {from:choice.from,to:choice.to,promotion:choice.promotion||null,san:choice.san,score:bestScore};
  }
  window.CamEraChessAI={chooseMove};
})();