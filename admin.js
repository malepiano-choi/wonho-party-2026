/* WONHO PLAY 8단계 사회자 화면: 서버 판정 가위바위보, 연습 1회, 최종 3명 */
(() => {
'use strict';
const W=window.WONHO,{ $,setText,show,node,storage,failText,notice }=W;
const GAMES=[
  {key:'rps',name:'가위바위보',icon:'✊',desc:'연습 → 본게임 → 최종 3명'},
  {key:'stopwatch',name:'10초 맞추기',icon:'⏱️',desc:'7초 연습 · 10초 본게임 · 상위 3명'},
  {key:'quiz',name:'도전 원호벨!',icon:'🔔',desc:'OX·4지선다 · 속도에 따른 차등 점수'},
  {key:'tug',name:'셋이서 하나되어',icon:'🪢',desc:'3인 중심 팀전 · 7초 연습 + 10초 본게임'},
  {key:'bingo',name:'빙고',icon:'▦',desc:'5×5 · 3줄 완성 · 선착순 3명'},
  {key:'raffle',name:'행운권 추첨',icon:'🎱',desc:'회차당 1~16명 · 약 7초 회전 · 이전 당첨자 제외'}
];
const findGame=k=>GAMES.find(g=>g.key===k);
const PHASE={waiting:'게임 대기',collecting:'선택 중',results:'결과 공개',closed:'종료'};
const EVENT={waiting:'행사 준비',running:'행사 진행',ended:'행사 종료'};
const HAND=['✌️ 가위','✊ 바위','✋ 보'];
let client,event=null,chosen=null,rps=null,rpsFetchAt=0,sw=null,swFetchAt=0,tug=null,tugFetchAt=0,bingo=null,bingoFetchAt=0,raffle=null,raffleFetchAt=0,busy=false,refreshTimer=null,clockTimer=null,eventChannel=null,participantsChannel=null,lastRosterKey='';
let prize=null,prizeLoadedEvent='',prizeLoading=false,prizeRepresentatives={};
let announcedKey=null;
const message=t=>setText('game-action-message',t);
function dispose(){
  if(refreshTimer){clearInterval(refreshTimer);refreshTimer=null;}
  if(clockTimer){clearInterval(clockTimer);clockTimer=null;}
  if(eventChannel){client.removeChannel(eventChannel);eventChannel=null;}
  if(participantsChannel){client.removeChannel(participantsChannel);participantsChannel=null;}
}
async function rpc(name,args){const {data,error}=await client.rpc(name,args);if(error)throw error;return data;}
async function isAdmin(){return (await rpc('party_is_admin',{}))===true;}
async function login(e){
  e.preventDefault();if(busy)return;busy=true;setText('login-message','로그인 중…');
  try{
    const {error}=await client.auth.signInWithPassword({email:$('admin-email').value.trim(),password:$('admin-password').value});
    if(error)throw error;
    if(!await isAdmin()){await client.auth.signOut();throw Error('관리자로 등록된 계정이 아닙니다.');}
    $('admin-password').value='';setText('login-message','');await openDashboard();
  }catch(err){setText('login-message',failText(err));}finally{busy=false;}
}
async function logout(){dispose();await client.auth.signOut();event=null;chosen=null;rps=null;sw=null;quiz=null;tug=null;bingo=null;raffle=null;prize=null;prizeLoadedEvent='';show('admin-dashboard',false);show('admin-login-panel',true);notice('로그아웃했습니다.','success');}
async function openDashboard(){
  show('admin-login-panel',false);show('admin-dashboard',true);
  notice('사회자 로그인 완료. 행사를 만들거나 선택해 주세요.','success');
  await listEvents();const saved=storage.get('wonho_admin_event');
  if(saved&&[...$('event-selector').options].some(x=>x.value===saved))await selectEvent(saved);
}
async function listEvents(){
  const {data,error}=await client.from('party_events').select('id,title,join_code,status,created_at').order('created_at',{ascending:false}).limit(50);
  if(error){setText('event-action-message','행사 목록 오류: '+failText(error));return;}
  $('event-selector').replaceChildren();let o=node('option','','행사를 선택하세요');o.value='';$('event-selector').append(o);
  (data||[]).forEach(x=>{o=node('option','',`${x.title} (${x.join_code})`);o.value=x.id;$('event-selector').append(o);});
}
async function createEvent(){
  if(busy)return;busy=true;
  try{
    const title=$('new-event-title').value.trim();if(title.length<2||title.length>70)throw Error('행사 이름은 2~70자로 입력하세요.');
    const {data,error}=await client.from('party_events').insert({title,current_game:null,status:'waiting',game_phase:'waiting'})
       .select('id,title,join_code,status,current_game,game_phase').single();
    if(error)throw error;await listEvents();await selectEvent(data.id);
    setText('event-action-message','새 행사가 생성되었습니다. 참가 링크를 공유하세요.');
  }catch(err){setText('event-action-message','행사 생성 오류: '+failText(err));}finally{busy=false;render();}
}
async function selectEvent(id){
  dispose();event=null;chosen=null;rps=null;sw=null;quiz=null;tug=null;bingo=null;raffle=null;prize=null;prizeLoadedEvent='';prizeRepresentatives={};announcedKey=null;quizPack=null;lastRosterKey='';
  if(!id){show('event-information',false);show('game-admin-section',false);return;}
  const {data,error}=await client.from('party_events').select('id,title,join_code,status,current_game,game_phase,updated_at').eq('id',id).single();
  if(error){setText('event-action-message','행사 조회 오류: '+failText(error));return;}
  event=data;chosen=data.current_game||null;announcedKey=data.current_game&&data.game_phase!=='waiting'?data.current_game:null;
  if(data.current_game&&data.game_phase==='waiting')try{announcedKey=(await rpc('party_game_announcement',{p_join_code:data.join_code}))?.game_key||null;}catch{}
  storage.set('wonho_admin_event',id);$('event-selector').value=id;
  show('event-information',true);show('game-admin-section',true);
  setText('admin-event-title',data.title);setText('event-join-code',data.join_code);
  const participantUrl=new URL('index.html',document.baseURI);participantUrl.searchParams.set('code',data.join_code);
  $('participant-url').value=participantUrl.href;
  const screenUrl=new URL('screen.html',document.baseURI);screenUrl.searchParams.set('code',data.join_code);
  $('open-screen').href=screenUrl.href;
  render();await Promise.all([refreshRoster(),refreshRps(),refreshSw(),refreshQuiz(),refreshQuizPack(),refreshTug(),refreshBingo(),refreshRaffle(),refreshPrize()]);
  if(event?.id===id&&chosen==='quiz'&&event.game_phase!=='collecting')await ensureSchoolQuizPack().catch(err=>message('도전 원호벨 준비 오류: '+failText(err)));
  const activeId=id;
  eventChannel=client.channel('admin-event-8-'+id).on('postgres_changes',
    {event:'UPDATE',schema:'public',table:'party_events',filter:'id=eq.'+id},()=>{
      if(event?.id===activeId)refreshEvent().then(()=>Promise.all([refreshRps(),refreshSw(),refreshQuiz(),refreshTug(),refreshBingo(),refreshRaffle()]));
    }).subscribe();
  participantsChannel=client.channel('admin-arrivals-8-'+id).on('postgres_changes',
    {event:'INSERT',schema:'public',table:'party_participants',filter:'event_id=eq.'+id},()=>{
      if(event?.id===activeId)refreshRoster();
    }).subscribe();
  refreshTimer=setInterval(async()=>{
    if(event?.id!==activeId)return;
    await Promise.all([refreshEvent(),refreshRoster()]);
    if(event?.current_game==='bingo')await refreshBingo();
    if(event?.current_game==='raffle')await refreshRaffle();
    await refreshPrize();
  },2500);
  clockTimer=setInterval(()=>{renderRpsClock();renderSwClock();renderQuizClock();renderTugClock();renderBingoClock();renderRaffleClock();},120);
}
async function refreshEvent(){
  if(!event)return;
  const id=event.id,{data,error}=await client.from('party_events')
    .select('id,title,join_code,status,current_game,game_phase,updated_at').eq('id',id).single();
  if(!error&&data&&event?.id===id){event=data;render();}
}
async function refreshRoster(){
  if(!event)return;const id=event.id;
  const {data,error}=await client.from('party_participants').select('nickname,created_at,id').eq('event_id',id).order('created_at',{ascending:true});
  if(event?.id!==id)return;if(error){setText('event-headcount','조회 실패');return;}
  const names=(data||[]).map(p=>p.nickname);setText('event-headcount',names.length+'명');
  const key=JSON.stringify(names);if(key!==lastRosterKey){
    const wrap=$('admin-roster');wrap.replaceChildren();
    names.forEach(n=>wrap.append(node('span','nickname-chip',n)));
    if(!names.length)wrap.append(node('span','roster-empty','아직 참가자가 없습니다.'));
    lastRosterKey=key;
  }
}
async function refreshRps(){
  if(!event||event.current_game!=='rps'||!['collecting','results'].includes(event.game_phase)){
    rps=null;renderRps();return;
  }
  const id=event.id;
  try{
    const data=await rpc('party_rps_admin_state',{p_event_id:id});
    if(event?.id===id&&event.current_game==='rps'){
      if(data?.round_id!==rps?.round_id){rps=data;rpsFetchAt=performance.now();}
      else{rps=data;rpsFetchAt=performance.now();}
      renderRps();
    }
  }catch(err){message('가위바위보 상태 확인 오류: '+failText(err));}
}
function timeLeft(){return rps?Math.max(0,Number(rps.seconds_remaining||0)-(performance.now()-rpsFetchAt)/1000):0;}
function renderRpsClock(){
  if(!rps)return;
  const sec=timeLeft();setText('rps-admin-timer',rps.status==='collecting'?sec.toFixed(1)+'초':'결과 공개됨');
  if($('rps-reveal')){
    show('rps-reveal',rps.status==='collecting'&&(rps.can_reveal||sec<=0));
    $('rps-reveal').disabled=busy||rps.status!=='collecting'||!(rps.can_reveal||sec<=0);
  }
}
function renderRps(){
  const inRps=chosen==='rps';show('rps-admin-panel',inRps);
  if(!inRps)return;
  const active=event?.current_game==='rps'&&['collecting','results'].includes(event.game_phase);
  const state=active?rps:null;
  show('rps-state-panel',!!state);
  $('rps-practice').disabled=busy||event?.status==='ended'||event?.game_phase==='collecting';
  show('rps-reveal',!!state&&state.status==='collecting'&&(state.can_reveal||timeLeft()<=0));
  $('rps-reveal').disabled=busy||!state||state.status!=='collecting'||!(state.can_reveal||timeLeft()<=0);
  $('rps-advance').disabled=busy||!state||state.status!=='revealed'||state.final_three;
  if(!state){
    setText('rps-control-explain','연습 한 판을 먼저 진행합니다. 연습에서는 탈락하지 않습니다.');
    $('rps-practice').textContent='🎮 연습 게임 시작';return;
  }
  $('rps-practice').textContent='↻ 새로운 연습 회차 시작';
  const isPractice=state.mode==='practice';
  setText('rps-admin-round',isPractice?'연습 1회':`본게임 ${state.round_number}라운드${state.attempt_no>1?` · 재경기 ${state.attempt_no}회차`:''}`);
  setText('rps-selected-count',`${state.selected} / ${state.total}명 선택 완료`);
  setText('rps-pending-count',`아직 선택하지 않은 사람 ${state.pending_names.length}명`);
  const pending=$('rps-pending');pending.replaceChildren();
  if(state.status==='collecting'){
    (state.pending_names||[]).forEach(n=>pending.append(node('span','nickname-chip',n)));
    if(!state.pending_names.length)pending.append(node('span','roster-empty','모두 선택했습니다!'));
  }
  const passed=$('rps-pass-list');passed.replaceChildren();
  show('rps-result',state.status==='revealed');
  if(state.status==='revealed'){
    setText('rps-host-choice',HAND[state.host_choice]||'—');
    (state.passed_names||[]).forEach(n=>passed.append(node('span','nickname-chip pass-chip',n)));
    if(!(state.passed_names||[]).length)passed.append(node('span','roster-empty','이번 판 통과자가 없습니다.'));
    if(isPractice)setText('rps-result-explain','연습 결과입니다. 실제 본게임은 참가자 모두 다시 시작합니다.');
    else if(state.final_three)setText('rps-result-explain','🎉 최종 우승자 3명이 확정되었습니다!');
    else if(state.replay_required)setText('rps-result-explain','생존자 0~2명: 직전 라운드 출전자 전원이 다시 도전합니다.');
    else setText('rps-result-explain','생존자만 다음 라운드에 진출합니다.');
  }
  if(isPractice)setText('rps-advance', '▶ 본게임 1라운드 시작');
  else if(state.replay_required)setText('rps-advance','↻ 직전 라운드 재경기 시작');
  else setText('rps-advance','▶ 다음 라운드 시작');
  setText('rps-control-explain',state.status==='collecting'?'10초가 지나거나 전원이 선택하면 결과를 공개할 수 있습니다.':state.final_three?'최종 3인이 확정되었습니다.':isPractice?'연습을 마쳤습니다. 본게임을 시작하세요.':'다음 라운드를 진행하세요.');
  renderRpsClock();
}

// 9단계 · 시간을 잡아라 / 세 화면의 상세 기록은 결과 공개 전까지 감춥니다.
async function refreshSw(){
  if(!event||event.current_game!=='stopwatch'||!['collecting','results'].includes(event.game_phase)){
    sw=null;renderSw();return;
  }
  const eventId=event.id;
  try{
    const data=await rpc('party_stopwatch_admin_state',{p_event_id:eventId});
    if(event?.id===eventId&&event.current_game==='stopwatch'){
      sw=data;swFetchAt=performance.now();renderSw();
    }
  }catch(err){message('시간을 잡아라 상태 오류: '+failText(err));}
}
function swLeft(){return sw?Math.max(0,Number(sw.seconds_remaining||0)-(performance.now()-swFetchAt)/1000):0;}
function renderSwClock(){
  if(!sw)return;
  setText('sw-admin-timer',sw.status==='collecting'?Math.ceil(swLeft())+'초':'결과 공개 완료');
  const reveal=$('sw-reveal');show('sw-reveal',sw.status==='collecting'&&(sw.can_reveal||swLeft()<=0));
  reveal.disabled=busy||sw.status!=='collecting'||!(sw.can_reveal||swLeft()<=0);
}
function renderSw(){
  const inSw=chosen==='stopwatch';show('sw-admin-panel',inSw);if(!inSw)return;
  const state=event?.current_game==='stopwatch'&&['collecting','results'].includes(event.game_phase)?sw:null;
  show('sw-state-panel',!!state);
  $('sw-practice').disabled=busy||event?.status==='ended'||event?.game_phase==='collecting';
  $('sw-main').disabled=busy||!state||state.status!=='revealed'||state.mode!=='practice';
  if(!state){
    setText('sw-control-explain','연습은 7.000초, 본게임은 10.000초입니다. 본게임은 1회만 진행하며 상위 3명을 선발합니다.');
    return;
  }
  setText('sw-admin-round',state.mode==='practice'?'연습 7.000초':'본게임 10.000초 (1회)');
  setText('sw-submitted-count',`${state.submitted} / ${state.total}명 기록 제출`);
  setText('sw-pending-count',`아직 제출하지 않은 사람 ${state.pending_names.length}명`);
  const pending=$('sw-pending');pending.replaceChildren();
  if(state.status==='collecting'){
    (state.pending_names||[]).forEach(n=>pending.append(node('span','nickname-chip',n)));
    if(!state.pending_names.length)pending.append(node('span','roster-empty','전원이 기록을 제출했습니다!'));
  }
  show('sw-results',state.status==='revealed');
  const list=$('sw-results-list');list.replaceChildren();
  if(state.status==='revealed'){
    (state.results||[]).forEach(x=>list.append(node('div','sw-rank-line',`${x.rank}위 · ${x.nickname} · ${(x.elapsed_ms/1000).toFixed(3)}초 ${x.winner?' 🏆':''}`)));
    if(!state.results?.length)list.append(node('span','roster-empty','제출 기록이 없습니다.'));
    setText('sw-control-explain',state.mode==='practice'?'연습 종료. 본게임을 시작할 수 있습니다.':'🏆 결과 확정! 상위 3명에게 상품을 지급하세요.');
  }else setText('sw-control-explain','참가자는 15초 이내 멈추기를 누릅니다. 전원 제출 또는 15초 마감 후 결과를 공개할 수 있습니다.');
  renderSwClock();
}
async function runSw(name,success){
  if(!event||busy)return;busy=true;render();
  try{await rpc(name,{p_event_id:event.id});await refreshEvent();await refreshSw();message(success);}
  catch(err){message('시간을 잡아라 진행 오류: '+failText(err));}
  finally{busy=false;render();}
}
async function swPractice(){
  if(!gameHasBeenAnnounced())return;
  if(event?.status==='ended'||event?.game_phase==='collecting')return;
  if(event?.current_game==='stopwatch'&&!confirm('새 연습 회차를 만들까요? 이전 기록은 보존됩니다.'))return;
  await runSw('party_stopwatch_begin_practice','⏱️ 7초 연습 게임이 시작되었습니다.');
}
async function swReveal(){await runSw('party_stopwatch_reveal','측정 결과를 공개했습니다.');}
async function swMain(){await runSw('party_stopwatch_begin_main','본게임이 시작되었습니다. 목표 10.00초!');}

// 14.2단계: 원호초 2026 선정 AI 퀴즈를 사회자가 선택하면 자동으로 Supabase 행사에 저장합니다.
// 공개 GitHub Pages의 JavaScript이므로 정답이 개발자 도구로 노출될 수 있다는 한계가 있습니다.
// 대외비 정답을 숨기려면 향후 서버 전용 SQL 시드가 필요합니다.
const WONHO_QUIZ_VERSION='wonho-school-quiz-2026-11-v1';
const WONHO_QUIZ_QUESTIONS=[{"mode":"practice","kind":"multiple","prompt":"원호초등학교 14대 교장선생님 이름은 무엇일까요?","options":["긴선국","김션국","김선국","김선극"],"answer":2,"explanation":"본교 14대 교장선생님은 김선국 교장선생님 입니다."},{"mode":"main","kind":"multiple","prompt":"원호초등학교가 처음 개교한 연도는 언제일까요?","options":["1995년","1996년","1997년","1998년"],"answer":2,"explanation":"원호초등학교는 1997년 9월 1일 개교했습니다."},{"mode":"main","kind":"multiple","prompt":"다음 중 원호초등학교의 교훈을 정확하게 나타낸 것은?","options":["행동은 바르게, 생각은 새롭게, 마음은 따뜻하게!","행동은 멋있게, 생각은 깊게, 마음은 따뜻하게!","행동은 멋있게, 생각은 새롭게, 마음은 넓게!","행동은 멋있게, 생각은 새롭게, 마음은 따뜻하게!"],"answer":3,"explanation":"원호초 교훈은 '행동은 멋있게, 생각은 새롭게, 마음은 따뜻하게!'입니다."},{"mode":"main","kind":"multiple","prompt":"원호초등학교의 교목은 무엇일까요?","options":["소나무","은행나무","느티나무","단풍나무"],"answer":2,"explanation":"원호초등학교의 교목은 느티나무입니다."},{"mode":"main","kind":"multiple","prompt":"2026학년도 원호초등학교는 특수학급을 포함하여 총 몇 학급으로 편성되었을까요?","options":["35학급","36학급","37학급","38학급"],"answer":1,"explanation":"2026학년도 학교 현황 기준, 일반학급 35학급과 특수학급 1학급을 포함해 총 36학급입니다."},{"mode":"main","kind":"multiple","prompt":"원호초등학교가 2024년 11월 전국대회에서 우승한 학교스포츠클럽 종목은?","options":["배드민턴","축구","탁구","플라잉디스크"],"answer":3,"explanation":"2024년 11월 12일 학교스포츠클럽 플라잉디스크 대회에서 전국 우승을 기록했습니다."},{"mode":"main","kind":"multiple","prompt":"2026학년도 원호초등학교의 교육 비전은?","options":["배움이 즐겁고 참된 꿈을 실현하는 원호교육","배움이 행복하고 미래의 꿈을 키워가는 원호교육","생각이 새롭고 바른 인성을 실천하는 원호교육","꿈과 역량을 키워 함께 성장하는 원호교육"],"answer":0,"explanation":"2026학년도 원호교육의 공식 비전은 '배움이 즐겁고 참된 꿈을 실현하는 원호교육'입니다."},{"mode":"main","kind":"multiple","prompt":"원호초등학교의 '꿈 다(D·A·H)이룸교육'에서 A가 뜻하는 영어 단어는?","options":["Adventure","Activity","Ability","Achievement"],"answer":2,"explanation":"D·A·H 중 A는 Ability로, 역량키움교육을 뜻합니다."},{"mode":"main","kind":"multiple","prompt":"원호초등학교 연구학교 STEP-UP의 S·T·E·P 중 P는 무엇의 약자일까요?","options":["Planning","Practice","Project","eduPark"],"answer":3,"explanation":"STEP-UP에서 P는 창의융합에듀파크를 나타내는 eduPark의 약자입니다."},{"mode":"main","kind":"multiple","prompt":"원호초 연구학교 보고서에 제시된 경북 창의융합에듀파크 연계 기관의 총수는 몇 개일까요?","options":["34개","40개","44개","48개"],"answer":2,"explanation":"보고서는 교육청 산하 13개 기관과 유관 기관 31개를 합한 총 44개 기관을 제시합니다."},{"mode":"main","kind":"multiple","prompt":"원호초 연구학교에서 학생들의 과학 탐구 활동 결과를 수집하고 기록·관리하기 위해 제작한 자료의 명칭은?","options":["과학탐구수첩","탐구보석함","과학성장일지","프로젝트앨범"],"answer":1,"explanation":"'탐구보석함'은 학생의 프로젝트와 과학 탐구 결과물을 기록하고 누적 관리하는 자료입니다."}];
const quizDefaultKey=id=>'wonho-quiz-default-pack-'+id;
function quizDefaultIsCurrent(info,id){
 if(!info?.ready||Number(info.main_count)!==10||!id)return false;
 try{
  const saved=JSON.parse(storage.get(quizDefaultKey(id))||'null');
  return saved?.version===WONHO_QUIZ_VERSION&&saved?.pack_id===info.pack_id;
 }catch{return false;}
}
let quiz=null,quizFetchAt=0,quizPack=null,quizFetching=false;
let schoolQuizSaving=null,schoolQuizSavingFor='';
async function refreshQuizPack(){
 if(!event)return;
 const id=event.id;
 try{
   const info=await rpc('party_quiz_pack_info',{p_event_id:id});
   if(event?.id!==id)return;
   quizPack=info;
   const ready=quizDefaultIsCurrent(info,id);
   setText('quiz-pack-info',ready?
     '✅ 원호초 선정 퀴즈 자동 등록 완료: 연습 1문항 + 본게임 10문항':
     (info?.ready?'기존 문제 세트가 있습니다. AI 퀴즈를 선택하면 선정된 11문항으로 자동 교체됩니다.':
      '도전 원호벨!을 선택하면 선정된 연습 1문항 + 본게임 10문항이 자동 등록됩니다.'));
   renderQuiz();
 }catch(err){if(event?.id===id)setText('quiz-pack-info','선정 퀴즈 확인 오류: '+failText(err));}
}
async function ensureSchoolQuizPack(){
 if(!event)throw Error('행사를 먼저 선택하세요.');
 const id=event.id;
 if(schoolQuizSaving&&schoolQuizSavingFor===id)return schoolQuizSaving;
 if(event.status==='ended')throw Error('종료된 행사에는 퀴즈를 저장할 수 없습니다.');
 if(event.game_phase==='collecting')throw Error('현재 진행 중인 게임을 먼저 마친 후 AI 퀴즈를 준비하세요.');
 const work=(async()=>{
   const info=await rpc('party_quiz_pack_info',{p_event_id:id});
   if(event?.id!==id)return false;
   if(quizDefaultIsCurrent(info,id)){
     quizPack=info;
     setText('quiz-pack-info','✅ 원호초 선정 퀴즈 준비 완료: 연습 1문항 + 본게임 10문항');
     renderQuiz();
     return true;
   }
   setText('quiz-pack-info','⏳ 원호초 선정 AI 퀴즈 11문항을 서버에 자동 등록하고 있습니다…');
   const saved=await rpc('party_quiz_save_pack',{p_event_id:id,p_questions:WONHO_QUIZ_QUESTIONS});
   if(!saved?.pack_id||Number(saved.practice)!==1||Number(saved.main)!==10){
     throw Error('서버의 문제 저장 결과가 예상한 11문항과 일치하지 않습니다.');
   }
   storage.set(quizDefaultKey(id),JSON.stringify({version:WONHO_QUIZ_VERSION,pack_id:saved.pack_id}));
   if(event?.id===id){
     quizPack={ready:true,main_count:10,pack_id:saved.pack_id};
     setText('quiz-pack-info','✅ 원호초 선정 퀴즈 자동 등록 완료: 연습 1문항 + 본게임 10문항');
     renderQuiz();
   }
   return true;
 })();
 schoolQuizSaving=work;schoolQuizSavingFor=id;
 try{return await work;}
 catch(err){
   if(event?.id===id){setText('quiz-pack-info','❌ 자동 등록 오류: '+failText(err));renderQuiz();}
   throw err;
 }finally{if(schoolQuizSaving===work){schoolQuizSaving=null;schoolQuizSavingFor='';if(event?.id===id)renderQuiz();}}
}
async function refreshQuiz(){
 if(!event||event.current_game!=='quiz'||!['collecting','results'].includes(event.game_phase)){
  quiz=null;renderQuiz();return;
 }
 if(quizFetching)return;quizFetching=true;const id=event.id;
 try{const data=await rpc('party_quiz_admin_state',{p_event_id:id});
  if(event?.id===id&&event.current_game==='quiz'){
   quiz=data;quizFetchAt=performance.now();renderQuiz();
  }
 }catch(err){message('도전 원호벨 상태 조회 오류: '+failText(err));}
 finally{quizFetching=false;}
}
function quizLeft(){return quiz?Math.max(0,Number(quiz.seconds_remaining||0)-(performance.now()-quizFetchAt)/1000):0;}
function renderQuizClock(){
 if(!quiz)return;
 const remaining=quizLeft();
 setText('quiz-admin-timer',quiz.status==='collecting'?Math.ceil(remaining)+'초':'정답 공개 완료');
 const ready=quiz.status==='collecting'&&(quiz.can_reveal||remaining<=0);
 show('quiz-reveal',ready);$('quiz-reveal').disabled=busy||!ready;
}
function renderQuiz(){
 const active=chosen==='quiz';show('quiz-admin-panel',active);if(!active)return;
 const state=event?.current_game==='quiz'&&['collecting','results'].includes(event.game_phase)?quiz:null;
 show('quiz-state-panel',!!state);
 $('quiz-practice').disabled=busy||event?.status==='ended'||event?.game_phase==='collecting'||!quizDefaultIsCurrent(quizPack,event?.id)||!!schoolQuizSaving;
 $('quiz-next').disabled=busy||!state||state.status!=='revealed'||state.finished;
 $('quiz-next').textContent=state?.mode==='practice'?'▶ 본게임 1번 문제':`▶ 다음 문제 (${(state?.seq_no||0)+1}번)`;
 if(!state)return;
 setText('quiz-admin-round',state.mode==='practice'?'연습 1문항':`본게임 ${state.seq_no} / ${state.main_count}`);
 setText('quiz-admin-submitted',`${state.answered} / ${state.total}명`);
 setText('quiz-admin-question',state.question);
 const choices=$('quiz-admin-options');choices.replaceChildren();
 (state.options||[]).forEach((x,i)=>choices.append(node('div','quiz-display-option',`${i+1}. ${x}`)));
 const pending=$('quiz-admin-pending');pending.replaceChildren();
 if(state.status==='collecting'){
   (state.pending_names||[]).forEach(n=>pending.append(node('span','nickname-chip',n)));
   if(!state.pending_names?.length)pending.append(node('span','roster-empty','모두 답변했습니다.'));
 }
 show('quiz-admin-pending-label',state.status==='collecting');show('quiz-admin-pending',state.status==='collecting');
 show('quiz-admin-results',state.status==='revealed');
 if(state.status==='revealed'){
   setText('quiz-admin-answer',`정답: ${state.correct_index+1}번 · ${state.options[state.correct_index]}`);
   setText('quiz-admin-explain',state.explanation||'해설이 등록되지 않았습니다.');
   const rank=$('quiz-admin-leaders');rank.replaceChildren();
   (state.leaders||[]).forEach(x=>rank.append(node('div','sw-rank-line',`${x.rank}위 · ${x.nickname} · ${x.points}점`)));
   if(state.finished)message('🏆 본게임 전체 문항을 마쳤습니다. 최종 순위가 확정되었습니다.');
 }
 renderQuizClock();
}
async function runQuiz(name,success){
 if(!event||busy)return;busy=true;render();
 try{await rpc(name,{p_event_id:event.id});await refreshEvent();await refreshQuiz();message(success);}
 catch(err){message('AI 퀴즈 진행 오류: '+failText(err));}
 finally{busy=false;render();}
}
async function quizPractice(){
  if(!gameHasBeenAnnounced())return;
 if(event?.status==='ended'||event?.game_phase==='collecting')return;
 if(event?.current_game==='quiz'&&!confirm('새로운 퀴즈 연습을 시작할까요? 기존 결과는 보관됩니다.'))return;
 await runQuiz('party_quiz_begin_practice','🧠 연습 문제가 공개됐습니다. 20초 안에 응답합니다.');
}
async function quizReveal(){await runQuiz('party_quiz_reveal','정답과 해설을 공개했습니다.');}
async function quizNext(){await runQuiz('party_quiz_next','다음 문제가 공개됐습니다.');}


// 11단계 팀 줄다리기 · 관리자 제어
let tugLoading=false,tugAutoRevealedRound='';
async function refreshTug(){
 if(!event||event.current_game!=='tug'||!['collecting','results'].includes(event.game_phase)){
  tug=null;renderTug();return;
 }
 if(tugLoading)return;tugLoading=true;const id=event.id;
 try{const d=await rpc('party_tug_admin_state',{p_event_id:id});
  if(event?.id===id&&event.current_game==='tug'){tug=d;tugFetchAt=performance.now();renderTug();}
 }catch(e){message('줄다리기 상태 오류: '+failText(e));}
 finally{tugLoading=false;}
}
function tugStartMs(){return tug?Number(tug.starts_in_ms||0)-(performance.now()-tugFetchAt):0;}
function tugEndMs(){return tug?Number(tug.ends_in_ms||0)-(performance.now()-tugFetchAt):0;}
function renderTugClock(){
 if(!tug)return;
 const start=tugStartMs(),end=tugEndMs();
 const s=tug.status==='revealed'?'결과 공개됨':start>3000?'준비':start>0?`시작 ${Math.ceil(start/1000)}초 전`:end>0?`${(end/1000).toFixed(1)}초`:'제출 정리 중';
 setText('tug-admin-clock',s);
 const can=tug.status==='collecting'&&(!!tug.can_reveal||end<=-3000);
 show('tug-reveal',can);$('tug-reveal').disabled=busy||!can;
 // 카운트다운 종료 + 3초 수신 유예 후 사회자 화면에서 자동 결과 공개.
 // 관리자 화면이 닫혀 있으면 아래 수동 공개 버튼으로 마무리할 수 있습니다.
 if(tug.status==='collecting'&&end<=-3500&&tug.can_reveal&&!busy&&tugAutoRevealedRound!==tug.round_id){
   tugAutoRevealedRound=tug.round_id;void runTug('party_tug_reveal','제한시간 종료 · 팀 결과 자동 공개 완료');
 }
}
function renderTug(){
 const chosenTug=chosen==='tug';show('tug-admin-panel',chosenTug);if(!chosenTug)return;
 $('tug-practice').disabled=busy||event?.status==='ended'||event?.game_phase==='collecting';
 const active=event?.current_game==='tug'&&['collecting','results'].includes(event.game_phase)?tug:null;
 show('tug-admin-state',!!active);
 $('tug-main').disabled=busy||!active||active.status!=='revealed'||active.mode!=='practice';
 if(!active)return;
 setText('tug-admin-mode',active.mode==='practice'?'연습 7초':'본게임 10초');
 setText('tug-admin-teams',`${active.team_count}팀 / ${active.participants}명`);
 setText('tug-admin-progress',active.status==='collecting'?`${active.submitted}/${active.participants}명이 기록을 서버에 전송했습니다. 종료 후 3초간 마지막 기록을 접수합니다.`:'기록 확정! 실제 길이와 순위용 환산 길이를 구분해 표시합니다.');
 show('tug-admin-results',active.status==='revealed');
 const wrap=$('tug-admin-results');wrap.replaceChildren();
 if(active.status==='revealed'){
  (active.results||[]).slice(0,3).forEach(t=>{
   const card=node('div','tug-rank-card');
   card.append(node('strong','',`${t.rank}위 · ${t.team_no}팀 · ${t.scored_cm.toLocaleString()}cm${t.adjusted?' (2인 환산)':''}`));
   card.append(node('p','',`${t.members.map(m=>`${m.nickname} ${m.cm}cm`).join(' · ')}`));
   card.append(node('small','',`실제 합계 ${t.raw_cm}cm · 순위용 ${t.scored_cm}cm`));
   wrap.append(card);
  });
 }
 renderTugClock();
}
async function runTug(fn,msg){
 if(!event||busy)return;busy=true;render();
 try{await rpc(fn,{p_event_id:event.id});await refreshEvent();await refreshTug();message(msg);}
 catch(err){message('줄다리기 진행 오류: '+failText(err));}
 finally{busy=false;render();}
}
async function tugPractice(){
  if(!gameHasBeenAnnounced())return;
 if(event?.game_phase==='collecting'||event?.status==='ended')return;
 if(event?.current_game==='tug'&&!confirm('새 연습 회차를 시작하고 팀을 다시 편성할까요?'))return;
 await runTug('party_tug_begin_practice','연습 팀 편성 완료! 3·2·1·GO 후 7초 동안 터치합니다.');
}
async function tugReveal(){await runTug('party_tug_reveal','셋이서 하나되어 팀 결과를 공개했습니다.');}
async function tugMain(){await runTug('party_tug_begin_main','본게임 팀을 새로 편성했습니다. 3·2·1·GO 후 10초 동안 진행합니다.');}


// 12단계 5×5 빙고: 서버가 순위를 직렬화하고, 관리자 화면은 시간초과 자동 진행을 담당합니다.
let bingoLoading=false,bingoTimeoutPending=false,bingoTimeoutAttemptKey='';
async function refreshBingo(){
 if(!event||event.current_game!=='bingo'||!['collecting','results'].includes(event.game_phase)){
   bingo=null;renderBingo();return;
 }
 if(bingoLoading)return;bingoLoading=true;const id=event.id;
 try{
   const d=await rpc('party_bingo_admin_state',{p_event_id:id});
   if(event?.id===id&&event.current_game==='bingo'){
     bingo=d;bingoFetchAt=performance.now();renderBingo();
   }
 }catch(e){message('빙고 상태 조회 오류: '+failText(e));}
 finally{bingoLoading=false;}
}
function bingoTimeLeft(){return bingo?Math.max(0,Number(bingo.turn_seconds_left||0)*1000-(performance.now()-bingoFetchAt)):0;}
function renderBingoClock(){
 if(!bingo||bingo.status!=='collecting')return;
 const left=bingoTimeLeft();
 setText('bingo-admin-turn',bingo.has_turn?`현재 차례: ${bingo.turn_nickname||'—'} · ${Math.ceil(left/1000)}초 남음`:'숫자 25개 선택 완료. 빙고 수상 3명을 기다립니다.');
 const can=!!bingo.has_turn&&left<=0;
 show('bingo-timeout',can);$('bingo-timeout').disabled=busy||bingoTimeoutPending||!can;
 const attemptKey=bingo.round_id+':'+bingo.called_count+':'+bingo.turn_nickname;
 if(can&&!busy&&!bingoTimeoutPending&&bingoTimeoutAttemptKey!==attemptKey){
   bingoTimeoutAttemptKey=attemptKey;void bingoTimeout(true);
 }
}
function renderBingo(){
 const active=chosen==='bingo';show('bingo-admin-panel',active);if(!active)return;
 $('bingo-start').disabled=busy||event?.status==='ended'||event?.game_phase==='collecting';
 const state=event?.current_game==='bingo'&&['collecting','results'].includes(event.game_phase)?bingo:null;
 show('bingo-admin-state',!!state);
 if(!state)return;
 setText('bingo-admin-unique',`${state.players}명 / ${state.unique_boards}장`);
 setText('bingo-admin-count',`${state.called_count} / 25`);
 setText('bingo-admin-winner-count',`${state.winner_count} / 3명`);
 const wrap=$('bingo-admin-results');wrap.replaceChildren();show('bingo-admin-results',state.status==='finished');
 if(state.status==='finished'){
   (state.winners||[]).forEach(w=>wrap.append(node('div','sw-rank-line',`${w.rank}위 · ${w.nickname}`)));
   setText('bingo-admin-turn','🏆 3명 수상 확정 · 전체 경기 종료');
 }else renderBingoClock();
}
async function bingoStart(){
  if(!gameHasBeenAnnounced())return;
 if(!event||busy||event.status==='ended'||event.game_phase==='collecting')return;
 if(event.current_game==='bingo'&&!confirm('새 빙고 게임을 시작할까요? 모두에게 새로운 고유 빙고판을 배정합니다.'))return;
 busy=true;render();
 try{
   const d=await rpc('party_bingo_begin',{p_event_id:event.id});
   bingoTimeoutAttemptKey='';await refreshEvent();await refreshBingo();
   message(`🎯 본게임 시작! ${d.participants}명에게 서로 다른 ${d.unique_boards}개 빙고판을 배정했습니다.`);
 }catch(e){message('빙고 시작 오류: '+failText(e));}
 finally{busy=false;render();}
}
async function bingoTimeout(automatic=false){
 if(!event||bingoTimeoutPending||busy||!bingo||bingo.status!=='collecting')return;
 bingoTimeoutPending=true;try{
   const d=await rpc('party_bingo_skip_timeout',{p_event_id:event.id});
   await refreshBingo();if(!automatic)message(`선택 시간이 끝나 ${d.number}번을 자동 공개했습니다.`);
 }catch(e){
   // 선택자가 마감 직전에 번호를 제출했다면 400 에러가 나올 수 있으므로 상태 재조회.
   if(!automatic)message('자동 진행 확인: '+failText(e));await refreshBingo();
 }finally{bingoTimeoutPending=false;}
}

// 13단계 행운권 추첨: 당첨 여부와 사회자 결과는 서버 공개 시각 이후에만 조회합니다.
let raffleLoading=false;
async function refreshRaffle(){
 if(!event||event.current_game!=='raffle'||!['collecting','results'].includes(event.game_phase)){
   raffle=null;renderRaffle();return;
 }
 if(raffleLoading)return;raffleLoading=true;const id=event.id;
 try{
   const d=await rpc('party_raffle_admin_state',{p_event_id:id});
   if(event?.id===id&&event.current_game==='raffle'){
     raffle=d;raffleFetchAt=performance.now();renderRaffle();
   }
 }catch(e){message('추첨 조회 오류: '+failText(e));}
 finally{raffleLoading=false;}
}
function raffleLeft(){return raffle?Math.max(0,Number(raffle.milliseconds_until_reveal||0)-(performance.now()-raffleFetchAt)):0;}
function renderRaffleClock(){
 if(!raffle||chosen!=='raffle'||raffle.status!=='spinning')return;
 const left=raffleLeft();setText('raffle-admin-progress',`당첨자 연출 중 · 약 ${(left/1000).toFixed(1)}초 남음. 발표 전 결과는 공개되지 않습니다.`);
 if(left<=0)void refreshRaffle();
}
function renderRaffle(){
 const active=chosen==='raffle';show('raffle-admin-panel',active);if(!active)return;
 const isSpinning=event?.current_game==='raffle'&&event?.game_phase==='collecting'&&raffle?.status==='spinning'&&raffleLeft()>0;
 const count=Number($('raffle-count').value);const valid=Number.isInteger(count)&&count>=1&&count<=16;
 const remaining=raffle?.remaining_count??null;
 const alreadyDrawn=Number(raffle?.all_winners?.length||0);
 const maxNew=Math.max(0,Number(prize?.total_remaining??16)-alreadyDrawn);
 const canDraw=event?.status!=='ended'&&event?.game_phase!=='collecting' || event?.status!=='ended'&&event?.current_game==='raffle';
 $('raffle-draw').disabled=busy||!valid||!canDraw||isSpinning||(remaining!==null&&remaining<count)||count>maxNew||raffle?.status==='finished';
 $('raffle-draw').textContent=raffle?.draw_no?'🎉 다음 '+count+'명 추첨':'🎉 '+count+'명 추첨 시작';
 const finish=event?.current_game==='raffle'&&event?.game_phase==='collecting'&&!isSpinning&&!!raffle;
 show('raffle-finish',finish);$('raffle-finish').disabled=busy||!finish;
 show('raffle-admin-state',!!raffle);if(!raffle)return;
 const won=(raffle.all_winners||[]).length;
 setText('raffle-admin-won',won+'명');setText('raffle-admin-remaining',raffle.remaining_count+'명');setText('raffle-admin-round',raffle.draw_no+'회차');
 if(raffle.status!=='spinning')setText('raffle-admin-progress',raffle.status==='finished'?'추첨 종료 · 누적 당첨자를 유지합니다.':`${raffle.draw_no}회차 ${raffle.requested_count}명 발표 완료! 필요하면 다음 인원을 정해 이어서 추첨하세요.`);
 const hist=$('raffle-admin-history');hist.replaceChildren();
 (raffle.all_winners||[]).forEach(w=>hist.append(node('span','raffle-history-chip',`${w.draw_no}회차 · ${w.nickname}`)));
}
async function raffleDraw(){
  if(!gameHasBeenAnnounced())return;
 if(!event||busy||event.status==='ended')return;
 const count=Number($('raffle-count').value);
 if(!Number.isInteger(count)||count<1||count>16){message('추첨 인원을 1~16명으로 입력해 주세요.');return;}
 const drawn=Number(raffle?.all_winners?.length||0);
 if(drawn+count>Number(prize?.total_remaining??16)){message('남은 상품 수를 넘지 않도록 누적 추첨 인원을 줄여 주세요.');return;}
 if(event.game_phase==='collecting'&&event.current_game!=='raffle'){message('현재 진행 중인 게임을 종료한 뒤 추첨을 시작해 주세요.');return;}
 busy=true;render();
 try{
   const d=await rpc('party_raffle_draw',{p_event_id:event.id,p_count:count});
   await refreshEvent();await refreshRaffle();
   message(`🎁 ${d.draw_no}회차 ${d.requested_count}명 추첨 시작! 중계화면에서 약 7초간 닉네임이 회전합니다.`);
 }catch(e){message('행운권 추첨 오류: '+failText(e));}
 finally{busy=false;render();}
}
async function raffleFinish(){
 if(!event||busy||event.current_game!=='raffle')return;
 if(!confirm('행운권 추첨을 마칠까요? 당첨자 명단은 행사에 계속 유지됩니다.'))return;
 busy=true;render();
 try{
   await rpc('party_raffle_finish',{p_event_id:event.id});await refreshEvent();await refreshRaffle();
   message('행운권 누적 당첨자 확정 완료. 전체 명단을 상품판에 등록할 수 있습니다.');
 }catch(e){message('추첨 종료 오류: '+failText(e));}
 finally{busy=false;render();}
}


// 14단계 · 게임 사이 16칸 상품 공개판 (DB 저장 / 열린 칸 누적 유지)
const PRIZE_GAME_NAMES={rps:'가위바위보',stopwatch:'10초 맞추기',quiz:'도전 원호벨!',tug:'셋이서 하나되어',bingo:'빙고',raffle:'행운권 추첨'};
function prizeMessage(t){setText('prize-admin-message',t);}
async function refreshPrize(){
  if(!event||prizeLoading)return;
  prizeLoading=true;const eid=event.id;
  try{
    const d=await rpc('party_prize_admin_state',{p_event_id:eid});
    if(event?.id!==eid)return;
    prize=d;
    if(prizeLoadedEvent!==eid){
      prizeLoadedEvent=eid;
      $('prize-catalog-input').value=(d?.catalog||[]).map(x=>x.prize_name).join('\n');
    }
    renderPrizeAdmin();
  }catch(e){prizeMessage('상품판 조회 오류: '+failText(e));}
  finally{prizeLoading=false;}
}
function getPrizeCandidates(){
  if(!event||event.status==='ended'||event.current_game!==chosen)return [];
  const key=chosen;
  if(key==='rps'&&rps?.mode==='main'&&rps?.status==='revealed'&&rps?.final_three){
    return (rps.passed_names||[]).slice(0,3).map((nickname,i)=>({rank:i+1,nickname}));
  }
  if(key==='stopwatch'&&sw?.mode==='main'&&sw?.status==='revealed'){
    let list=(sw.results||[]).filter(x=>x.winner).slice(0,3);
    if(list.length!==3)list=(sw.results||[]).slice(0,3);
    return list.map((x,i)=>({rank:i+1,nickname:x.nickname}));
  }
  if(key==='quiz'&&quiz?.finished&&quiz?.status==='revealed'){
    return (quiz.leaders||[]).slice(0,3).map((x,i)=>({rank:i+1,nickname:x.nickname}));
  }
  if(key==='bingo'&&bingo?.status==='finished'){
    return (bingo.winners||[]).slice(0,3).map((x,i)=>({rank:i+1,nickname:x.nickname}));
  }
  if(key==='raffle'&&raffle?.status==='finished'){
    return (raffle.all_winners||[]).slice(0,16).map((x,i)=>({rank:i+1,nickname:x.nickname}));
  }
  if(key==='tug'&&tug?.mode==='main'&&tug?.status==='revealed'){
    const winner=(tug.results||[]).find(t=>Number(t.rank)===1);
    if(!winner)return [];
    return (winner.members||[]).map((m,i)=>({rank:i+1,nickname:m.nickname,team_note:`${winner.team_no}팀 우승`}));
  }
  return [];
}
function renderPrizeAdmin(){
  if(!event)return;
  show('prize-admin-section',true);
  const boxes=prize?.boxes||[];
  const awards=prize?.winners||[];
  const next=prize?.visible?prize?.next_winner:null;
  const allOpened=Number(prize?.total_opened||0);
  setText('prize-admin-progress',`전체 공개 ${allOpened}/16개 · 남은 상품 ${16-allOpened}개 (선택한 칸은 다른 게임에서도 유지)`);
  setText('prize-catalog-state',allOpened?'공개 후 상품명 잠금':'상품명은 첫 공개 전까지 수정 가능');
  $('prize-save-catalog').disabled=busy||allOpened>0||event.status==='ended';
  const candidates=getPrizeCandidates();
  const preparedGame=prize?.game_key;
  const preparedSame=preparedGame===chosen&&awards.length>0;
  const canPrepare=(preparedSame||(chosen==='tug'?[2,3].includes(candidates.length):chosen==='raffle'?candidates.length>=1&&candidates.length<=16&&candidates.length<=Number(prize?.total_remaining??(16-allOpened)):candidates.length===3));
  $('prize-prepare').disabled=busy||!canPrepare||event.status==='ended'||prize?.visible&&preparedSame;
  $('prize-prepare').textContent=preparedSame?'🎁 이 게임 상품판 다시 표시':'🎁 수상자 확인 후 상품판 열기';
  $('prize-hide').disabled=busy||!prize?.visible||!!next;
  const pendingWrap=$('prize-candidates');pendingWrap.replaceChildren();
  if(preparedSame){
    pendingWrap.append(node('p','help',`${PRIZE_GAME_NAMES[preparedGame]}의 상품 수령자 명단이 등록돼 있습니다.`));
    awards.forEach(w=>pendingWrap.append(node('div','prize-candidate-line',`${w.rank}위 · ${w.nickname}${w.team_note?' · '+w.team_note:''}${w.awarded?' · 선택 완료':' · 번호 선택 대기'}`)));
  } else if(candidates.length){
    pendingWrap.append(node('p','help',`확정된 ${PRIZE_GAME_NAMES[chosen]} 수상자 ${candidates.length}명. 표시된 순서대로 상품번호를 부릅니다.`));
    candidates.forEach(c=>{
      const line=node('div','prize-candidate-line');
      line.append(node('strong','',`${c.rank}위 · `));
      if(c.teamMembers){
        line.append(node('span','',`${c.team_note} · 상품 수령자 `));
        const select=node('select','prize-team-select');select.dataset.prizeRank=String(c.rank);
        c.teamMembers.forEach(m=>{const o=node('option','',`${m.nickname} (${m.taps}회)`);o.value=m.nickname;if(m.nickname===c.nickname)o.selected=true;select.append(o);});
        select.addEventListener('change',()=>{prizeRepresentatives[c.rank]=select.value;});
        line.append(select);
      } else line.append(node('strong','',c.nickname));
      pendingWrap.append(line);
    });
  }else pendingWrap.append(node('p','help','게임의 최종 수상자가 확정되면 이곳에 자동으로 나타납니다. 일반 게임은 3명, 행운권은 1명 또는 4명입니다.'));
  setText('prize-admin-current',prize?.visible?(next?`📣 ${next.nickname}님 차례입니다!\n원하는 번호를 불러주세요!`:'🎉 이번 게임의 상품 지급이 모두 끝났습니다. 「상품판 닫고 다음 게임」을 눌러 주세요.'):'상품판을 열면 16칸이 중계 PC에 표시됩니다.');
  const grid=$('prize-admin-grid');grid.replaceChildren();
  boxes.forEach(b=>{
    const x=node('button','prize-cell'+(b.opened?' prize-cell-open':''));x.type='button';
    const number=node('span','prize-cell-number',String(b.slot));x.append(number);
    if(b.opened){x.append(node('strong','prize-cell-name',b.prize_name||'—'));x.append(node('small','prize-cell-winner',b.nickname||''));}
    else x.append(node('strong','prize-cell-mystery','🎁'));
    x.disabled=busy||b.opened||!next||!prize?.visible;
    x.title=b.opened?`${b.nickname}님 · ${b.prize_name}`:`${b.slot}번 상품 열기`;
    x.addEventListener('click',()=>openPrize(b.slot));
    grid.append(x);
  });
}
async function savePrizeCatalog(){
  if(!event||busy)return;
  const names=$('prize-catalog-input').value.split(/\r?\n/).map(x=>x.trim()).filter(x=>x!=='');
  if(names.length!==16){prizeMessage(`상품명은 정확히 16줄이어야 합니다. 현재 ${names.length}줄입니다.`);return;}
  busy=true;renderPrizeAdmin();
  try{await rpc('party_prize_set_labels',{p_event_id:event.id,p_names:names});await refreshPrize();prizeMessage('A~P 상품 16개를 저장했습니다. 실제 번호 배정은 무작위로 유지됩니다.');}
  catch(e){prizeMessage('상품명 저장 오류: '+failText(e));}
  finally{busy=false;renderPrizeAdmin();}
}
async function preparePrizes(){
  if(!event||busy)return;
  const candidates=getPrizeCandidates();
  const existing=prize?.game_key===chosen&&(prize?.winners||[]).length>0;
  if(chosen==='raffle'&&raffle?.status!=='finished'){prizeMessage('여러 회차 추첨을 마친 뒤 [추첨 종료·누적 당첨자 확정]을 누르세요.');return;}
  if(!existing&&!candidates.length){prizeMessage('최종 수상자가 확정된 뒤 상품판을 열 수 있습니다.');return;}
  if(!existing&&!confirm(`${PRIZE_GAME_NAMES[chosen]} 수령자 ${candidates.length}명을 확정하고 중계 PC에 16칸 상품판을 띄울까요?`))return;
  busy=true;renderPrizeAdmin();
  try{
    const winners=(chosen==='raffle'||!existing?candidates:(prize.winners||[])).map(w=>({rank:w.rank,nickname:w.nickname,team_note:w.team_note||''}));
    await rpc('party_prize_prepare',{p_event_id:event.id,p_game_key:chosen,p_winners:winners});
    await refreshPrize();prizeMessage('중계 화면에 16칸 상품판이 표시됩니다. 첫 수상자부터 번호를 불러주세요.');
  }catch(e){prizeMessage('상품판 준비 오류: '+failText(e));}
  finally{busy=false;renderPrizeAdmin();}
}
async function openPrize(slot){
  if(!event||busy||!prize?.visible||!prize?.next_winner)return;
  const winner=prize.next_winner;
  if(!confirm(`${winner.rank}위 ${winner.nickname}님이 ${slot}번을 선택했나요?`))return;
  busy=true;renderPrizeAdmin();
  try{
    const result=await rpc('party_prize_open',{p_event_id:event.id,p_slot:slot});
    await refreshPrize();
    prizeMessage(`🎉 ${result.nickname}님 · ${slot}번 상품 「${result.prize_name}」 공개! 사회자가 직접 전달해 주세요.`);
  }catch(e){prizeMessage('상품 공개 오류: '+failText(e));await refreshPrize();}
  finally{busy=false;renderPrizeAdmin();}
}
async function hidePrizeBoard(){
  if(!event||busy)return;
  busy=true;renderPrizeAdmin();
  try{
    // v15.2: 상품 지급 완료 확인 + 상품판 닫기 + 다음 게임 대기 상태 변경을
    // 서버가 하나의 트랜잭션으로 수행합니다. 기존 상품/수상자 데이터는 유지됩니다.
    await rpc('party_prize_hide',{p_event_id:event.id});
    await refreshEvent();
    await refreshPrize();
    if(event?.current_game!==null || event?.game_phase!=='waiting'){
      throw new Error('상품판은 닫혔지만 게임 대기 상태로 전환되지 않았습니다. 15.2 SQL 업데이트를 실행한 뒤 [게임 초기화]를 눌러 주세요.');
    }
    chosen=null;announcedKey=null;
    rps=null;sw=null;quiz=null;tug=null;bingo=null;raffle=null;
    message('✅ 상품 지급 완료. 다음 게임을 선택하고 [게임 공개]를 누르세요.');
    prizeMessage('상품판을 닫고 다음 게임 선택 상태로 전환했습니다. 공개된 상품과 기록은 유지됩니다.');
  }catch(e){
    prizeMessage('상품판 닫기/게임 전환 오류: '+failText(e));
    message('게임 전환에 문제가 있습니다. 서버 상태를 확인해 주세요: '+failText(e));
  }finally{busy=false;render();}
}
function render(){
  if(!event)return;
  const cards=$('admin-games');cards.replaceChildren();
  GAMES.forEach((g,i)=>{
    const b=node('button','game-tile'+(chosen===g.key?' active':''));b.type='button';
    const tileIcon=node('span','tile-icon');W.setGameIcon(tileIcon,g.key);b.append(tileIcon);
    const copy=node('span','tile-copy');copy.append(node('strong','',`${i+1}. ${g.name}`),node('small','',g.desc));b.append(copy);
    b.disabled=event.status==='ended'||busy;
    b.addEventListener('click',()=>choose(g.key));cards.append(b);
  });
  $('game-announce').disabled=busy||!chosen||event.status==='ended'||event.game_phase==='collecting'||!!prize?.visible;
  setText('game-announce-feedback',chosen?(announcedKey===chosen?`${findGame(chosen)?.name} 소개 화면 공개 완료 · 게임 시작 가능`:`선택: ${findGame(chosen)?.name} · 📢 게임 공개 후 실제 게임을 시작해 주세요.`):'게임을 먼저 선택해 주세요.');
  setText('current-game-label',findGame(chosen)?.name||'미선택');
  setText('current-event-status',EVENT[event.status]||event.status);
  setText('current-game-phase',PHASE[event.game_phase]||event.game_phase);
  show('generic-game-actions',chosen!=='rps'&&chosen!=='stopwatch'&&chosen!=='quiz'&&chosen!=='tug'&&chosen!=='bingo'&&chosen!=='raffle');
  $('start-game').disabled=event.status==='ended'||!chosen||busy||event.game_phase==='collecting';
  $('show-results').disabled=event.status==='ended'||event.game_phase!=='collecting'||busy;
  $('reset-game').disabled=event.status==='ended'||busy;
  $('end-event').disabled=event.status==='ended'||busy;
  renderRps();
  renderSw();
  renderQuiz();
  renderTug();
  renderBingo();
  renderRaffle();
  renderPrizeAdmin();
}
async function announceGame(){
 if(!event||!chosen||busy||event.status==='ended')return;
 busy=true;render();
 try{await rpc('party_game_announce',{p_event_id:event.id,p_game_key:chosen});announcedKey=chosen;await refreshEvent();message(`📢 ${findGame(chosen).name} 공개 완료! 게임 시작 전까지 참가자·중계화면에 설명이 표시됩니다.`);}
 catch(e){message('게임 공개 오류: '+failText(e));}
 finally{busy=false;render();}
}
function gameHasBeenAnnounced(){if(announcedKey===chosen || (event?.current_game===chosen&&event?.game_phase!=='waiting'))return true;message('먼저 [📢 게임 공개] 버튼을 눌러 규칙을 안내해 주세요.');return false;}
function choose(key){
  if(!event||event.status==='ended'||busy)return;
  if(event.game_phase==='collecting'){
    message('진행 중인 게임을 결과 공개·초기화한 다음 선택해 주세요.');return;
  }
  if(chosen!==key)announcedKey=null;
  chosen=key;
  if(key==='raffle'&&Number(prize?.total_remaining)>0){
    $('raffle-count').value=String(prize.total_remaining);
  }
  render();if(key==='quiz')void ensureSchoolQuizPack().then(ok=>{if(ok&&event?.current_game!=='quiz')message('✅ 선정된 원호초 AI 퀴즈 11문항 준비 완료. 연습 문제 시작 버튼을 누르세요.');}).catch(err=>message('❌ AI 퀴즈 자동 등록 실패: '+failText(err)));
  message(findGame(key).name+' 선택 완료. 시작 전에는 참가자와 PC에 공개되지 않습니다.');
}
async function patch(data,msg){
  const id=event.id;
  const {data:updated,error}=await client.from('party_events').update(data).eq('id',id)
    .select('id,title,join_code,status,current_game,game_phase,updated_at').single();
  if(error)throw error;event=updated;render();message(msg);return true;
}
async function runRps(name,success){
  if(!event||busy)return;busy=true;render();
  try{
    await rpc(name,{p_event_id:event.id});await refreshEvent();await refreshRps();
    message(success);
  }catch(err){message('가위바위보 진행 오류: '+failText(err));}
  finally{busy=false;render();}
}
async function rpsPractice(){
  if(!gameHasBeenAnnounced())return;
  if(event?.status==='ended'||event?.game_phase==='collecting')return;
  if(event?.current_game==='rps' && !confirm('새 연습 게임을 시작할까요? 기존 회차 기록은 보존됩니다.'))return;
  await runRps('party_rps_begin_practice','연습 게임이 시작되었습니다. 참가자들은 10초 안에 선택합니다.');
}
async function rpsReveal(){await runRps('party_rps_reveal','선택 결과가 공개되었습니다.');}
async function rpsAdvance(){await runRps('party_rps_advance','다음 라운드가 시작되었습니다.');}
async function startGame(){
  if(!event||!chosen||busy||event.status==='ended')return;
  if(chosen==='rps'){await rpsPractice();return;}
  if(chosen==='stopwatch'){await swPractice();return;}
  if(chosen==='quiz'){await quizPractice();return;}
  if(chosen==='tug'){await tugPractice();return;}
  if(chosen==='bingo'){await bingoStart();return;}
  if(chosen==='raffle'){await raffleDraw();return;}
  if(event.game_phase==='collecting')return;
  // 아직 실제 플레이를 구현하지 않은 게임을 선택한 경우 안내합니다.
  message(`${findGame(chosen).name}은 아직 준비 중입니다. 이 게임의 연습/본게임은 다음 개발 단계에서 구현합니다.`);
}
async function resetGame(){
  if(!event||busy||event.status==='ended')return;
  if(prize?.visible || (prize?.game_key===event.current_game&&(prize?.winners||[]).some(w=>!w.awarded))){
    message('상품판을 닫고 이 게임의 수상자 전원에게 상품을 지급한 뒤 초기화해 주세요.');return;
  }
  if(!confirm('현재 게임을 초기화할까요? 이전 기록은 보존됩니다.'))return;
  busy=true;render();
  try{
    if(event.current_game){
      const {data,error}=await client.from('party_game_runs').select('id').eq('event_id',event.id)
        .eq('game_key',event.current_game).order('run_number',{ascending:false}).limit(1);
      if(error)throw error;
      if(data?.length){const res=await client.from('party_game_runs').update({phase:'closed'}).eq('id',data[0].id);if(res.error)throw res.error;}
    }
    await patch({current_game:null,game_phase:'waiting'},'게임 초기화 완료. 대기실이 다시 표시됩니다.');
    chosen=null;announcedKey=null;rps=null;sw=null;quiz=null;tug=null;bingo=null;raffle=null;
  }catch(err){message('초기화 오류: '+failText(err));}finally{busy=false;render();}
}
async function endEvent(){
  if(!event||busy||event.status==='ended')return;
  if(!confirm('행사를 종료할까요? 참가자 모두 종료 화면으로 이동합니다.'))return;
  busy=true;render();
  try{
    await patch({status:'ended',current_game:null,game_phase:'closed',display_message:'함께해 주셔서 감사합니다!'},'행사가 종료되었습니다.');
    rps=null;sw=null;quiz=null;tug=null;bingo=null;raffle=null;
  }catch(err){message('행사 종료 오류: '+failText(err));}finally{busy=false;render();}
}
async function initialize(){
  client=W.createClient();if(!client)return;
  // 사회자 화면에서는 참가자의 선택 완료를 주기적으로 확인합니다.
  // 이벤트 선택 처리의 순서와 관계없이 별도로 갱신합니다.
  setInterval(()=>{if(event?.current_game==='rps'&&['collecting','results'].includes(event.game_phase))void refreshRps();
    if(event?.current_game==='stopwatch'&&['collecting','results'].includes(event.game_phase))void refreshSw();
    if(event?.current_game==='quiz'&&['collecting','results'].includes(event.game_phase))void refreshQuiz();
    if(event?.current_game==='tug'&&['collecting','results'].includes(event.game_phase))void refreshTug();
    if(event?.current_game==='raffle'&&['collecting','results'].includes(event.game_phase))void refreshRaffle();},1200);
  $('admin-login-form').addEventListener('submit',login);
  $('admin-logout').addEventListener('click',logout);
  $('create-event').addEventListener('click',createEvent);
  $('event-selector').addEventListener('change',()=>selectEvent($('event-selector').value));
  $('copy-participant-url').addEventListener('click',async()=>{
    try{await navigator.clipboard.writeText($('participant-url').value);setText('event-action-message','참가 링크 복사 완료');}
    catch{setText('event-action-message','주소 입력창에서 직접 복사해 주세요.');}
  });
  $('game-announce').addEventListener('click',announceGame);
  $('start-game').addEventListener('click',startGame);
  $('show-results').addEventListener('click',()=>message('이 게임의 결과 처리 기능은 다음 단계에서 연결합니다.'));
  $('reset-game').addEventListener('click',resetGame);
  $('end-event').addEventListener('click',endEvent);
  $('rps-practice').addEventListener('click',rpsPractice);
  $('rps-reveal').addEventListener('click',rpsReveal);
  $('rps-advance').addEventListener('click',rpsAdvance);
  $('sw-practice').addEventListener('click',swPractice);
  $('sw-reveal').addEventListener('click',swReveal);
  $('sw-main').addEventListener('click',swMain);
  $('quiz-practice').addEventListener('click',quizPractice);
  $('quiz-reveal').addEventListener('click',quizReveal);
  $('quiz-next').addEventListener('click',quizNext);
  $('tug-practice').addEventListener('click',tugPractice);
  $('tug-reveal').addEventListener('click',tugReveal);
  $('tug-main').addEventListener('click',tugMain);
  $('bingo-start').addEventListener('click',bingoStart);
  $('bingo-timeout').addEventListener('click',()=>bingoTimeout(false));
  $('raffle-draw').addEventListener('click',raffleDraw);
  $('raffle-finish').addEventListener('click',raffleFinish);
  $('raffle-count').addEventListener('input',renderRaffle);
  $('prize-save-catalog').addEventListener('click',savePrizeCatalog);
  $('prize-prepare').addEventListener('click',preparePrizes);
  $('prize-hide').addEventListener('click',hidePrizeBoard);
  try{
    const {data,error}=await client.auth.getSession();if(error)throw error;
    if(data.session&&await isAdmin())await openDashboard();
    else{show('admin-login-panel',true);notice('관리자 로그인 후 행사를 선택해 주세요.');}
  }catch(err){show('admin-login-panel',true);notice('로그인 확인 오류: '+failText(err),'error');}
}
document.addEventListener('DOMContentLoaded',initialize);
})();
