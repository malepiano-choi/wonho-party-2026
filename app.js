/*
 * WONHO PLAY — 독립 제작 2단계 화면 시연
 * 이 파일은 GitHub Pages에서 기본 화면 동작만 확인하는 DEMO입니다.
 * - localStorage / BroadcastChannel: 같은 브라우저·같은 출처의 탭끼리만 연동
 * - 관리자 인증, 참가자 중복 방지, 실제 집계, 공정한 판정은 제공하지 않음
 * - 실제 행사에는 Supabase Auth/RLS + 서버 측 판정 연결이 필수
 * 공개 저장소에 API 비밀키 또는 관리자 비밀번호를 절대로 넣지 마세요.
 */
(() => {
  'use strict';

  const GAMES = [
    {id:'rps',name:'가위바위보',icon:'✊',description:'사회자를 이겨라! · 탈락형 대결',screen:'사회자를 이겨라!',short:'사회자 대결'},
    {id:'time',name:'시간을 잡아라',icon:'⏱️',description:'목표 시간 10초에 가장 가깝게',screen:'10초를 잡아라!',short:'시간 맞히기'},
    {id:'quiz',name:'AI 퀴즈',icon:'🧠',description:'미리 검토한 문제로 정답 대결',screen:'우리 학교 퀴즈!',short:'4지선다 문제'},
    {id:'tug',name:'줄다리기',icon:'🏆',description:'우리 팀의 힘을 모으는 버튼 대결',screen:'힘을 모아 줄다리기!',short:'팀별 버튼 대결'},
    {id:'bingo',name:'빙고',icon:'🎯',description:'한 줄 완성을 노리는 숫자 빙고',screen:'두근두근 빙고!',short:'숫자 빙고'},
    {id:'prize',name:'경품 추첨',icon:'🎁',description:'행운의 주인공을 발표합니다',screen:'오늘의 행운은?',short:'경품 발표'}
  ];
  const MOVES = {
    rock:{label:'바위',icon:'✊'},
    scissors:{label:'가위',icon:'✌️'},
    paper:{label:'보',icon:'✋'}
  };
  const STATE_KEY = 'wonho-play-2026-demo-state-v1';
  const PLAYER_KEY = 'wonho-play-2026-demo-player-v1';
  const ANSWER_KEY = 'wonho-play-2026-demo-answer-v1';
  const defaultState = () => ({game:'rps',phase:'waiting',event:1,round:1,hostMove:'rock',startedAt:null,updatedAt:Date.now()});
  let channel;
  try { if ('BroadcastChannel' in window) channel = new BroadcastChannel('wonho-play-demo-v1'); } catch { /* 시연 기능에 영향 없음 */ }

  function safeRead(key, fallback) {
    try { const val=localStorage.getItem(key); return val ? JSON.parse(val) : fallback; }
    catch { return fallback; }
  }
  function safeWrite(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch { return false; }
  }
  function getState() {
    const state=safeRead(STATE_KEY,null);
    if(!state || !GAMES.some(g=>g.id===state.game) || !['waiting','playing','results','ended'].includes(state.phase)) return defaultState();
    return {...defaultState(),...state};
  }
  function setState(patch) {
    const next={...getState(),...patch,updatedAt:Date.now()};
    safeWrite(STATE_KEY,next);
    try {channel?.postMessage('update');} catch { /* 무시 */ }
    render();
  }
  function getGame(id) { return GAMES.find(g=>g.id===id)||GAMES[0]; }
  function getPlayer() {return safeRead(PLAYER_KEY,null);}
  function getAnswer() {return safeRead(ANSWER_KEY,null);}
  function setAnswer(obj) {safeWrite(ANSWER_KEY,obj);render();}
  function answerToken(s) {return `${s.event}-${s.game}-${s.round}`;}
  function currentAnswer(s) {const data=getAnswer();return data && data.token===answerToken(s)?data:null;}
  function phaseText(phase) {return ({waiting:'대기 중',playing:'진행 중',results:'결과 공개',ended:'행사 종료'})[phase]||'준비 중';}
  function text(id,value) {const element=document.getElementById(id); if(element) element.textContent=String(value);}
  function show(id,visible) {const el=document.getElementById(id);if(el) el.hidden=!visible;}
  function el(tag,cls,txt) {const node=document.createElement(tag);if(cls)node.className=cls;if(txt!==undefined)node.textContent=txt;return node;}
  function playerChoiceButton(label,icon,selected,disabled,onClick) {
    const b=el('button','choice-button'+(selected?' selected':''));b.type='button';b.disabled=!!disabled;
    b.append(el('span','',icon),el('strong','',label));b.addEventListener('click',onClick);return b;
  }
  function statusBox(content) {return el('div','play-message',content);}
  function gameCards(containerId, clickable, s) {
    const parent=document.getElementById(containerId);if(!parent)return;
    parent.replaceChildren();
    GAMES.forEach((game,index)=>{
      const card=el(clickable?'button':'div','game-tile'+(s.game===game.id?' active':''));
      if(clickable) {card.type='button'; card.addEventListener('click',()=>{
        if(s.phase==='ended' && !window.confirm('종료된 행사의 게임을 바꾸고 다시 대기로 설정하시겠습니까?'))return;
        setState({game:game.id,phase:'waiting',round:s.round+1,hostMove:'rock',startedAt:null});
        feedback(`${game.name} 게임을 선택했습니다. 게임 시작 버튼을 누르세요.`);
      });}
      const icon=el('span','tile-icon',game.icon);const desc=el('span','tile-copy');
      desc.append(el('strong','',`${index+1}. ${game.name}`),el('small','',game.short));card.append(icon,desc);parent.append(card);
    });
  }
  function feedback(message){text('admin-feedback',message);}

  function initializeParticipant() {
    document.getElementById('join-form')?.addEventListener('submit',(e)=>{
      e.preventDefault();
      const input=document.getElementById('nickname');const nickname=input.value.trim().replace(/\s+/g,' ');
      const error=document.getElementById('join-error');
      if(nickname.length<2 || nickname.length>16){error.textContent='닉네임은 2~16자로 입력해 주세요.';error.hidden=false;return;}
      error.hidden=true;
      safeWrite(PLAYER_KEY,{nickname,id:(window.crypto?.randomUUID?.()||`local-${Date.now()}`)});
      render();
    });
    document.getElementById('leave-button')?.addEventListener('click',()=>{
      if(!window.confirm('닉네임을 변경하고 참가자 화면으로 돌아갈까요?'))return;
      try {localStorage.removeItem(PLAYER_KEY);localStorage.removeItem(ANSWER_KEY);} catch { /* 무시 */ }
      render();
    });
  }
  function makeSimpleAnswerControls(game,s,answer) {
    const container=document.getElementById('participation-controls');
    if(!container)return;
    container.replaceChildren();
    if(s.phase==='ended'){container.append(statusBox('🎊 행사가 종료되었습니다. 함께해 주셔서 감사합니다!'));return;}
    if(s.phase==='waiting'){container.append(statusBox('⏳ 사회자가 게임을 시작하면 이곳에 참여 버튼이 표시됩니다.'));return;}

    if(game.id==='rps'){
      const choices=el('div','choice-row');
      Object.entries(MOVES).forEach(([key,move])=>{
        choices.append(playerChoiceButton(move.label,move.icon,answer?.move===key,s.phase!=='playing',()=>setAnswer({token:answerToken(s),move:key})));
      });
      container.append(choices);
      if(s.phase==='playing') container.append(el('p','play-help','가위·바위·보 중 하나를 선택해 주세요. 선택 마감 전에는 변경할 수 있습니다.'));
      if(s.phase==='results'){
        const mine=answer?.move;
        const result=!mine?'미제출':mine===s.hostMove?'비겼습니다 · 생존':
          ((mine==='rock'&&s.hostMove==='scissors')||(mine==='paper'&&s.hostMove==='rock')||(mine==='scissors'&&s.hostMove==='paper'))?'이겼습니다 · 생존':'졌습니다 · 탈락';
        container.append(statusBox(`사회자 ${MOVES[s.hostMove]?.icon||'✊'} ${MOVES[s.hostMove]?.label||'바위'} · ${result} (개인 화면 시연)`));
      }
      return;
    }
    if(game.id==='quiz'){
      container.append(statusBox('시연 문제: 이 사이트에서 준비한 게임은 모두 몇 종류일까요?'));
      const options=el('div','option-row');
      ['4가지','5가지','6가지','7가지'].forEach((name,i)=>{
        const b=el('button','option-button'+(answer?.option===i?' selected':''),name);
        b.type='button';b.disabled=s.phase!=='playing';b.addEventListener('click',()=>setAnswer({token:answerToken(s),option:i}));options.append(b);
      });
      container.append(options);
      if(s.phase==='results') container.append(el('p','play-help',`정답: 6가지 · 내 선택: ${answer?.option==null?'미제출':answer.option+4+'가지'} · 이번 문제는 독립 제작한 시연 문제입니다.`));
      return;
    }
    if(game.id==='time'){
      const watch=el('div','stopwatch',answer?.elapsed!=null?(answer.elapsed/1000).toFixed(2)+'초':'0.00초');
      const b=el('button','btn btn-primary btn-full',answer?.elapsed!=null?'기록 완료':'지금 멈추기!');
      b.type='button';b.disabled=s.phase!=='playing'||answer?.elapsed!=null;
      b.addEventListener('click',()=>setAnswer({token:answerToken(s),elapsed:Math.max(0,Date.now()-(s.startedAt||Date.now()))}));
      container.append(watch,b,el('p','play-help','목표는 10.00초입니다. 현재는 기기 시각을 사용하는 시연이며 실제 대회는 서버 시각 검증을 추가합니다.'));
      return;
    }
    if(game.id==='tug'){
      const count=Number(answer?.taps||0);const display=el('div','tap-count',String(count));
      const b=el('button','btn btn-primary btn-full','💪 우리 팀을 위해 누르기!');b.type='button';b.disabled=s.phase!=='playing';
      b.addEventListener('click',()=>setAnswer({token:answerToken(s),taps:count+1}));
      container.append(display,b,el('p','play-help','버튼 입력 시연입니다. 팀 합산과 과도한 입력 제한은 서버 연동 후 적용됩니다.'));
      return;
    }
    if(game.id==='bingo'){
      let values=Array.isArray(answer?.values)?answer.values:null;
      if(!values||values.length!==25){const nums=Array.from({length:75},(_,i)=>i+1);for(let i=nums.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[nums[i],nums[j]]=[nums[j],nums[i]];}values=nums.slice(0,25);values[12]=0;safeWrite(ANSWER_KEY,{token:answerToken(s),values,marked:[12]});}
      const marked=Array.isArray(answer?.marked)?answer.marked:[12];const grid=el('div','bingo-grid');
      values.forEach((n,i)=>{
        const b=el('button','bingo-cell'+(marked.includes(i)?' marked':''),i===12?'★':String(n));b.type='button';b.disabled=s.phase!=='playing'||i===12;
        b.addEventListener('click',()=>setAnswer({token:answerToken(s),values,marked:marked.includes(i)?marked.filter(x=>x!==i):[...marked,i]}));grid.append(b);
      });container.append(grid,el('p','play-help','숫자 선택 시연입니다. 실제 빙고는 사회자가 추첨한 숫자만 표시할 수 있도록 서버가 검증합니다.'));
      return;
    }
    if(game.id==='prize')container.append(statusBox('🎁 추첨 결과를 기다려 주세요! 실제 당첨자 선정과 중복 당첨 방지는 서버 연동 단계에서 구현합니다.'));
  }
  function renderParticipant(s){
    const player=getPlayer();show('join-panel',!player);show('lobby-panel',!!player);
    gameCards('participant-games',false,s);
    if(!player)return;
    const game=getGame(s.game);
    text('player-name',player.nickname);
    text('participant-state',s.phase==='ended'?'오늘 행사 종료':phaseText(s.phase));
    text('participant-phase',phaseText(s.phase));
    text('participant-game-icon',game.icon);
    text('participant-game-title',game.name);
    text('participant-game-desc',game.description);
    makeSimpleAnswerControls(game,s,currentAnswer(s));
  }

  function initializeAdmin(){
    document.getElementById('start-game')?.addEventListener('click',()=>{
      const s=getState();
      if(s.phase==='playing'&&!window.confirm('현재 게임을 처음부터 재시작할까요?'))return;
      setState({phase:'playing',round:s.round+1,startedAt:Date.now()});
      feedback(`${getGame(s.game).name} 게임을 시작했습니다. (같은 브라우저 탭에서만 반영)`);
    });
    document.getElementById('show-results')?.addEventListener('click',()=>{
      const s=getState();if(s.phase!=='playing')return;
      setState({phase:'results'});feedback('선택한 게임의 결과 화면을 공개했습니다.');
    });
    document.getElementById('reset-game')?.addEventListener('click',()=>{
      if(!window.confirm('선택한 게임을 새 회차로 초기화할까요? 이 시연에서는 이전 기록을 서버에 보관하지 않습니다.'))return;
      const s=getState();setState({phase:'waiting',round:s.round+1,startedAt:null});
      feedback('현재 게임이 대기 상태로 초기화되었습니다.');
    });
    document.getElementById('end-event')?.addEventListener('click',()=>{
      if(!window.confirm('전체 행사를 종료할까요? 참가자와 행사장 화면에 종료 메시지가 표시됩니다.'))return;
      setState({phase:'ended'});feedback('전체 행사를 종료했습니다.');
    });
    document.getElementById('new-event')?.addEventListener('click',()=>{
      if(!window.confirm('새 행사 회차를 생성할까요? 시연용 참가자 닉네임은 각 기기에 남아 있습니다.'))return;
      const s=getState();setState({...defaultState(),event:s.event+1});
      feedback('새 행사 회차가 생성되었습니다. 실제로는 새 입장 코드와 행사별 참가자 데이터가 생성됩니다.');
    });
    document.getElementById('host-move')?.addEventListener('change',(e)=>{
      const s=getState();if(s.game==='rps'&&s.phase==='waiting')setState({hostMove:e.target.value});
    });
  }
  function renderAdmin(s){
    const game=getGame(s.game);
    gameCards('admin-games',true,s);
    text('admin-phase',phaseText(s.phase));text('admin-game-stat',game.name);
    text('admin-state-stat',phaseText(s.phase));text('admin-event-stat',s.event);
    text('admin-current-icon',game.icon);text('admin-current-title',game.name);
    text('admin-current-desc',game.description);
    show('host-move-area',s.game==='rps');
    const host=document.getElementById('host-move');if(host){host.value=s.hostMove;host.disabled=s.phase!=='waiting';}
    document.getElementById('start-game').disabled=s.phase==='ended';
    document.getElementById('show-results').disabled=s.phase!=='playing';
    document.getElementById('reset-game').disabled=s.phase==='ended';
    document.getElementById('end-event').disabled=s.phase==='ended';
  }

  function renderScreen(s){
    const game=getGame(s.game);const index=GAMES.findIndex(g=>g.id===game.id)+1;
    text('screen-phase',phaseText(s.phase));text('screen-game-icon',game.icon);
    text('screen-game-title',game.screen);
    text('screen-game-description',game.description);
    text('screen-game-number',`GAME ${String(index).padStart(2,'0')} / 06 · 행사 ${s.event}회차`);
    const stage={waiting:['게임을 준비하고 있습니다.','사회자의 시작 신호를 기다려 주세요!'],playing:['게임 진행 중입니다!','스마트폰 화면을 확인해 주세요.'],results:['현재 게임이 마감되었습니다.','함께 참여해 주셔서 감사합니다.'],ended:['올해도 함께해서 행복했습니다.','즐거운 송년회 되세요!']}[s.phase];
    text('screen-stage-text',stage[0]);text('screen-stage-detail',stage[1]);
    text('screen-result',s.game==='rps'&&s.phase==='results'?`사회자: ${MOVES[s.hostMove]?.icon||'✊'} ${MOVES[s.hostMove]?.label||'바위'}`:'');
    if(s.phase==='ended'){
      text('screen-game-icon','🎉');text('screen-game-title','감사합니다!');
      text('screen-game-description','함께 웃고, 함께 즐긴 2026년 송년회');
    }
  }
  function render(){
    const s=getState();const role=document.body?.dataset?.role;
    if(role==='participant')renderParticipant(s);
    if(role==='admin')renderAdmin(s);
    if(role==='screen')renderScreen(s);
  }
  window.addEventListener('storage',(e)=>{
    if([STATE_KEY,PLAYER_KEY,ANSWER_KEY].includes(e.key))render();
  });
  if(channel)channel.addEventListener('message',()=>render());
  document.addEventListener('DOMContentLoaded',()=>{
    if(document.body.dataset.role==='participant'){
      initializeParticipant();
      // 시연용 개인 타이머: 서버 기준 시간은 Supabase 연결 시 구현합니다.
      setInterval(()=>{
        const s=getState();
        if(s.game!=='time'||s.phase!=='playing'||currentAnswer(s)?.elapsed!=null)return;
        const watch=document.querySelector('.stopwatch');
        if(watch)watch.textContent=((Date.now()-(s.startedAt||Date.now()))/1000).toFixed(2)+'초';
      },75);
    }
    if(document.body.dataset.role==='admin')initializeAdmin();
    render();
  });
})();
