/* WONHO PLAY 8단계 참가자 화면 - 입장/대기실/10초 가위바위보 */
(() => {
'use strict';
const W=window.WONHO,{ $,setText,show,node,notice,failText,storage,validCode,currentCode }=W;
const HAND=['✌️ 가위','✊ 바위','✋ 보'];
const {PRESENT,setGameIcon,setGameIntro}=W;
let connectFailures=0;
let client,session=null,me=null,joinCode='',pollTimer=null,eventChannel=null,rpsTimer=null;
let loading=false,previousRoster='',rps=null,fetchAt=0,selecting=false,autoSentFor='';
let sw=null,swFetchAt=0,swRoundId='',swStartMono=0,swSubmitting=false;
let bingo=null,bingoFetchAt=0,bingoBusy=false,bingoLoading=false;
let raffle=null,raffleLoading=false;
let tug=null,tugFetchAt=0,tugRoundId='',tugTaps=0,tugSentTaps=0,tugSending=false,tugFinalSent=false,tugLoading=false,tugLastFlush=0;
function cleanup(){
  if(pollTimer){clearInterval(pollTimer);pollTimer=null;}
  if(rpsTimer){clearInterval(rpsTimer);rpsTimer=null;}
  if(eventChannel){client.removeChannel(eventChannel);eventChannel=null;}
}
function setError(m){setText('join-message',m||'');}
async function rpc(name,args){const {data,error}=await client.rpc(name,args);if(error)throw error;return data;}
async function preview(){
  if(!validCode(joinCode)){
    setText('join-event-title','유효한 행사 QR코드가 필요합니다');setError('사회자가 공유한 QR코드로 접속하세요.');return null;
  }
  const data=await rpc('party_event_preview',{p_join_code:joinCode});
  if(!data){setText('join-event-title','행사를 찾을 수 없습니다');setError('행사 주소를 확인하세요.');return null;}
  setText('join-event-title',data.title);
  const allow=data.status==='waiting';$('nickname').disabled=!allow;$('join-button').disabled=!allow;
  if(!allow)setError('신규 참가자 입장이 마감되었습니다. 이전에 참가한 기기라면 자동 복구를 시도합니다.');
  return data;
}
async function initialize(){
  client=W.createClient();if(!client)return;
  joinCode=currentCode();$('join-form').addEventListener('submit',join);
  $('sw-stop').addEventListener('click',submitStopwatch);
  $('bingo-claim').addEventListener('click',claimBingo);
  $('tug-touch').addEventListener('pointerdown',tapTug);
  $('tug-touch').addEventListener('click',e=>{if(e.detail===0)tapTug(e);});
  for(const btn of document.querySelectorAll('[data-rps-choice]')){
    btn.addEventListener('click',()=>choose(Number(btn.dataset.rpsChoice)));
  }
  try{
    const result=await preview();if(!result)return;
    const {data,error}=await client.auth.getSession();if(error)throw error;session=data.session;
    if(session&&storage.get('wonho_participant_code')===joinCode){
      const id=storage.get('wonho_participant_event')||'00000000-0000-0000-0000-000000000000';
      const {data:mine,error:mineError}=await client.from('party_participants')
        .select('id,event_id,nickname').eq('user_id',session.user.id).eq('event_id',id).maybeSingle();
      if(!mineError&&mine){me=mine;await enterLobby();return;}
    }
    notice('');
  }catch(err){setError('행사 연결 오류: '+failText(err));}
}
async function join(e){
  e.preventDefault();if(loading)return;loading=true;$('join-button').disabled=true;setError('참가 등록 중…');
  try{
    const nickname=$('nickname').value.trim().replace(/\s+/g,' ');
    if(nickname.length<2||nickname.length>16)throw Error('닉네임은 2~16자로 입력해 주세요.');
    if(!session){const result=await client.auth.signInAnonymously();if(result.error)throw result.error;session=result.data.session;}
    const id=await rpc('party_join_event',{p_join_code:joinCode,p_nickname:nickname});
    const {data,error}=await client.from('party_participants').select('id,event_id,nickname').eq('id',id).single();
    if(error)throw error;me=data;
    storage.set('wonho_participant_code',joinCode);storage.set('wonho_participant_event',me.event_id);
    setError('');await enterLobby();
  }catch(err){setError('참가 실패: '+failText(err));$('join-button').disabled=false;}
  finally{loading=false;}
}
async function enterLobby(){
  if(!me)return;cleanup();show('join-panel',false);show('lobby-panel',true);
  setText('player-name',me.nickname);notice('');previousRoster='';
  await refresh();
  eventChannel=client.channel('guest-event-8-'+me.event_id)
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'party_events',filter:'id=eq.'+me.event_id},()=>refresh())
    .subscribe();
  pollTimer=setInterval(refresh,2500);
  rpsTimer=setInterval(()=>{renderClock();renderSwClock();renderQuizClock();renderTugClock();renderBingoClock();if(rps&&rps.status==='collecting'){
    // 새 라운드마다 카운트다운을 서버 기준으로 새로 받아옵니다.
    if(performance.now()-fetchAt>1900)refreshRps();
  }},120);
}
function drawRoster(names){
  const key=JSON.stringify(names);if(previousRoster===key)return;previousRoster=key;
  const wrap=$('lobby-roster');wrap.replaceChildren();
  names.forEach((name,i)=>{
    const chip=node('span','nickname-chip'+(name===me?.nickname?' is-me':''),name);
    chip.setAttribute('aria-label',`${i+1}번째 참가자 ${name}`);wrap.append(chip);
  });
  if(!names.length)wrap.append(node('span','roster-empty','첫 참가자를 기다리는 중…'));
}
async function refresh(){
  if(!me)return;
  try{
    const data=await rpc('party_lobby_snapshot',{p_join_code:joinCode});
    if(!data){notice('대기실 접속 권한을 확인할 수 없습니다.','error');return;}
    notice('');setText('lobby-event-title',data.title);
    const names=Array.isArray(data.nicknames)?data.nicknames:[];
    setText('lobby-count',data.participant_count??names.length);drawRoster(names);
    const ended=data.status==='ended';
    let announcement=null;
    if(!ended&&data.game_phase==='waiting'){try{announcement=await rpc('party_game_announcement',{p_join_code:joinCode});}catch(e){console.warn('게임 안내 조회 문제',e);}}
    const playing=!ended&&!!data.game_key&&['collecting','revealing','results'].includes(data.game_phase);
    show('guest-ended',ended);show('guest-announcement',!!announcement&&!playing);
    show('guest-running',playing);show('guest-waiting',!ended&&!playing&&!announcement);
    setText('lobby-kicker',ended?'THANK YOU':'WELCOME');
    if(announcement){setGameIcon($('guest-intro-icon'),announcement.game_key);setText('guest-intro-title',PRESENT[announcement.game_key]?.name||announcement.game_key);setGameIntro($('guest-intro-sentences'),announcement.game_key);} 
    if(playing){
      setText('guest-game-title',PRESENT[data.game_key]?.name||data.game_title);setGameIcon($('guest-game-icon'),data.game_key);
      const isRps=data.game_key==='rps';
      const isSw=data.game_key==='stopwatch';
      const isQuiz=data.game_key==='quiz';
      const isTug=data.game_key==='tug';
      const isBingo=data.game_key==='bingo';
      const isRaffle=data.game_key==='raffle';
      show('guest-rps',isRps);show('guest-stopwatch',isSw);show('guest-quiz',isQuiz);show('guest-tug',isTug);show('guest-bingo',isBingo);show('guest-raffle',isRaffle);show('guest-generic',!isRps&&!isSw&&!isQuiz&&!isTug&&!isBingo&&!isRaffle);
      if(isRps)await refreshRps();else rps=null;
      if(isSw)await refreshSw();else sw=null;
      if(isQuiz)await refreshQuiz();else quiz=null;
      if(isTug)await refreshTug();else tug=null;
      if(isBingo)await refreshBingo();else bingo=null;
      if(isRaffle)await refreshRaffle();else raffle=null;
    }else {rps=null;sw=null;quiz=null;tug=null;bingo=null;raffle=null;}
    if(ended)notice('');
    connectFailures=0;notice('');
  }catch(err){connectFailures++;if(connectFailures>=3)notice('연결이 불안정합니다. 자동으로 다시 연결하고 있습니다.','error');}
}
let fetchingRps=false;
async function refreshRps(){
  if(!me||fetchingRps)return;fetchingRps=true;
  try{
    const data=await rpc('party_rps_player_state',{p_join_code:joinCode});
    if(!data){rps=null;return;}
    const changed=data.round_id!==rps?.round_id;
    rps=data;fetchAt=performance.now();
    if(changed)autoSentFor='';
    renderRps();
  }catch(err){console.warn('가위바위보 상태 재조회:',failText(err));}
  finally{fetchingRps=false;}
}
function left(){return rps?Math.max(0,Number(rps.seconds_remaining||0)-(performance.now()-fetchAt)/1000):0;}
function renderClock(){
  if(!rps||rps.status!=='collecting')return;
  const secs=left();setText('rps-countdown',Math.ceil(secs)+'초');
  $('rps-countdown-fill').style.width=`${(secs/10)*100}%`;
  if(secs<=0){
    document.querySelectorAll('[data-rps-choice]').forEach(b=>b.disabled=true);
    if(rps.eligible&&!rps.submitted&&autoSentFor!==rps.round_id&&!selecting){
      autoSentFor=rps.round_id;void choose(null);
    }
  }
}
function renderRps(){
  if(!rps)return;
  const practice=rps.mode==='practice';
  setText('rps-player-round',practice?'연습 게임 (탈락 없음)':`본게임 ${rps.round_number}라운드${rps.attempt_no>1?` · 재경기 ${rps.attempt_no}회차`:''}`);
  setText('rps-player-eligible',`이번 라운드 ${rps.total}명 참가`);
  const collecting=rps.status==='collecting';
  const out=!practice&&!rps.replay_required&&(collecting?!rps.eligible:!rps.my_passed);
  show('rps-spectator',out);
  show('rps-player-collecting',collecting&&!out);
  show('rps-player-results',!collecting&&!out);
  if(out){setText('rps-spectator-status',rps.final_three?'🏆 최종 3명의 수상자가 결정됐습니다! 다음 게임을 기다려 주세요.':`현재 본게임 ${rps.round_number}라운드 · 남은 참가자 ${rps.total}명`);}
  const canChoose=collecting&&rps.eligible&&!rps.submitted&&left()>0&&!selecting;
  document.querySelectorAll('[data-rps-choice]').forEach(b=>b.disabled=!canChoose);
  if(collecting){
    if(!rps.eligible)setText('rps-player-message','이전 라운드에서 탈락했습니다. 다음 게임까지 관전해 주세요.');
    else if(rps.submitted)setText('rps-player-message',`선택 완료: ${HAND[rps.my_choice]}. 결과 공개를 기다려 주세요.`);
    else if(left()<=0)setText('rps-player-message','시간이 종료되었습니다. 서버가 자동으로 선택합니다.');
    else setText('rps-player-message','10초 안에 가위·바위·보를 선택해 주세요.');
  }else{
    setText('rps-my-hand',rps.my_choice===null?'—':HAND[rps.my_choice]);
    setText('rps-host-hand',HAND[rps.host_choice]);
    if(practice)setText('rps-player-result-text',rps.eligible?(rps.my_passed?'연습 통과! 본게임에서는 모두 다시 시작합니다.':'연습에서는 탈락하지 않습니다. 본게임을 기다려 주세요.'):'연습 종료');
    else if(rps.final_three)setText('rps-player-result-text',rps.my_passed?'🏆 최종 3인에 선정되었습니다!':'최종 우승자 3명이 결정되었습니다.');
    else if(rps.replay_required)setText('rps-player-result-text','생존자가 3명보다 적어 직전 라운드 전원이 재경기합니다.');
    else if(!rps.eligible)setText('rps-player-result-text','이번 라운드에서 탈락했습니다. 다음 게임을 기다려 주세요.');
    else setText('rps-player-result-text',rps.my_passed?'🎉 통과! 다음 라운드를 기다려 주세요.':'이번 라운드에서 탈락했습니다. 다음 게임을 기다려 주세요.');
  }
  renderClock();
}
async function choose(value){
  if(!rps||!rps.eligible||rps.status!=='collecting'||rps.submitted||selecting)return;
  if(value!==null&&left()<=0)return;
  selecting=true;document.querySelectorAll('[data-rps-choice]').forEach(b=>b.disabled=true);
  setText('rps-player-message',value===null?'시간 종료 · 자동 선택 중…':'선택을 제출하는 중…');
  try{
    const result=await rpc('party_rps_choose',{p_round_id:rps.round_id,p_choice:value});
    // 서버 결과 우선, 다른 기기나 새로고침 이후에도 동일한 손이 복원됩니다.
    rps.submitted=true;rps.my_choice=result.choice;
    setText('rps-player-message',`선택 완료: ${HAND[result.choice]} · 결과를 기다려 주세요.`);
    await refreshRps();
  }catch(err){
    setText('rps-player-message','선택 처리: '+failText(err));
    await refreshRps();
  }finally{selecting=false;renderRps();}
}

// 9단계 시간을 잡아라. 각 참가자의 화면 표시 시점부터 monotonic clock으로 잽니다.
// 공정한 상대 순위는 외부 서버 왕복 지연을 배제하지만, 브라우저에서 기록 조작 완전 차단은 불가능합니다.
let loadingSw=false;
async function refreshSw(){
  if(!me||loadingSw)return;loadingSw=true;
  try{
    const data=await rpc('party_stopwatch_player_state',{p_join_code:joinCode});
    if(!data){sw=null;return;}
    if(data.round_id!==swRoundId){
      swRoundId=data.round_id;swSubmitting=false;
      const key='wonho_stopwatch_start_'+swRoundId;
      let first=Number(storage.get(key));
      if(!Number.isFinite(first)||first<=0||first>Date.now()+5000){first=Date.now();storage.set(key,first);}
      // 새로고침은 로컬 저장된 시작 시각을 이용해 대략 복구합니다.
      swStartMono=performance.now()-Math.max(0,Date.now()-first);
    }
    sw=data;swFetchAt=performance.now();renderSw();
  }catch(err){setText('sw-player-message','게임 연결 오류: '+failText(err));}
  finally{loadingSw=false;}
}
function swTime(){return Math.max(0,Math.round(performance.now()-swStartMono));}
function renderSwClock(){
  if(!sw)return;
  const collecting=sw.status==='collecting',ms=swTime(),secondsLeft=Math.max(0,Number(sw.seconds_remaining||0)-(performance.now()-swFetchAt)/1000);
  const cutoff=collecting&&(secondsLeft<=0||ms>15000);
  $('sw-stop').disabled=!collecting||sw.submitted||swSubmitting||cutoff;
  if(collecting){
    setText('sw-remaining','15초 뒤에 자동으로 종료됩니다.');
    setText('sw-player-message',sw.submitted?'기록 제출 완료! 결과 공개를 기다려 주세요.':cutoff?'기록 제출 시간이 종료됐습니다.':swSubmitting?'기록 제출 중…':'');
  }
}
function renderSw(){
  if(!sw)return;
  const collecting=sw.status==='collecting';
  setText('sw-player-round',sw.mode==='practice'?'연습 게임 · 목표 7.000초':'본게임 1회 · 목표 10.000초');
  setText('sw-player-target',(Number(sw.target_ms|| (sw.mode==='practice'?7000:10000))/1000).toFixed(3)+'초');
  show('sw-player-collecting',collecting);show('sw-player-results',!collecting);
  if(collecting){
    show('sw-player-submitted',sw.submitted);
    if(sw.submitted)setText('sw-player-submitted','기록 제출 완료! 결과 공개를 기다려 주세요.');
    renderSwClock();
  }else{
    const v=sw.my_elapsed_ms;
    setText('sw-player-result-record',v==null?'미제출':(v/1000).toFixed(3)+'초');
    setText('sw-player-result-info',v==null?'이번 회차에 기록을 제출하지 않았습니다.':(sw.mode==='main'&&sw.my_winner?'🏆 최종 수상자입니다!':''));
    setText('sw-player-message','');
  }
}
async function submitStopwatch(){
  if(!sw||sw.status!=='collecting'||sw.submitted||swSubmitting)return;
  const elapsed=swTime();
  if(elapsed>15000){setText('sw-player-message','15초가 지나 기록 제출 시간이 종료됐습니다.');return;}
  swSubmitting=true;$('sw-stop').disabled=true;
  try{
    const result=await rpc('party_stopwatch_submit',{p_round_id:sw.round_id,p_elapsed_ms:elapsed});
    sw.submitted=true;sw.my_elapsed_ms=result.elapsed_ms;renderSw();
    await refreshSw();
  }catch(err){setText('sw-player-message','기록 제출 오류: '+failText(err));await refreshSw();}
  finally{swSubmitting=false;renderSw();}
}


// 10단계 AI 퀴즈 · 1문항당 20초, 참가자별 답변 1회, 서버 채점
let quiz=null,quizFetchAt=0,quizSubmitting=false,quizLoading=false;
async function refreshQuiz(){
 if(!me||quizLoading)return;quizLoading=true;
 try{
   const result=await rpc('party_quiz_player_state',{p_join_code:joinCode});
   if(!result){quiz=null;return;}
   quiz=result;quizFetchAt=performance.now();renderQuiz();
 }catch(err){setText('quiz-player-message','퀴즈 연결 오류: '+failText(err));}
 finally{quizLoading=false;}
}
function quizLeft(){return quiz?Math.max(0,Number(quiz.seconds_remaining||0)-(performance.now()-quizFetchAt)/1000):0;}
function renderQuizClock(){
 if(!quiz||quiz.status!=='collecting')return;
 const seconds=quizLeft();
 setText('quiz-player-timer',Math.ceil(seconds)+'초');
 $('quiz-player-progress').style.width=`${Math.min(100,seconds/20*100)}%`;
 document.querySelectorAll('[data-quiz-choice]').forEach(b=>b.disabled=quiz.submitted||quizSubmitting||seconds<=0);
 if(seconds<=0&&!quiz.submitted)setText('quiz-player-message','20초가 지났습니다. 이번 문제는 미응답 처리됩니다.');
}
function renderQuiz(){
 if(!quiz)return;
 const collecting=quiz.status==='collecting';
 setText('quiz-player-round',quiz.mode==='practice'?'🎮 연습 문제 · 점수 미반영':`본게임 ${quiz.seq_no}/${quiz.main_count}번 문제`);
 show('quiz-player-collecting',collecting);show('quiz-player-results',!collecting);show('quiz-player-final',!collecting&&quiz.mode==='main'&&!!quiz.finished);
 if(collecting){
   setText('quiz-player-question',quiz.question);
   const container=$('quiz-player-options');container.replaceChildren();
   (quiz.options||[]).forEach((choice,i)=>{
     const b=node('button','quiz-choice-btn'+(quiz.my_choice===i?' is-chosen':''),`${i+1}. ${choice}`);
     b.type='button';b.dataset.quizChoice=String(i);
     b.disabled=quiz.submitted||quizSubmitting||quizLeft()<=0;
     b.addEventListener('click',()=>submitQuiz(i));container.append(b);
   });
   setText('quiz-player-message',quiz.submitted?`답변 제출 완료! ${quiz.my_choice+1}번을 선택했습니다.`:'정답일 때 빠르게 제출할수록 100~200점을 얻습니다. 한 번 제출하면 변경할 수 없습니다.');
   renderQuizClock();
 }else{
   setText('quiz-player-answer',`정답: ${quiz.correct_index+1}번 · ${quiz.options[quiz.correct_index]}`);
   setText('quiz-player-explain',quiz.explanation||'해설이 없습니다.');
   const mine=quiz.my_choice==null?'미응답':quiz.my_correct?'정답! 🎉':'이번 문제는 오답입니다.';
   setText('quiz-player-outcome',quiz.mode==='practice'?`연습 결과: ${mine}`:`${mine} · 이번 문제 +${Number(quiz.my_earned_points||0)}점${quiz.my_correct&&quiz.my_response_ms!=null?` · 응답 ${(quiz.my_response_ms/1000).toFixed(3)}초`:''}`);
   setText('quiz-player-points',quiz.mode==='practice'?'연습 문제는 점수에 반영되지 않습니다.':`현재 누적 ${quiz.my_points||0}점 · ${quiz.my_correct_count||0}문항 정답${quiz.finished?' · 본게임 종료!':''}`);
   show('quiz-player-final',!!quiz.finished&&quiz.mode==='main');
   if(quiz.finished&&quiz.mode==='main'){
     setText('quiz-player-final-rank',`${quiz.my_rank??'-'}위 / ${quiz.total}명`);
     setText('quiz-player-final-score',`${Number(quiz.my_points||0).toLocaleString('ko-KR')}점`);
   }
 }
}
async function submitQuiz(choice){
 if(!quiz||quiz.status!=='collecting'||quiz.submitted||quizSubmitting||quizLeft()<=0)return;
 quizSubmitting=true;document.querySelectorAll('[data-quiz-choice]').forEach(b=>b.disabled=true);
 setText('quiz-player-message','답변 제출 중…');
 try{
   const result=await rpc('party_quiz_submit',{p_round_id:quiz.round_id,p_choice:choice});
   quiz.submitted=result.choice!=null;quiz.my_choice=result.choice;renderQuiz();
   await refreshQuiz();
 }catch(err){setText('quiz-player-message','답변 오류: '+failText(err));await refreshQuiz();}
 finally{quizSubmitting=false;renderQuiz();}
}


// 11단계 줄다리기: 터치는 휴대전화에서 즉각 반영, 서버에는 약 1.7초마다 누적 기록만 전송.
async function refreshTug(){
 if(!me||tugLoading)return;tugLoading=true;
 try{
  const d=await rpc('party_tug_player_state',{p_join_code:joinCode});
  if(!d){tug=null;return;}
  if(d.round_id!==tugRoundId){
   tugRoundId=d.round_id;tugFinalSent=false;tugSending=false;tugLastFlush=0;
   tugTaps=Math.max(Number(d.my_saved_taps||0),Number(storage.get('wonho_tug_'+tugRoundId)||0));
   tugSentTaps=Number(d.my_saved_taps||0);
  }else {tugSentTaps=Math.max(tugSentTaps,Number(d.my_saved_taps||0));tugTaps=Math.max(tugTaps,tugSentTaps);}
  tug=d;tugFetchAt=performance.now();renderTug();
 }catch(err){setText('tug-player-message','셋이서 하나되어 연결 오류: '+failText(err));}
 finally{tugLoading=false;}
}
function tugStartLeft(){return tug?Number(tug.starts_in_ms||0)-(performance.now()-tugFetchAt):0;}
function tugEndLeft(){return tug?Number(tug.ends_in_ms||0)-(performance.now()-tugFetchAt):0;}
function tugCanTap(){return tug&&tug.status==='collecting'&&tugStartLeft()<=0&&tugEndLeft()>0;}
function tapTug(e){
 if(e.cancelable)e.preventDefault();
 if(!tugCanTap())return;
 tugTaps++;storage.set('wonho_tug_'+tugRoundId,tugTaps);
 setText('tug-my-cm',`${(tugTaps*5).toLocaleString('ko-KR')}cm`);
 setText('tug-my-taps',`(${tugTaps}회)`);
 $('tug-rope').style.setProperty('--rope-pull',Math.min(220,tugTaps*2)+'px');
 if(tugTaps%4===0&&navigator.vibrate)navigator.vibrate(7);
}
async function flushTug(final=false){
 if(!tug||tug.status!=='collecting'||tugSending)return;
 if(!final&&tugTaps<=tugSentTaps)return;
 if(tugStartLeft()>0||tugEndLeft() < -2900)return;
 tugSending=true;const id=tug.round_id,count=tugTaps;
 try{const r=await rpc('party_tug_submit',{p_round_id:id,p_total_taps:count});
  if(tugRoundId===id){tugSentTaps=Math.max(tugSentTaps,Number(r.taps||0));if(final&&tugTaps<=tugSentTaps)tugFinalSent=true;}
 }catch(err){
  if(tugRoundId===id)setText('tug-player-message','기록 전송 문제: '+failText(err));
 }finally{tugSending=false;tugLastFlush=performance.now();}
}
function renderTugClock(){
 if(!tug)return;
 const a=tugStartLeft(),b=tugEndLeft(),collecting=tug.status==='collecting';
 const active=collecting&&a<=0&&b>0;
 $('tug-touch').disabled=!active;
 let t='완료';
 if(collecting){
  if(a>3000)t='준비';else if(a>0)t=String(Math.max(1,Math.ceil(a/1000)));
  else if(b>0)t=a>-650?'GO!':`${(b/1000).toFixed(1)}초`;
  else t='종료!';
 }
 setText('tug-countdown',t);
 setText('tug-arena-caption',active?'터치할 때마다 5cm!':a>0?'3 · 2 · 1 · GO!':collecting?'기록을 합산하고 있습니다':'게임 종료');
 if(collecting){
  if(active){
   if(performance.now()-tugLastFlush>1700+(Number(tug.team_no)||1)*7)void flushTug(false);
  }else if(b<=0&&!tugFinalSent&&!tugSending){void flushTug(true);}
 }
}
function renderTug(){
 if(!tug)return;
 const practice=tug.mode==='practice';
 setText('tug-player-mode',practice?'🎮 7초 연습 게임':'🏆 10초 본게임');
 setText('tug-team-title',`${tug.team_no}팀 · ${tug.team_size}명`);
 setText('tug-teammates','팀원: '+(tug.teammates||[]).join(' · '));
 $('tug-arena').style.setProperty('--team-rope-color', ['#9bd9ff','#ffac83','#ffe28b','#82e9b2','#caacff','#ff9fc6','#a6d1e9','#ffbb6c'][Math.abs(Number(tug.team_no||1)-1)%8]);
 setText('tug-my-cm',`${(tugTaps*5).toLocaleString('ko-KR')}cm`);
 setText('tug-my-taps',`(${tugTaps}회)`);
 $('tug-rope').style.setProperty('--rope-pull',Math.min(220,tugTaps*2)+'px');
 const revealed=tug.status==='revealed';show('tug-player-results',revealed);
 show('tug-arena',!revealed);
 if(revealed){
  const tm=tug.my_team;if(!tm)return;
  const wr=$('tug-my-team-results');wr.replaceChildren();
  (tm.members||[]).forEach(m=>wr.append(node('div','tug-member-row',`${m.nickname} · ${m.taps}회 · ${m.cm.toLocaleString('ko-KR')}cm`)));
  setText('tug-my-team-total',`팀 실제 합계 ${tm.raw_cm.toLocaleString('ko-KR')}cm${tm.adjusted?` · 3인 환산 ${tm.scored_cm.toLocaleString('ko-KR')}cm`:''}`);
  setText('tug-my-team-rank',`${practice?'연습':'본게임'} ${tm.rank}위 / ${tug.team_count}팀 · ${tm.rank<=3?'🏆 상위 3팀!':'수고하셨습니다!'}`);
  setText('tug-player-message','팀원별 길이와 순위를 확인하세요.');
 }else setText('tug-player-message',tugStartLeft()>0?'팀원과 함께 시작 카운트다운을 기다려 주세요.':tugEndLeft()>0?'흰색 줄을 최대한 많이 터치하세요!':'게임 종료 · 마지막 기록을 서버에 전송하고 있습니다.');
 renderTugClock();
}


// 12단계 빙고: 숫자 선택을 서버에서 확인하며 참가자별 고유 판은 자신에게만 반환됩니다.
async function refreshBingo(){
 if(!me||bingoLoading)return;bingoLoading=true;
 try{
  const d=await rpc('party_bingo_player_state',{p_join_code:joinCode});
  if(!d){bingo=null;return;}
  bingo=d;bingoFetchAt=performance.now();renderBingo();
 }catch(e){setText('bingo-player-feedback','빙고 연결 오류: '+failText(e));}
 finally{bingoLoading=false;}
}
function bingoTimeLeft(){return bingo?Math.max(0,Number(bingo.turn_seconds_left||0)*1000-(performance.now()-bingoFetchAt)):0;}
function renderBingoClock(){
 if(!bingo||bingo.status==='finished')return;
 if(bingo.my_turn){
   setText('bingo-player-turn',`✨ 내 차례입니다! 남은 ${Math.ceil(bingoTimeLeft()/1000)}초`);
   const locked=bingoTimeLeft()<=0||bingoBusy;
   document.querySelectorAll('[data-bingo-number]').forEach(b=>{
     b.disabled=locked||b.dataset.bingoCalled==='true';
   });
 }
}
function renderBingo(){
 if(!bingo||!Array.isArray(bingo.board))return;
 const finished=bingo.status==='finished',mine=bingo.my_turn&&!finished,claimed=bingo.claimed_rank!=null;
 setText('bingo-player-turn',finished?'🏆 경기 종료! 1·2·3위가 확정됐습니다.':
   claimed?'빙고 접수가 완료됐습니다. 다른 참가자의 경기가 진행 중입니다.':
   mine?'✨ 내 차례입니다! 번호를 선택하세요.':
   bingo.turn_nickname?`${bingo.turn_nickname}님이 번호를 선택합니다.`:'모든 숫자가 공개됐습니다. 빙고 완성을 확인하세요.');
 const grid=$('bingo-player-grid');grid.replaceChildren();
 grid.classList.toggle('bingo-your-turn',mine&&bingoTimeLeft()>0);
 const called=new Set(bingo.called_numbers||[]);
 (bingo.board||[]).forEach(n=>{
   const selected=called.has(n),b=node('button','bingo-cell'+(selected?' is-called':''),String(n));
   b.type='button';b.dataset.bingoNumber=String(n);b.dataset.bingoCalled=selected?'true':'false';
   b.disabled=!mine||selected||bingoBusy||bingoTimeLeft()<=0;
   b.setAttribute('aria-label',`${n}번 ${selected?'선택됨':'선택되지 않음'}`);
   if(selected)b.append(node('span','bingo-cross','×'));
   else if(mine)b.addEventListener('click',()=>chooseBingo(n));
   grid.append(b);
 });
 setText('bingo-player-lines',`완성 ${bingo.completed_lines}줄 (빙고 기준 3줄)${bingo.completed_lines>=3?' · 빙고 가능!':''}`);
 setText('bingo-player-count',`선택된 숫자 ${bingo.called_count}/25`);
 const canClaim=bingo.can_claim&&!bingoBusy&&!finished;
 show('bingo-claim',canClaim);$('bingo-claim').disabled=!canClaim;
 const result=$('bingo-player-result');result.replaceChildren();show('bingo-player-result',finished||claimed);
 if(claimed)result.append(node('strong','',`🎉 빙고 ${bingo.claimed_rank}위 접수 성공!`));
 if(finished){
   const heading=node('h3','','🏆 최종 수상자');result.append(heading);
   (bingo.winners||[]).forEach(w=>result.append(node('div','sw-rank-line',`${w.rank}위 · ${w.nickname}`)));
   if(!claimed)result.append(node('p','help','상위 3명의 빙고 접수가 완료되어 경기가 종료됐습니다.'));
 }
 setText('bingo-player-help',finished?'모든 참가자의 경기가 종료됐습니다.':claimed?'번호 선택과 빙고 접수가 잠겼습니다.':mine?'깜빡이는 빙고판에서 아직 X가 없는 숫자를 눌러 주세요.':`숫자는 모든 참가자의 빙고판에서 함께 X 표시됩니다. ${bingo.winner_count}/3명 수상 접수`);
 renderBingoClock();
}
async function chooseBingo(n){
 if(!bingo||!bingo.my_turn||bingo.status!=='collecting'||bingoBusy)return;
 bingoBusy=true;renderBingo();setText('bingo-player-feedback',`${n}번을 선택 중…`);
 try{
   await rpc('party_bingo_choose',{p_round_id:bingo.round_id,p_number:n});
   setText('bingo-player-feedback',`${n}번이 모든 참가자에게 공개됐습니다.`);await refreshBingo();
 }catch(e){setText('bingo-player-feedback','번호 선택 오류: '+failText(e));await refreshBingo();}
 finally{bingoBusy=false;renderBingo();}
}
async function claimBingo(){
 if(!bingo||!bingo.can_claim||bingo.status!=='collecting'||bingoBusy)return;
 bingoBusy=true;renderBingo();setText('bingo-player-feedback','빙고 순위를 서버에서 확정 중…');
 try{
   const r=await rpc('party_bingo_claim',{p_round_id:bingo.round_id});
   setText('bingo-player-feedback',`빙고 접수 성공! 서버 확정 ${r.rank}위`);await refreshBingo();
 }catch(e){setText('bingo-player-feedback','빙고 접수 실패: '+failText(e));await refreshBingo();}
 finally{bingoBusy=false;renderBingo();}
}

// 추첨 당첨 사실은 서버의 발표 시각이 지난 후에만 휴대전화에서 조회 가능합니다.
async function refreshRaffle(){
 if(!me||raffleLoading)return;raffleLoading=true;
 try{
   const d=await rpc('party_raffle_player_state',{p_join_code:joinCode});
   raffle=d;renderRaffle();
 }catch(e){setText('raffle-player-message','추첨 결과 확인 오류: '+failText(e));}
 finally{raffleLoading=false;}
}
function renderRaffle(){
 if(!raffle)return;
 const won=raffle.my_win;
 show('raffle-player-congrats',!!won);
 if(won){
   setText('raffle-player-prize',`${won.draw_no}회차 행운권에 당첨되었습니다!`);
   setText('raffle-player-message','🎉 행운의 주인공입니다!');
 }else if(raffle.status==='spinning'){
   setText('raffle-player-message',`${raffle.draw_no}회차 추첨 중! 중계 화면을 확인해 주세요.`);
 }else setText('raffle-player-message','다음 추첨의 행운을 기대해 주세요!');
 setText('raffle-player-remaining',`남은 미당첨자 ${raffle.remaining_count}명`);
 const wrap=$('raffle-player-history');wrap.replaceChildren();
 (raffle.all_winners||[]).forEach(w=>wrap.append(node('span','raffle-history-chip',`${w.draw_no}회차 · ${w.nickname}`)));
}

document.addEventListener('DOMContentLoaded',initialize);
})();
