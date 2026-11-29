/* WONHO PLAY 6단계 | Supabase 연결 및 실시간 행사 상태 검증
 * 이 버전에서는 실제 게임 입력/점수/탈락 판정 기능이 아직 없습니다.
 * 비밀번호/secret key/service_role 키는 이 파일에 넣으면 안 됩니다.
 */
(() => {
  'use strict';
  const GAMES = [
    {key:'rps', name:'가위바위보', icon:'✊', desc:'사회자와 대결 · 탈락형 게임'},
    {key:'stopwatch', name:'시간을 잡아라', icon:'⏱️', desc:'목표 시간에 가장 근접하게'},
    {key:'quiz', name:'AI 퀴즈', icon:'🧠', desc:'문제 풀이와 점수 경쟁'},
    {key:'tug', name:'줄다리기', icon:'💪', desc:'팀별 힘 모으기'},
    {key:'bingo', name:'빙고', icon:'🎯', desc:'숫자 빙고'},
    {key:'raffle', name:'경품 추첨', icon:'🎁', desc:'오늘의 행운을 뽑아요'}
  ];
  const EVENT_PHASE = {waiting:'행사 준비',running:'행사 진행',ended:'행사 종료'};
  const GAME_PHASE = {waiting:'게임 대기',collecting:'게임 진행 중',revealing:'공개 중',results:'결과 발표',closed:'게임 종료'};
  const storage = {
    get(key) { try {return localStorage.getItem(key);} catch {return null;} },
    set(key,value) {try {localStorage.setItem(key,value);} catch {/* 브라우저 설정 */}},
    remove(key) {try {localStorage.removeItem(key);} catch {/* 브라우저 설정 */}}
  };
  const $ = id => document.getElementById(id);
  const label = (id,value) => {const node=$(id); if(node) node.textContent = String(value ?? '');};
  const show = (id,yes) => {const node=$(id); if(node) node.hidden=!yes;};
  const node = (tag,cls,text) => {const v=document.createElement(tag);if(cls)v.className=cls;if(text!==undefined)v.textContent=text;return v;};
  const gameByKey = key => GAMES.find(g=>g.key===key)||null;
  let client, role, session, event, me, member, channel, timer, screenCode='';
  let loading = false;

  function notice(message,type='') {
    const n=$('system-notice');if(n){n.textContent=message;n.className='status-banner '+type;}
  }
  function setMessage(id, message) { label(id,message); }
  function failText(error) {
    const msg=error?.message||String(error||'알 수 없는 오류');
    if (/rate limit|too many requests|over_request_rate_limit|429/i.test(msg))
      return '요청이 너무 많아 일시적으로 제한되었습니다. 특히 같은 Wi-Fi에서 익명 가입하면 제한에 걸릴 수 있습니다. ('+msg+')';
    return msg;
  }
  function ensureClient() {
    const config=window.WONHO_CONFIG||{};
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(config.supabaseUrl||'') ||
        !/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.supabasePublishableKey||'')) {
      notice('config.js에 Supabase Project URL과 sb_publishable_ 공개용 키를 입력해 주세요. secret/service_role 키는 절대 입력하지 마세요.','error');
      return false;
    }
    if(!window.supabase?.createClient) {
      notice('Supabase 라이브러리를 불러오지 못했습니다. 인터넷 연결 또는 브라우저의 스크립트 차단 여부를 확인하세요.','error');
      return false;
    }
    client=window.supabase.createClient(config.supabaseUrl,config.supabasePublishableKey,{
      auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}
    });
    notice('Supabase 설정을 읽었습니다. 로그인 상태를 확인하고 있습니다.');
    return true;
  }
  function changeSubscription(tableEventId, handler) {
    if(channel){ client.removeChannel(channel);channel=null; }
    if(!tableEventId)return;
    channel=client.channel('event-'+tableEventId+'-'+role)
      .on('postgres_changes',{event:'UPDATE',schema:'public',table:'party_events',filter:'id=eq.'+tableEventId}, payload=>handler(payload.new))
      .subscribe(status=>{
        if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'){
          notice('실시간 연결이 지연되고 있습니다. 주기적 재조회로 상태를 확인합니다.','error');
        }
      });
  }
  function clearPolling() {if(timer){clearInterval(timer);timer=null;}}
  function makeCards(containerId,selected,click) {
    const wrap=$(containerId);if(!wrap)return;wrap.replaceChildren();
    GAMES.forEach((g,i)=>{
      const c=node(click?'button':'div','game-tile'+(g.key===selected?' active':''));
      if(click){c.type='button';c.addEventListener('click',()=>chooseGame(g.key));}
      c.append(node('span','tile-icon',g.icon));
      const details=node('span','tile-copy');details.append(node('strong','',`${i+1}. ${g.name}`),node('small','',g.desc));c.append(details);
      if(click && (!event||event.status==='ended'))c.disabled=true;
      wrap.append(c);
    });
  }

  // ===== 사회자 페이지 =====
  async function initializeAdmin(){
    $('admin-login-form').addEventListener('submit',loginAdmin);
    $('admin-logout').addEventListener('click',async()=>{await client.auth.signOut();session=null;event=null;clearPolling();changeSubscription(null,()=>{});show('admin-dashboard',false);show('admin-login-panel',true);notice('로그아웃되었습니다.','success');});
    $('create-event').addEventListener('click',createEvent);
    $('event-selector').addEventListener('change',()=>selectEvent($('event-selector').value));
    $('copy-participant-url').addEventListener('click',async()=>{
      try {await navigator.clipboard.writeText($('participant-url').value);setMessage('event-action-message','참가자 링크를 복사했습니다.');}
      catch {setMessage('event-action-message','브라우저가 자동 복사를 막았습니다. 주소 입력창을 길게 눌러 복사해 주세요.');}
    });
    $('start-game').addEventListener('click',startGame);
    $('show-results').addEventListener('click',()=>setGamePhase('results'));
    $('reset-game').addEventListener('click',resetGame);
    $('end-event').addEventListener('click',endEvent);
    const info=await client.auth.getSession();
    session=info.data.session;
    if(session && await confirmAdmin()) await showAdminDashboard();
    else show('admin-login-panel',true);
  }
  async function confirmAdmin(){
    const {data,error}=await client.rpc('party_is_admin');
    if(error){notice('관리자 권한 확인에 실패했습니다: '+failText(error),'error');return false;}
    return data===true;
  }
  async function loginAdmin(e){
    e.preventDefault();if(loading)return;loading=true;
    setMessage('login-message','로그인 중…');
    try {
      const email=$('admin-email').value.trim();const password=$('admin-password').value;
      const {data,error}=await client.auth.signInWithPassword({email,password});
      if(error)throw error;
      session=data.session;
      if(!await confirmAdmin()){
        await client.auth.signOut();session=null;
        throw Error('등록된 사회자 계정이 아닙니다. 5단계 party_admins 등록 여부를 확인해 주세요.');
      }
      $('admin-password').value='';
      setMessage('login-message','');await showAdminDashboard();
    }catch(err){setMessage('login-message',failText(err));}
    finally{loading=false;}
  }
  async function showAdminDashboard(){
    show('admin-login-panel',false);show('admin-dashboard',true);
    notice('관리자 로그인 성공! 행사 생성 또는 기존 행사를 선택해 주세요.','success');
    await listEvents();
    const saved=storage.get('wonho_admin_event');
    if(saved && [...$('event-selector').options].some(opt=>opt.value===saved)) await selectEvent(saved);
  }
  async function listEvents(){
    const {data,error}=await client.from('party_events')
      .select('id,title,join_code,status,current_game,game_phase,created_at')
      .order('created_at',{ascending:false}).limit(30);
    if(error){setMessage('event-action-message','행사 조회 오류: '+failText(error));return;}
    const select=$('event-selector');select.replaceChildren(node('option','','행사를 선택하세요'));
    select.firstChild.value='';
    (data||[]).forEach(e=>{const opt=node('option','',`${e.title} (${e.join_code})`);opt.value=e.id;select.append(opt);});
    if(!data?.length)setMessage('event-action-message','등록된 행사가 없습니다. 새 행사를 만들어 주세요.');
  }
  async function createEvent(){
    if(loading)return;loading=true;
    const title=$('new-event-title').value.trim();
    try{
      if(title.length<2||title.length>70)throw Error('행사 이름은 2~70자로 입력해 주세요.');
      const {data,error}=await client.from('party_events')
        .insert({title,current_game:'rps',status:'waiting',game_phase:'waiting'})
        .select('id,title,join_code,status,current_game,game_phase').single();
      if(error)throw error;
      await listEvents();await selectEvent(data.id);
      setMessage('event-action-message','새 행사를 생성했습니다. 참가자 접속 주소를 공유할 수 있습니다.');
    }catch(err){setMessage('event-action-message','행사 생성 실패: '+failText(err));}
    finally{loading=false;}
  }
  async function selectEvent(id){
    if(!id){event=null;show('event-information',false);show('game-admin-section',false);return;}
    clearPolling();changeSubscription(null,()=>{});
    const {data,error}=await client.from('party_events').select('id,title,join_code,status,current_game,game_phase,updated_at')
      .eq('id',id).single();
    if(error){setMessage('event-action-message','행사 조회 실패: '+failText(error));return;}
    event=data;storage.set('wonho_admin_event',id);
    $('event-selector').value=id;
    show('event-information',true);show('game-admin-section',true);
    label('event-join-code',event.join_code);
    const url=new URL('index.html',window.location.href);url.searchParams.set('code',event.join_code);
    $('participant-url').value=url.href;
    const screenUrl=new URL('screen.html',window.location.href);screenUrl.searchParams.set('code',event.join_code);
    $('open-screen').href=screenUrl.href;
    renderAdmin();await getParticipantCount();
    changeSubscription(id,newRow=>{event={...event,...newRow};renderAdmin();});
    timer=setInterval(async()=>{await refreshAdminEvent();await getParticipantCount();},5000);
  }
  async function refreshAdminEvent(){
    if(!event)return;
    const {data,error}=await client.from('party_events')
      .select('id,title,join_code,status,current_game,game_phase,updated_at').eq('id',event.id).single();
    if(!error&&data){event=data;renderAdmin();}
  }
  async function getParticipantCount(){
    if(!event)return;
    const {count,error}=await client.from('party_participants')
      .select('id',{count:'exact',head:true}).eq('event_id',event.id);
    label('event-headcount',error?'조회 오류':`${count??0}명`);
  }
  function renderAdmin(){
    if(!event)return;
    makeCards('admin-games',event.current_game,true);
    label('current-game-label',gameByKey(event.current_game)?.name||'미선택');
    label('current-event-status',EVENT_PHASE[event.status]||event.status);
    label('current-game-phase',GAME_PHASE[event.game_phase]||event.game_phase);
    for(const id of ['start-game','show-results','reset-game','end-event']){
      if($(id))$(id).disabled=event.status==='ended';
    }
    $('show-results').disabled=event.status==='ended'||event.game_phase!=='collecting';
  }
  async function patchEvent(patch,message){
    if(!event)return;
    const {data,error}=await client.from('party_events').update(patch).eq('id',event.id)
      .select('id,title,join_code,status,current_game,game_phase,updated_at').single();
    if(error){setMessage('game-action-message','실행 실패: '+failText(error));return false;}
    event=data;renderAdmin();setMessage('game-action-message',message);return true;
  }
  async function chooseGame(key){
    if(!event||event.status==='ended'||loading)return;
    if(event.game_phase==='collecting'&&!confirm('진행 중인 게임을 마감하지 않고 다른 게임으로 이동할까요?'))return;
    loading=true;
    try {await patchEvent({current_game:key,game_phase:'waiting'},gameByKey(key).name+' 게임을 선택했습니다.');}
    finally{loading=false;}
  }
  async function startGame(){
    if(!event||event.status==='ended'||loading)return;
    if(!event.current_game){setMessage('game-action-message','게임을 먼저 선택해 주세요.');return;}
    if(event.game_phase==='collecting'&&!confirm('진행 중인 게임을 새 회차로 시작할까요?'))return;
    loading=true;
    try {
      const {data:previous,error:readError}=await client.from('party_game_runs')
        .select('run_number').eq('event_id',event.id).eq('game_key',event.current_game)
        .order('run_number',{ascending:false}).limit(1);
      if(readError)throw readError;
      const nextNumber=(previous?.[0]?.run_number||0)+1;
      const {error:writeError}=await client.from('party_game_runs').insert({
        event_id:event.id,game_key:event.current_game,run_number:nextNumber,phase:'collecting',round_number:1
      });
      if(writeError)throw writeError;
      await patchEvent({status:'running',game_phase:'collecting'},
        `${gameByKey(event.current_game).name} ${nextNumber}회차 시작. (6단계: 화면 상태 연동만 시험)`);
    } catch(err){setMessage('game-action-message','게임 시작 실패: '+failText(err));}
    finally{loading=false;}
  }
  async function markLatestRun(phase){
    if(!event?.current_game)return;
    const {data,error}=await client.from('party_game_runs').select('id')
      .eq('event_id',event.id).eq('game_key',event.current_game)
      .order('run_number',{ascending:false}).limit(1);
    if(error||!data?.length)return;
    await client.from('party_game_runs').update({phase}).eq('id',data[0].id);
  }
  async function setGamePhase(phase){
    if(!event||event.status==='ended'||loading)return;
    if(phase==='results'&&event.game_phase!=='collecting')return;
    loading=true;
    try{
      if(await patchEvent({game_phase:phase},'진행 상태를 업데이트했습니다.'))await markLatestRun(phase);
    }finally{loading=false;}
  }
  async function resetGame(){
    if(!event||event.status==='ended'||loading)return;
    if(!confirm('선택한 게임을 대기로 되돌릴까요? 다음 시작 시 새 회차가 생성되고 기존 회차는 보관됩니다.'))return;
    loading=true;
    try{await markLatestRun('closed');await patchEvent({game_phase:'waiting'},'게임 초기화 완료. 기존 기록은 유지합니다.');}
    finally{loading=false;}
  }
  async function endEvent(){
    if(!event||event.status==='ended'||loading)return;
    if(!confirm('전체 행사를 종료할까요? 이 행사에는 신규 참가자가 더 이상 입장할 수 없습니다.'))return;
    loading=true;
    try{await markLatestRun('closed');await patchEvent({status:'ended',game_phase:'closed',display_message:'함께해 주셔서 감사합니다!'},'행사가 종료되었습니다. 새 행사를 만들어 다시 시작할 수 있습니다.');}
    finally{loading=false;}
  }

  // ===== 참가자 페이지 =====
  async function initializeParticipant(){
    $('join-form').addEventListener('submit',joinParticipant);
    $('switch-event').addEventListener('click',()=>{
      storage.remove('wonho_participant_event');storage.remove('wonho_participant_code');
      member=null;event=null;clearPolling();changeSubscription(null,()=>{});
      $('join-code').value='';show('lobby-panel',false);show('join-panel',true);
      notice('다른 행사 코드를 입력할 수 있습니다. 기존 참가 기록은 서버에 남습니다.','success');
    });
    makeCards('participant-games',null,false);
    const p=new URLSearchParams(window.location.search);$('join-code').value=(p.get('code')||'').trim().toUpperCase();
    const {data,error}=await client.auth.getSession();
    if(error)notice('인증 상태 확인 오류: '+failText(error),'error');
    session=data?.session||null;
    const oldEventId=storage.get('wonho_participant_event');
    if(session && oldEventId){
      const {data:mine,error:mineError}=await client.from('party_participants')
        .select('id,event_id,nickname').eq('event_id',oldEventId).eq('user_id',session.user.id).maybeSingle();
      if(!mineError && mine){member=mine;await enterEvent(mine.event_id);return;}
    }
    show('join-panel',true);notice('행사 코드와 닉네임을 입력해 주세요.','success');
  }
  async function joinParticipant(e){
    e.preventDefault();if(loading)return;loading=true;
    setMessage('join-message','입장 중입니다…');
    try {
      const code=$('join-code').value.trim().toUpperCase();
      const nickname=$('nickname').value.trim().replace(/\s+/g,' ');
      if(!/^[A-F0-9]{8,32}$/.test(code))throw Error('올바른 행사 코드를 입력해 주세요.');
      if(nickname.length<2||nickname.length>16)throw Error('닉네임은 2~16자로 입력해 주세요.');
      if(!session){
        const login=await client.auth.signInAnonymously();
        if(login.error)throw login.error;
        session=login.data.session;
      }
      const result=await client.rpc('party_join_event',{p_join_code:code,p_nickname:nickname});
      if(result.error)throw result.error;
      const mine=await client.from('party_participants').select('id,event_id,nickname')
        .eq('id',result.data).single();
      if(mine.error)throw mine.error;
      member=mine.data;
      storage.set('wonho_participant_event',member.event_id);
      storage.set('wonho_participant_code',code);
      const url=new URL(window.location.href);url.searchParams.set('code',code);
      window.history.replaceState({},'',url);
      setMessage('join-message','');await enterEvent(member.event_id);
    }catch(err){setMessage('join-message','입장 실패: '+failText(err));}
    finally{loading=false;}
  }
  async function enterEvent(id){
    clearPolling();changeSubscription(null,()=>{});
    const {data,error}=await client.from('party_events')
      .select('id,title,status,current_game,game_phase,display_message,updated_at')
      .eq('id',id).single();
    if(error){notice('행사 정보를 불러오지 못했습니다: '+failText(error),'error');show('join-panel',true);return;}
    event=data;show('join-panel',false);show('lobby-panel',true);
    label('player-name',member?.nickname||'참가자');renderParticipant();
    notice('행사에 연결되었습니다. 사회자가 게임을 변경하면 화면도 바뀝니다.','success');
    changeSubscription(id,newRow=>{event={...event,...newRow};renderParticipant();});
    timer=setInterval(refreshParticipant,6000);
  }
  async function refreshParticipant(){
    if(!event)return;
    const {data,error}=await client.from('party_events')
      .select('id,title,status,current_game,game_phase,display_message,updated_at')
      .eq('id',event.id).single();
    if(!error&&data){event=data;renderParticipant();}
  }
  function renderParticipant(){
    if(!event)return;
    label('participant-state',EVENT_PHASE[event.status]||event.status);
    label('participant-phase',GAME_PHASE[event.game_phase]||event.game_phase);
    const g=gameByKey(event.current_game);
    label('participant-game-icon',g?.icon||'🎮');
    label('participant-game-title',g?.name||'아직 선택된 게임 없음');
    label('participant-game-desc',g?.desc||'진행자가 게임을 고르고 있습니다.');
    const area=$('participation-controls');area.replaceChildren();
    let message='⏳ 사회자가 게임 시작을 준비하고 있습니다.';
    if(event.status==='ended')message='🎊 행사가 종료되었습니다. 함께해 주셔서 감사합니다!';
    else if(event.game_phase==='collecting')message='🎮 현재 '+(g?.name||'선택한 게임')+' 진행 중입니다. 이번 6단계는 화면 전환 테스트이므로 아직 답안 제출 버튼은 표시되지 않습니다.';
    else if(event.game_phase==='results')message='📣 게임이 마감되었습니다. 다음 게임을 기다려 주세요.';
    area.append(node('div','block-message',message));
    makeCards('participant-games',event.current_game,false);
  }

  // ===== PC 중계 페이지: 읽기 전용 공개 스냅샷 RPC, 2.5초 주기 조회 =====
  async function initializeScreen(){
    $('screen-code-form').addEventListener('submit',e=>{
      e.preventDefault();screenCode=$('screen-code').value.trim().toUpperCase();
      if(!/^[A-F0-9]{8,32}$/.test(screenCode)) {label('screen-message','행사 코드를 확인해 주세요.');return;}
      const url=new URL(window.location.href);url.searchParams.set('code',screenCode);
      window.history.replaceState({},'',url);
      clearPolling();loadScreen();timer=setInterval(loadScreen,2500);
    });
    screenCode=(new URLSearchParams(window.location.search).get('code')||'').trim().toUpperCase();
    if(!screenCode){show('screen-code-panel',true);label('screen-message','사회자의 행사 코드가 필요합니다.');return;}
    $('screen-code').value=screenCode;
    await loadScreen();clearPolling();timer=setInterval(loadScreen,2500);
  }
  async function loadScreen(){
    if(!screenCode)return;
    const {data,error}=await client.rpc('party_public_snapshot',{p_join_code:screenCode});
    if(error){show('screen-message',true);label('screen-message','중계 정보 조회 오류: '+failText(error));show('screen-play-area',false);return;}
    if(!data){show('screen-message',true);label('screen-message','해당 행사 코드를 찾지 못했습니다. 사회자에게 코드를 확인해 주세요.');show('screen-code-panel',true);show('screen-play-area',false);return;}
    show('screen-code-panel',false);show('screen-play-area',true);show('screen-message',false);
    const g=gameByKey(data.current_game);
    label('screen-phase',EVENT_PHASE[data.status]||data.status);
    label('screen-game-icon',data.status==='ended'?'🎉':g?.icon||'🎮');
    label('screen-game-title',data.status==='ended'?'감사합니다!':g?.name||data.title);
    label('screen-game-description',data.status==='ended'?(data.display_message||'함께해 주셔서 감사합니다!'):(g?.desc||'사회자의 게임 선택을 기다립니다.'));
    label('screen-game-number',GAME_PHASE[data.game_phase]||'대기');
    const t=data.status==='ended'?'행사가 종료되었습니다.':
      data.game_phase==='collecting'?'게임이 진행되고 있습니다!':
      data.game_phase==='results'?'게임이 마감되었습니다.':'사회자의 시작 신호를 기다려 주세요!';
    label('screen-stage-text',t);
    label('screen-stage-detail',`참가자 ${data.participant_count ?? 0} / ${data.max_participants ?? 100}명`);
    label('screen-result',data.status==='ended'?'2026년 한 해 동안 수고 많으셨습니다!':'');
  }

  document.addEventListener('DOMContentLoaded',async()=>{
    role=document.body?.dataset?.role;
    if(!ensureClient())return;
    try{
      if(role==='admin')await initializeAdmin();
      if(role==='participant')await initializeParticipant();
      if(role==='screen')await initializeScreen();
    }catch(err){notice('초기화 오류: '+failText(err),'error');label('screen-message','화면 연결 오류: '+failText(err));}
  });
})();
