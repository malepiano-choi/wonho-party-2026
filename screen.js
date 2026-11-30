/* WONHO PLAY 8단계 공개 PC 화면: 대기실과 가위바위보 실시간 중계 */
(() => {
'use strict';
const W=window.WONHO,{ $,setText,show,node,failText,validCode,currentCode }=W;
const HAND=['✌️ 가위','✊ 바위','✋ 보'];
const {PRESENT,setGameIcon,setGameIntro}=W;
let lastPrizeRevealNo=0,prizeSeen=false,prizeAnimateTimer=null,raffleReelBoxes=[];
let client,code='',timer=null,rpsTimer=null,previousNames=[],activeRps=false,rps=null,fetchAt=0,loadingRps=false,lastPendingKey='';
let activeSw=false,sw=null,loadingSw=false,lastSwPendingKey='';
let activeTug=false,tug=null,tugFetchAt=0,loadingTug=false;
let activeBingo=false,bingo=null,bingoLoading=false;
let activeRaffle=false,raffle=null,raffleLoading=false,raffleFetchAt=0,raffleAnimation=null,raffleFrame=0,raffleRefreshPending=false;
let prize=null,lastPrizeKey='';
let renderedQrCode='';
async function initialize(){
  client=W.createClient();if(!client)return;
  $('screen-code-form').addEventListener('submit',e=>{
    e.preventDefault();const v=$('screen-code').value.trim().toUpperCase();
    if(!validCode(v)){setText('screen-message','올바른 행사 코드를 입력하세요.');return;}
    code=v;const u=new URL(location.href);u.searchParams.set('code',code);history.replaceState(null,'',u);
    previousNames=[];renderedQrCode='';start();
  });
  code=currentCode();if(!validCode(code)){
    show('screen-code-panel',true);setText('screen-message','사회자가 만든 행사 코드로 연결해 주세요.');return;
  }
  $('screen-code').value=code;start();
}
function start(){
  if(timer)clearInterval(timer);if(rpsTimer)clearInterval(rpsTimer);
  void refresh();timer=setInterval(refresh,2000);
  rpsTimer=setInterval(()=>{renderClock();if(activeRps)void refreshRps();if(activeSw)void refreshSw();if(activeQuiz)void refreshQuiz();if(activeTug)void refreshTug();if(activeBingo)void refreshBingo();renderQuizClock();renderTugClock();},1500);
}
function renderJoinQr(joinCode){
  const panel=$('screen-join-qr'),container=$('screen-qr-image'),link=$('screen-qr-link');
  if(!panel||!container||!link)return;
  if(!validCode(joinCode)) {show('screen-join-qr',false);renderedQrCode='';return;}
  // The QR link must be the same as the admin screen's participant URL.
  const url=new URL('index.html',document.baseURI);
  url.search='';url.hash='';url.searchParams.set('code',joinCode);
  link.href=url.href;
  link.textContent=url.hostname+' / 참가하기';
  show('screen-join-qr',true);
  if(renderedQrCode===joinCode)return;
  renderedQrCode='';container.replaceChildren();show('screen-qr-error',false);
  try{
    if(!window.WONHO_QR?.svg)throw Error('QR코드 표시 모듈을 불러오지 못했습니다.');
    container.appendChild(window.WONHO_QR.svg(url.href));
    renderedQrCode=joinCode;
  }catch(err){
    show('screen-qr-error',true);
    setText('screen-qr-error','QR 표시 오류: '+failText(err)+' · 참가 링크를 직접 이용해 주세요.');
  }
}
function renderArrivals(names){
  const wrap=$('screen-arrivals');
  const appended=names.length>=previousNames.length&&previousNames.every((n,i)=>names[i]===n);
  if(!appended){wrap.replaceChildren();previousNames=[];}
  if(names.length>0&&previousNames.length===0)wrap.replaceChildren();
  for(let i=previousNames.length;i<names.length;i++){
    const chip=node('span','arrival-chip arrival-new',names[i]);
    chip.style.animationDelay=`${Math.min((i-previousNames.length)*50,350)}ms`;
    wrap.append(chip);
  }
  previousNames=[...names];
  if(!names.length)wrap.replaceChildren(node('span','roster-empty','첫 번째 참가자를 기다리는 중…'));
}
async function refresh(){
  if(!code)return;
  try{
    const {data,error}=await client.rpc('party_public_snapshot',{p_join_code:code});if(error)throw error;
    if(!data){show('screen-join-qr',false);show('screen-code-panel',true);show('screen-message',true);
      setText('screen-message','행사를 찾을 수 없습니다.');show('screen-waiting',false);show('screen-game',false);return;}
    show('screen-code-panel',false);show('screen-message',false);
    const names=Array.isArray(data.nicknames)?data.nicknames:[];
    const prizeActive=await refreshPrize();
    const ended=data.status==='ended';
    let announcement=null;
    if(!ended&&data.game_phase==='waiting'){try{const {data:found,error:ee}=await client.rpc('party_game_announcement',{p_join_code:code});if(ee)throw ee;announcement=found;}catch(e){console.warn('게임 공개 조회 문제',e);}}
    const playing=!ended&&!!data.game_key&&['collecting','revealing','results'].includes(data.game_phase);
    activeRps=playing&&data.game_key==='rps';
    activeSw=playing&&data.game_key==='stopwatch';
    activeQuiz=playing&&data.game_key==='quiz';
    activeTug=playing&&data.game_key==='tug';
    activeBingo=playing&&data.game_key==='bingo';
    activeRaffle=playing&&data.game_key==='raffle';
    show('screen-announcement',!!announcement&&!playing&&!prizeActive);
    show('screen-waiting',!ended&&!playing&&!prizeActive&&!announcement);show('screen-game',playing&&!prizeActive);show('screen-prize',prizeActive);show('screen-ended',ended);
    setText('screen-phase',ended?'행사 종료':prizeActive?'상품 수여 중':playing?'진행 중':announcement?'게임 소개':'행사 준비');
    if(announcement){setText('screen-intro-title',PRESENT[announcement.game_key]?.name||announcement.game_key);setGameIcon($('screen-intro-icon'),announcement.game_key);setGameIntro($('screen-intro-sentences'),announcement.game_key);}
    setText('screen-event-title',data.title);setText('screen-participant-count',data.participant_count??names.length);
    if(!ended&&!playing&&!prizeActive)renderJoinQr(code);
    renderArrivals(names);
    if(playing){
      setText('screen-game-title',PRESENT[data.game_key]?.name||data.game_title);setGameIcon($('screen-game-icon'),data.game_key);
      setText('screen-game-count',data.participant_count??names.length);
      setText('screen-game-phase',data.game_phase==='results'?'결과 발표':'선택 중');
      show('screen-rps',activeRps);show('screen-stopwatch',activeSw);show('screen-quiz',activeQuiz);show('screen-tug',activeTug);show('screen-bingo',activeBingo);show('screen-raffle',activeRaffle);show('screen-generic',!activeRps&&!activeSw&&!activeQuiz&&!activeTug&&!activeBingo&&!activeRaffle);
      if(activeRps)await refreshRps();else rps=null;
      if(activeSw)await refreshSw();else sw=null;
      if(activeQuiz)await refreshQuiz();else quiz=null;
      if(activeTug)await refreshTug();else tug=null;
      if(activeBingo)await refreshBingo();else bingo=null;
      if(activeRaffle)await refreshRaffle();else {raffle=null;stopRaffleAnimation();}
    }else {rps=null;sw=null;quiz=null;tug=null;activeSw=false;activeQuiz=false;activeTug=false;activeBingo=false;activeRaffle=false;stopRaffleAnimation();}
    if(ended){setText('screen-ended-title',data.title);setText('screen-ended-message',data.display_message||'함께해 주셔서 감사합니다!');}
  }catch(err){show('screen-message',true);setText('screen-message','연결 오류: '+failText(err));}
}
async function refreshRps(){
  if(!activeRps||!code||loadingRps)return;loadingRps=true;
  try{
    const {data,error}=await client.rpc('party_rps_public_state',{p_join_code:code});
    if(error)throw error;if(!data)return;
    if(!activeRps)return;
    rps=data;fetchAt=performance.now();renderRps();
  }catch(err){setText('screen-rps-message','가위바위보 업데이트 오류: '+failText(err));}
  finally{loadingRps=false;}
}
function left(){return rps?Math.max(0,Number(rps.seconds_remaining||0)-(performance.now()-fetchAt)/1000):0;}
function renderClock(){
  if(!rps||rps.status!=='collecting')return;
  const seconds=left();setText('screen-rps-time',Math.ceil(seconds)+'초');
  $('screen-rps-progress').style.width=`${seconds*10}%`;
}
function renderRps(){
  if(!rps)return;
  const practice=rps.mode==='practice';
  setText('screen-rps-round',practice?'연습 게임 · 탈락 없음':`본게임 ${rps.round_number}라운드${rps.attempt_no>1?` · 재경기 ${rps.attempt_no}회차`:''}`);
  const collecting=rps.status==='collecting';
  show('screen-rps-collecting',collecting);show('screen-rps-results',!collecting);
  if(collecting){
    setText('screen-rps-message',`${rps.selected} / ${rps.total}명 선택 완료`);
    const names=Array.isArray(rps.pending_names)?rps.pending_names:[];
    const key=rps.round_id+JSON.stringify(names);
    if(key!==lastPendingKey){
      const wrap=$('screen-rps-pending');wrap.replaceChildren();
      names.forEach(n=>wrap.append(node('span','arrival-chip pending-pop',n)));
      if(!names.length)wrap.append(node('span','roster-empty','전원이 선택했습니다! 결과 공개를 기다립니다.'));
      lastPendingKey=key;
    }
  }else{
    setText('screen-rps-host',HAND[rps.host_choice]);
    const names=Array.isArray(rps.passed_names)?rps.passed_names:[];
    const wrap=$('screen-rps-winners');wrap.replaceChildren();
    names.forEach((n,i)=>{const chip=node('span','arrival-chip pass-chip arrival-new',n);chip.style.animationDelay=`${Math.min(i*60,600)}ms`;wrap.append(chip);});
    if(!names.length)wrap.append(node('span','roster-empty','이번 판 통과자가 없습니다.'));
    setText('screen-rps-pass-count',`통과 ${rps.passed_count}명 / ${rps.total}명`);
    if(practice)setText('screen-rps-result-message','연습 게임입니다. 결과와 관계없이 본게임에서는 모두 다시 시작합니다.');
    else if(rps.final_three)setText('screen-rps-result-message','🏆 최종 우승자 3명 확정!');
    else if(rps.replay_required)setText('screen-rps-result-message','3명 미만이므로 직전 라운드 출전자 전원 재경기!');
    else setText('screen-rps-result-message','통과자만 다음 라운드에 진출합니다.');
  }
  renderClock();
}

async function refreshSw(){
  if(!activeSw||!code||loadingSw)return;loadingSw=true;
  try{
    const {data,error}=await client.rpc('party_stopwatch_public_state',{p_join_code:code});
    if(error)throw error;if(!data||!activeSw)return;
    sw=data;renderSw();
  }catch(err){setText('screen-sw-message','기록 현황 업데이트 오류: '+failText(err));}
  finally{loadingSw=false;}
}
function renderSw(){
  if(!sw)return;
  const collecting=sw.status==='collecting';
  setText('screen-sw-round',sw.mode==='practice'?'연습 게임 · 목표 7.000초':'본게임 1회 · 목표 10.000초 · 상위 3명 선발');
  setText('screen-sw-target',(Number(sw.target_ms|| (sw.mode==='practice'?7000:10000))/1000).toFixed(3)+'초');
  show('screen-sw-collecting',collecting);show('screen-sw-results',!collecting);
  if(collecting){
    setText('screen-sw-message',`${sw.submitted} / ${sw.total}명 기록 제출 완료`);
    const names=sw.pending_names||[];
    const key=sw.round_id+JSON.stringify(names);
    if(key!==lastSwPendingKey){
      const wrap=$('screen-sw-pending');wrap.replaceChildren();
      names.forEach(n=>wrap.append(node('span','arrival-chip pending-pop',n)));
      if(!names.length)wrap.append(node('span','roster-empty','전원이 기록을 제출했습니다!'));
      lastSwPendingKey=key;
    }
  }else{
    const wrap=$('screen-sw-ranking');wrap.replaceChildren();
    const results=(sw.results||[]).slice(0,3);
    results.forEach(x=>wrap.append(node('div','screen-sw-rank',`${x.rank}위  ${x.nickname}  ·  ${(x.elapsed_ms/1000).toFixed(3)}초${x.winner?' 🏆':''}`)));
    if(!results.length)wrap.append(node('span','roster-empty','제출된 기록이 없습니다.'));
    setText('screen-sw-result-message',sw.mode==='practice'?'연습 결과입니다. 본게임에서는 모두 다시 시작합니다.':'🏆 최종 상위 3명 선정!');
  }
}


// 10단계 행사장 퀴즈 중계 · 현재 문제 공개 후에만 표시
let activeQuiz=false,quiz=null,quizFetchAt=0,quizLoading=false;
async function refreshQuiz(){
 if(!activeQuiz||!code||quizLoading)return;quizLoading=true;
 try{
   const {data,error}=await client.rpc('party_quiz_public_state',{p_join_code:code});
   if(error)throw error;if(!data||!activeQuiz)return;
   quiz=data;quizFetchAt=performance.now();renderQuiz();
 }catch(err){setText('screen-message','퀴즈 중계 업데이트 오류: '+failText(err));}
 finally{quizLoading=false;}
}
function quizLeft(){return quiz?Math.max(0,Number(quiz.seconds_remaining||0)-(performance.now()-quizFetchAt)/1000):0;}
function renderQuizClock(){
 if(!quiz||quiz.status!=='collecting')return;
 const s=quizLeft();setText('screen-quiz-timer',Math.ceil(s)+'초');
 $('screen-quiz-progress').style.width=`${Math.min(100,s/20*100)}%`;
}
function renderQuiz(){
 if(!quiz)return;
 const collecting=quiz.status==='collecting';
 setText('screen-quiz-round',quiz.mode==='practice'?'🎮 연습 문제 · 점수 미반영':`본게임 ${quiz.seq_no}/${quiz.main_count}번 문제`);
 show('screen-quiz-collecting',collecting);show('screen-quiz-results',!collecting);
 if(collecting){
   setText('screen-quiz-question',quiz.question);
   const options=$('screen-quiz-options');options.replaceChildren();
   (quiz.options||[]).forEach((x,i)=>options.append(node('div','quiz-display-option',`${i+1}. ${x}`)));
   setText('screen-quiz-message',`${quiz.answered} / ${quiz.total}명 답변 완료`);
   // 공개 API는 정답 공개 전 참가자별 제출 여부를 공개하지 않습니다.
   const wrap=$('screen-quiz-pending');wrap.replaceChildren();
   wrap.append(node('span','roster-empty',`${quiz.total-quiz.answered}명 응답 대기 중 · 정답은 아직 공개되지 않았습니다.`));
 }else{
   setText('screen-quiz-result-question',quiz.question);
   setText('screen-quiz-answer',`정답: ${quiz.correct_index+1}번 · ${quiz.options[quiz.correct_index]}`);
   setText('screen-quiz-explain',quiz.explanation||'');
   const votes=$('screen-quiz-votes');votes.replaceChildren();
   (quiz.options||[]).forEach((opt,i)=>{
     const count=Number((quiz.vote_counts||[]).find(x=>x.option===i)?.count||0);
     const line=node('div','quiz-vote-line'+(quiz.correct_index===i?' correct':''));
     line.append(node('span','quiz-vote-label',`${i+1}. ${opt}`));
     const track=node('div','quiz-vote-track');const fill=node('div','quiz-vote-fill');
     fill.style.width=`${quiz.answered?count/quiz.answered*100:0}%`;track.append(fill);line.append(track);
     line.append(node('span','',`${count}명`));votes.append(line);
   });
   setText('screen-quiz-leader-label',quiz.finished?'🏆 도전 원호벨! 최종 1·2·3위':'🏆 현재 상위 순위');
   const leaders=$('screen-quiz-leaders');leaders.replaceChildren();
   show('screen-quiz-leaders',!quiz.finished);
   show('screen-quiz-podium',!!quiz.finished);
   if(quiz.finished){
     const podium=$('screen-quiz-podium');podium.replaceChildren();
     (quiz.leaders||[]).slice(0,3).forEach((x,i)=>{
       const card=node('div',`quiz-podium-item quiz-podium-${i+1}`);
       card.append(node('span','quiz-podium-rank',`${x.rank}위`));
       card.append(node('strong','quiz-podium-name',x.nickname));
       card.append(node('span','quiz-podium-score',`${Number(x.points).toLocaleString('ko-KR')}점`));
       podium.append(card);
     });
   }else{
     (quiz.leaders||[]).slice(0,5).forEach(x=>leaders.append(node('div','screen-sw-rank',`${x.rank}위 · ${x.nickname} · ${x.points}점`)));
   }
 }
 renderQuizClock();
}


// 11단계 팀 줄다리기 공개 중계
async function refreshTug(){
 if(!activeTug||!code||loadingTug)return;loadingTug=true;
 try{const {data,error}=await client.rpc('party_tug_public_state',{p_join_code:code});
  if(error)throw error;if(!activeTug||!data)return;
  tug=data;tugFetchAt=performance.now();renderTug();
 }catch(err){setText('screen-message','셋이서 하나되어 중계 오류: '+failText(err));}
 finally{loadingTug=false;}
}
function tugStartLeft(){return tug?Number(tug.starts_in_ms||0)-(performance.now()-tugFetchAt):0;}
function tugEndLeft(){return tug?Number(tug.ends_in_ms||0)-(performance.now()-tugFetchAt):0;}
function renderTugClock(){
 if(!tug)return;
 const a=tugStartLeft(),b=tugEndLeft();
 const v=tug.status==='revealed'?'':a>3000?'준비':a>0?String(Math.max(1,Math.ceil(a/1000))):b>0?a>-650?'GO!':`${(b/1000).toFixed(1)}초`:'종료!';
 setText('screen-tug-clock',v);
}
function renderTug(){
 if(!tug)return;
 const practice=tug.mode==='practice';
 setText('screen-tug-mode',practice?'🎮 7초 연습 게임':'🏆 10초 본게임');
 const revealed=tug.status==='revealed';
 show('screen-tug-results',revealed);
 setText('screen-tug-progress',revealed?'':`${tug.participants}명이 ${tug.team_count}팀으로 대결 중!`);
 if(revealed){
  const wrap=$('screen-tug-top3');wrap.replaceChildren();
  (tug.top3||[]).forEach(t=>{
   const card=node('div','tug-rank-card');
   card.append(node('strong','tug-rank-title',`${t.rank}위 · ${t.team_no}팀 (${t.team_size}명)`));
   card.append(node('div','tug-rank-score',`${Number(t.scored_cm).toLocaleString('ko-KR')}cm`));
   const members=node('div','tug-rank-members');
   (t.members||[]).forEach(m=>members.append(node('span','tug-member-chip',`${m.nickname} ${m.cm.toLocaleString('ko-KR')}cm`)));
   card.append(members);
   card.append(node('small','',`실제 합계 ${t.raw_cm}cm${t.adjusted?' · 2인 팀 3인 환산 점수 적용':''}`));
   wrap.append(card);
  });
 }
 renderTugClock();
}


// 12단계 빙고 PC 중계: 단일 공개 1~25 숫자판. 개인별 무작위 판은 공개하지 않습니다.
async function refreshBingo(){
 if(!activeBingo||!code||bingoLoading)return;bingoLoading=true;
 try{
   const {data,error}=await client.rpc('party_bingo_public_state',{p_join_code:code});
   if(error)throw error;if(!data||!activeBingo)return;
   bingo=data;renderBingo();
 }catch(e){setText('screen-message','빙고 중계 오류: '+failText(e));}
 finally{bingoLoading=false;}
}
function renderBingo(){
 if(!bingo)return;
 const called=new Set(bingo.called_numbers||[]);
 const grid=$('screen-bingo-grid');grid.replaceChildren();
 for(let n=1;n<=25;n++){
   const cell=node('div','bingo-cell'+(called.has(n)?' is-called':''),String(n));
   if(called.has(n))cell.append(node('span','bingo-cross','×'));
   if(n===bingo.last_number)cell.classList.add('is-latest');
   grid.append(cell);
 }
 const finished=bingo.status==='finished';
 setText('screen-bingo-turn',finished?'🎉 최종 3명의 빙고가 확정됐습니다!':bingo.turn_nickname?`${bingo.turn_nickname}님의 숫자 선택 차례`:'모든 숫자 공개 · 빙고 버튼 접수 대기 중');
 setText('screen-bingo-progress',`선택된 숫자 ${bingo.called_count}/25 · 수상 접수 ${bingo.winner_count}/3명`);
 show('screen-bingo-results',finished);
 if(finished){
   const wrap=$('screen-bingo-podium');wrap.replaceChildren();
   (bingo.winners||[]).forEach(w=>{
     const card=node('div',`quiz-podium-item quiz-podium-${w.rank}`);
     card.append(node('span','quiz-podium-rank',`${w.rank}위`));
     card.append(node('strong','quiz-podium-name',w.nickname));
     wrap.append(card);
   });
 }
}

// 13단계: PC에서 닉네임 목록을 약 3바퀴 회전시키고 점차 느려지게 표시.
// 실제 당첨자는 서버에서 미리 뽑되, 발표 시각 전 공개 RPC는 당첨자 정보를 전혀 반환하지 않습니다.
function stopRaffleAnimation(){
 if(raffleFrame){cancelAnimationFrame(raffleFrame);raffleFrame=0;}
 raffleAnimation=null;
}
async function refreshRaffle(){
 if(!activeRaffle||!code||raffleLoading)return;raffleLoading=true;
 try{
  const {data,error}=await client.rpc('party_raffle_public_state',{p_join_code:code});
  if(error)throw error;if(!activeRaffle||!data)return;
  const newRound=data.draw_id!==raffle?.draw_id;
  raffle=data;raffleFetchAt=performance.now();
  if(newRound)stopRaffleAnimation();
  renderRaffle();
 }catch(e){setText('screen-message','행운권 중계 오류: '+failText(e));}
 finally{raffleLoading=false;}
}
function raffleAnimationTick(){
 if(!activeRaffle||!raffle||raffle.status!=='spinning'){stopRaffleAnimation();return;}
 const ms=Number(raffle.spin_duration_ms||7000);
 const left=Math.max(0,Number(raffle.milliseconds_until_reveal||0)-(performance.now()-raffleFetchAt));
 const fraction=Math.max(0,Math.min(1,(ms-left)/ms));
 const names=raffle.eligible_names||[];
 const turns=1-Math.pow(1-fraction,2.7);
 const step=Math.max(0,Math.floor(turns*names.length*3));
 raffleReelBoxes.forEach((el,i)=>{
   if(names.length)el.textContent=names[(step+i*11)%names.length];
 });
 setText('screen-raffle-progress',`🎱 ${raffle.draw_no}회차 · 발표까지 ${(left/1000).toFixed(1)}초`);
 if(left<=0){stopRaffleAnimation();if(!raffleRefreshPending){raffleRefreshPending=true;void refreshRaffle().finally(()=>{raffleRefreshPending=false;});}return;}
 raffleFrame=requestAnimationFrame(raffleAnimationTick);
}
function renderRaffle(){
 if(!raffle)return;
 setText('screen-raffle-round',`${raffle.draw_no}회차 · 이번 추첨 ${raffle.requested_count}명 · 남은 미당첨자 ${raffle.remaining_count}명`);
 const spinning=raffle.status==='spinning';show('screen-raffle-spin',spinning);show('screen-raffle-reveal',!spinning);
 if(spinning){
   if(!raffleAnimation||raffleAnimation.id!==raffle.draw_id){
     stopRaffleAnimation();raffleAnimation={id:raffle.draw_id};
     const grid=$('screen-raffle-slots');grid.replaceChildren();raffleReelBoxes=[];
     for(let i=0;i<Math.max(1,Math.min(16,raffle.requested_count||1));i++){
       const slot=node('div','raffle-slot-machine');slot.append(node('span','raffle-slot-label',`LUCKY ${i+1}`));
       const text=node('strong','raffle-slot-name','행운 추첨 중');slot.append(text);
       grid.append(slot);raffleReelBoxes.push(text);
     }
     raffleFrame=requestAnimationFrame(raffleAnimationTick);
   }
 }else{
   stopRaffleAnimation();
   const wrap=$('screen-raffle-winners');wrap.replaceChildren();
   (raffle.draw_winners||[]).forEach((w,i)=>{
     const item=node('div','raffle-winner-card');item.style.animationDelay=`${i*90}ms`;
     item.append(node('span','raffle-winner-rank',`${raffle.draw_no}회차 · 당첨 ${i+1}`),node('strong','',w.nickname));wrap.append(item);
   });
   setText('screen-raffle-progress',raffle.status==='finished'?'🎊 행운권 추첨이 종료됐습니다.':'🎊 추첨 완료! 다음 회차에는 기존 당첨자가 제외됩니다.');
 }
 const hist=$('screen-raffle-history');hist.replaceChildren();
 (raffle.all_winners||[]).forEach(w=>hist.append(node('span','raffle-history-chip',`${w.draw_no}회차 · ${w.nickname}`)));
}

// 14단계 · 전 게임 공통 공개형 16칸 상품판
const PRIZE_SCREEN_NAMES={rps:'가위바위보',stopwatch:'10초 맞추기',quiz:'도전 원호벨!',tug:'셋이서 하나되어',bingo:'빙고',raffle:'행운권 추첨'};
async function refreshPrize(){
 try{
  const {data,error}=await client.rpc('party_prize_public_state',{p_join_code:code});
  if(error)throw error;
  prize=data;
  if(data?.visible)renderPrizeScreen();
  return !!data?.visible;
 }catch(e){setText('screen-message','상품판 확인 오류: '+failText(e));return false;}
}
function showPrizePopup(prizeName){
 if(prizeAnimateTimer)clearTimeout(prizeAnimateTimer);
 // 연달아 상품을 공개해도 새 상품마다 3초 확대 시간을 다시 보장합니다.
 const popup=$('prize-center-pop');
 if(popup&&!popup.hidden){show('prize-center-pop',false);void popup.offsetWidth;}
 setText('prize-center-text',prizeName);
 show('prize-center-pop',true);
 prizeAnimateTimer=setTimeout(()=>{show('prize-center-pop',false);prizeAnimateTimer=null;},4000);
}
function renderPrizeScreen(){
 if(!prize?.visible)return;
 if(!prizeSeen){lastPrizeRevealNo=Number(prize.total_opened||0);prizeSeen=true;}
 const next=prize.next_winner;
 setText('screen-prize-game',`${PRIZE_SCREEN_NAMES[prize.game_key]||'게임'} · 상품 수상자 ${prize.winners?.length||0}명`);
 setText('screen-prize-current',next?`🎤 ${next.nickname}님 차례입니다!\n원하는 번호를 불러주세요!`:'🎊 이번 게임의 상품 수여가 모두 끝났습니다!');
 setText('screen-prize-progress',`공개한 상품 ${prize.total_opened} / 16개 · 남은 상품 ${prize.total_remaining}개`);
 const key=JSON.stringify({boxes:prize.boxes,winners:prize.winners,next});
 if(key!==lastPrizeKey){
  lastPrizeKey=key;
  const grid=$('screen-prize-grid');grid.replaceChildren();
  (prize.boxes||[]).forEach(b=>{
    const cell=node('div','prize-cell'+(b.opened?' prize-cell-open':''));
    cell.append(node('span','prize-cell-number',String(b.slot)));
    cell.append(node('strong',b.opened?'prize-cell-name':'prize-cell-mystery',b.opened?b.prize_name:'🎁'));
    if(b.opened)cell.append(node('small','prize-cell-winner',b.nickname||''));
    grid.append(cell);
  });
  const last=(prize.boxes||[]).filter(b=>b.opened).sort((a,b)=>(b.award_no||0)-(a.award_no||0))[0];
  show('screen-prize-reveal',!!last);
  if(last){setText('screen-prize-reveal',`🎉 ${last.nickname}님 · ${last.slot}번 · ${last.prize_name}!`);if(Number(last.award_no||0)>lastPrizeRevealNo){showPrizePopup(last.prize_name);lastPrizeRevealNo=Number(last.award_no||0);}}
  const winners=$('screen-prize-winners');winners.replaceChildren();
  (prize.winners||[]).forEach(w=>winners.append(node('span','prize-roster-chip'+(w.awarded?' is-awarded':''),`${w.rank}위 ${w.nickname}${w.awarded?' ✓':''}`)));
 }
}

document.addEventListener('DOMContentLoaded',initialize);
})();
