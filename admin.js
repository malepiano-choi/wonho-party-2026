/* WONHO PLAY 7단계 사회자 전용. 게임 선택은 '시작' 전까지 서버에 전송하지 않습니다. */
(() => {
  'use strict';
  const W=window.WONHO;
  const { $,setText,show,node,storage,failText,notice }=W;
  const GAMES=[
    {key:'rps',name:'가위바위보',icon:'✊',desc:'사회자와 생존 대결'},
    {key:'stopwatch',name:'시간을 잡아라',icon:'⏱️',desc:'목표 시간 맞히기'},
    {key:'quiz',name:'AI 퀴즈',icon:'🧠',desc:'문제 풀이와 점수'},
    {key:'tug',name:'줄다리기',icon:'💪',desc:'팀별 버튼 대결'},
    {key:'bingo',name:'빙고',icon:'🎯',desc:'번호 추첨'},
    {key:'raffle',name:'경품 추첨',icon:'🎁',desc:'행운의 당첨자'}
  ];
  const findGame=(key)=>GAMES.find(g=>g.key===key);
  const PHASE={waiting:'게임 대기',collecting:'게임 진행 중',revealing:'공개 중',results:'결과 발표',closed:'게임 종료'};
  const EVENT={waiting:'행사 준비',running:'행사 진행',ended:'행사 종료'};
  let client,event=null,chosen=null,busy=false,refreshTimer=null,participantsChannel=null,eventChannel=null;

  function dispose(){
    if(refreshTimer){clearInterval(refreshTimer);refreshTimer=null;}
    if(participantsChannel){client.removeChannel(participantsChannel);participantsChannel=null;}
    if(eventChannel){client.removeChannel(eventChannel);eventChannel=null;}
  }
  async function isAdmin(){
    const {data,error}=await client.rpc('party_is_admin');
    if(error)throw error;
    return data===true;
  }
  async function login(e){
    e.preventDefault();if(busy)return;busy=true;setText('login-message','로그인 중…');
    try{
      const {error}=await client.auth.signInWithPassword({
        email:$('admin-email').value.trim(),password:$('admin-password').value
      });
      if(error)throw error;
      if(!await isAdmin()){
        await client.auth.signOut();throw Error('관리자로 등록된 계정이 아닙니다. 5단계 관리자 등록을 확인해 주세요.');
      }
      $('admin-password').value='';setText('login-message','');await openDashboard();
    }catch(error){setText('login-message',failText(error));}
    finally{busy=false;}
  }
  async function logout(){
    dispose();await client.auth.signOut();event=null;chosen=null;
    show('admin-dashboard',false);show('admin-login-panel',true);notice('로그아웃했습니다.','success');
  }
  async function openDashboard(){
    show('admin-login-panel',false);show('admin-dashboard',true);
    notice('사회자 로그인 완료. 새 행사를 만들거나 기존 행사를 선택하세요.','success');
    await listEvents();
    const saved=storage.get('wonho_admin_event');
    if(saved && [...$('event-selector').options].some(opt=>opt.value===saved))await selectEvent(saved);
  }
  async function listEvents(){
    const {data,error}=await client.from('party_events')
      .select('id,title,join_code,status,created_at').order('created_at',{ascending:false}).limit(50);
    if(error){setText('event-action-message','행사 목록을 불러오지 못했습니다: '+failText(error));return;}
    const select=$('event-selector');select.replaceChildren();
    const first=node('option','','행사를 선택하세요');first.value='';select.append(first);
    (data||[]).forEach(e=>{const opt=node('option','',`${e.title} (${e.join_code})`);opt.value=e.id;select.append(opt);});
  }
  async function createEvent(){
    if(busy)return;busy=true;
    try{
      const title=$('new-event-title').value.trim();
      if(title.length<2||title.length>70)throw Error('행사 이름은 2~70자로 입력해 주세요.');
      const {data,error}=await client.from('party_events')
        .insert({title,current_game:null,status:'waiting',game_phase:'waiting'})
        .select('id,title,join_code,status,current_game,game_phase').single();
      if(error)throw error;
      await listEvents();await selectEvent(data.id);
      setText('event-action-message','새 행사를 만들었습니다. 참가 QR 링크를 공유하세요.');
    }catch(err){setText('event-action-message','행사 생성 오류: '+failText(err));}
    finally{busy=false;render();}
  }
  async function selectEvent(id){
    dispose();event=null;chosen=null;lastRosterKey='';
    if(!id){show('event-information',false);show('game-admin-section',false);return;}
    const {data,error}=await client.from('party_events')
      .select('id,title,join_code,status,current_game,game_phase,updated_at')
      .eq('id',id).single();
    if(error){setText('event-action-message','행사 조회 오류: '+failText(error));return;}
    event=data;chosen=(data.game_phase==='collecting'||data.game_phase==='results')?data.current_game:null;
    $('event-selector').value=id;storage.set('wonho_admin_event',id);
    show('event-information',true);show('game-admin-section',true);
    setText('admin-event-title',data.title);setText('event-join-code',data.join_code);
    const participantUrl=new URL('index.html',document.baseURI);
    participantUrl.searchParams.set('code',data.join_code);
    $('participant-url').value=participantUrl.href;
    const screenUrl=new URL('screen.html',document.baseURI);
    screenUrl.searchParams.set('code',data.join_code);
    $('open-screen').href=screenUrl.href;
    render();await refreshRoster();

    const activeId=id;
    eventChannel=client.channel('admin-event-'+id)
      .on('postgres_changes',{event:'UPDATE',schema:'public',table:'party_events',filter:'id=eq.'+id},payload=>{
        if(!event||event.id!==activeId)return;
        event={...event,...payload.new};render();
      }).subscribe();
    participantsChannel=client.channel('admin-arrivals-'+id)
      .on('postgres_changes',{event:'INSERT',schema:'public',table:'party_participants',filter:'event_id=eq.'+id},()=>{
        if(event?.id===activeId)refreshRoster();
      }).subscribe();
    refreshTimer=setInterval(async()=>{
      if(event?.id!==activeId)return;
      await Promise.all([refreshEvent(),refreshRoster()]);
    },4000);
  }
  async function refreshEvent(){
    if(!event)return;
    const id=event.id;
    const {data,error}=await client.from('party_events')
      .select('id,title,join_code,status,current_game,game_phase,updated_at').eq('id',id).single();
    if(!error&&data&&event?.id===id){event=data;render();}
  }
  let lastRosterKey='';
  async function refreshRoster(){
    if(!event)return;
    const id=event.id;
    const {data,error}=await client.from('party_participants')
      .select('nickname,created_at,id').eq('event_id',id).order('created_at',{ascending:true});
    if(!event||event.id!==id)return;
    if(error){setText('event-headcount','조회 실패');return;}
    const names=(data||[]).map(p=>p.nickname);
    setText('event-headcount',names.length+'명');
    const key=JSON.stringify(names);
    if(key!==lastRosterKey){
      const wrap=$('admin-roster');wrap.replaceChildren();
      names.forEach(n=>wrap.append(node('span','nickname-chip',n)));
      if(!names.length)wrap.append(node('span','roster-empty','아직 입장한 참가자가 없습니다.'));
      lastRosterKey=key;
    }
  }
  function render(){
    if(!event)return;
    const cards=$('admin-games');cards.replaceChildren();
    GAMES.forEach((g,i)=>{
      const btn=node('button','game-tile'+(chosen===g.key?' active':''));btn.type='button';
      btn.append(node('span','tile-icon',g.icon));
      const wrap=node('span','tile-copy');wrap.append(node('strong','',`${i+1}. ${g.name}`),node('small','',g.desc));btn.append(wrap);
      btn.disabled=event.status==='ended'||busy;
      btn.addEventListener('click',()=>choose(g.key));cards.append(btn);
    });
    setText('current-game-label',findGame(chosen)?.name||'미선택');
    setText('current-event-status',EVENT[event.status]||event.status);
    setText('current-game-phase',PHASE[event.game_phase]||event.game_phase);
    $('start-game').disabled=event.status==='ended'||!chosen||busy;
    $('show-results').disabled=event.status==='ended'||event.game_phase!=='collecting'||busy;
    $('reset-game').disabled=event.status==='ended'||busy;
    $('end-event').disabled=event.status==='ended'||busy;
  }
  function choose(key){
    if(!event||event.status==='ended'||busy)return;
    if(event.game_phase==='collecting'){
      setText('game-action-message','진행 중인 게임을 마감하거나 초기화한 뒤 새 게임을 선택해 주세요.');return;
    }
    chosen=key;render();
    setText('game-action-message',findGame(key).name+' 선택 완료. ‘게임 시작’을 누르기 전에는 참가자와 PC에 공개되지 않습니다.');
  }
  async function patch(patchData,message){
    if(!event)return false;
    const id=event.id;
    const {data,error}=await client.from('party_events').update(patchData).eq('id',id)
      .select('id,title,join_code,status,current_game,game_phase,updated_at').single();
    if(error){setText('game-action-message','진행 오류: '+failText(error));return false;}
    event=data;render();setText('game-action-message',message);return true;
  }
  async function startGame(){
    if(!event||!chosen||busy||event.status==='ended')return;
    if(event.game_phase==='collecting')return;
    busy=true;render();
    try{
      const gameKey=chosen;
      const {data,error}=await client.from('party_game_runs').select('run_number')
        .eq('event_id',event.id).eq('game_key',gameKey).order('run_number',{ascending:false}).limit(1);
      if(error)throw error;
      const next=(data?.[0]?.run_number||0)+1;
      const created=await client.from('party_game_runs').insert({
        event_id:event.id,game_key:gameKey,run_number:next,phase:'collecting',round_number:1
      });
      if(created.error)throw created.error;
      await patch({current_game:gameKey,status:'running',game_phase:'collecting'},
        `${findGame(gameKey).name} ${next}회차를 시작했습니다. 참가자와 PC에 게임 이름이 공개됩니다.`);
    }catch(err){setText('game-action-message','시작 실패: '+failText(err));}
    finally{busy=false;render();}
  }
  async function markRun(phase){
    if(!event?.current_game)return;
    const {data,error}=await client.from('party_game_runs').select('id')
      .eq('event_id',event.id).eq('game_key',event.current_game)
      .order('run_number',{ascending:false}).limit(1);
    if(error||!data?.length)return;
    const result=await client.from('party_game_runs').update({phase}).eq('id',data[0].id);
    if(result.error)throw result.error;
  }
  async function results(){
    if(!event||busy||event.game_phase!=='collecting')return;
    busy=true;render();
    try{if(await patch({game_phase:'results'},'결과 발표 상태로 변경했습니다.'))await markRun('results');}
    catch(err){setText('game-action-message','결과 처리 오류: '+failText(err));}
    finally{busy=false;render();}
  }
  async function resetGame(){
    if(!event||busy||event.status==='ended')return;
    if(!confirm('게임을 대기로 초기화할까요? 기존 회차 기록은 보관되며 선택한 다음 게임은 시작 전까지 비공개입니다.'))return;
    busy=true;render();
    try{
      await markRun('closed');
      if(await patch({current_game:null,game_phase:'waiting'},'게임 초기화 완료. 참가자와 PC는 다시 대기실을 표시합니다.'))chosen=null;
    }catch(err){setText('game-action-message','초기화 오류: '+failText(err));}
    finally{busy=false;render();}
  }
  async function endEvent(){
    if(!event||busy||event.status==='ended')return;
    if(!confirm('행사를 전체 종료할까요? 참가자들은 종료 안내를 보게 됩니다. 이 행사는 신규 입장이 불가능해집니다.'))return;
    busy=true;render();
    try{
      await markRun('closed');
      await patch({status:'ended',game_phase:'closed',current_game:null,
        display_message:'함께해 주셔서 감사합니다!'},'행사가 종료되었습니다.');
    }catch(err){setText('game-action-message','행사 종료 오류: '+failText(err));}
    finally{busy=false;render();}
  }
  async function initialize(){
    client=W.createClient();if(!client)return;
    $('admin-login-form').addEventListener('submit',login);
    $('admin-logout').addEventListener('click',logout);
    $('create-event').addEventListener('click',createEvent);
    $('event-selector').addEventListener('change',()=>selectEvent($('event-selector').value));
    $('copy-participant-url').addEventListener('click',async()=>{
      try{await navigator.clipboard.writeText($('participant-url').value);
        setText('event-action-message','참가자용 QR 링크를 복사했습니다.');
      }catch{setText('event-action-message','주소 입력창을 길게 눌러 복사해 주세요.');}
    });
    $('start-game').addEventListener('click',startGame);
    $('show-results').addEventListener('click',results);
    $('reset-game').addEventListener('click',resetGame);
    $('end-event').addEventListener('click',endEvent);
    try{
      const {data,error}=await client.auth.getSession();if(error)throw error;
      if(data.session && await isAdmin())await openDashboard();
      else{show('admin-login-panel',true);notice('관리자 로그인 후 행사를 선택해 주세요.');}
    }catch(err){show('admin-login-panel',true);notice('로그인 상태 확인 실패: '+failText(err),'error');}
  }
  document.addEventListener('DOMContentLoaded',initialize);
})();
