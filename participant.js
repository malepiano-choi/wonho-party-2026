/* WONHO PLAY 7단계 참가자 화면. 시작 전 게임 목록·선택 결과는 전달받지 않습니다. */
(() => {
  'use strict';
  const W=window.WONHO;
  const { $,setText,show,node,notice,failText,storage,validCode,currentCode }=W;
  let client,session=null,me=null,joinCode='',pollTimer=null,eventChannel=null;
  let loading=false,previousRoster='';

  function cleanup(){
    if(pollTimer){clearInterval(pollTimer);pollTimer=null;}
    if(eventChannel){client.removeChannel(eventChannel);eventChannel=null;}
  }
  function setError(message){setText('join-message',message||'');}
  async function preview(){
    if(!validCode(joinCode)){
      setText('join-event-title','유효한 행사 QR코드가 필요합니다');
      setError('사회자가 공유한 행사 QR코드로 접속해 주세요.');return null;
    }
    const {data,error}=await client.rpc('party_event_preview',{p_join_code:joinCode});
    if(error)throw error;
    if(!data){setText('join-event-title','행사를 찾을 수 없습니다');
      setError('행사 주소가 올바른지 확인해 주세요.');return null;}
    setText('join-event-title',data.title);
    const allow=data.status==='waiting';
    $('nickname').disabled=!allow;$('join-button').disabled=!allow;
    if(!allow)setError('현재 신규 참가자 입장이 마감되었습니다.');
    return data;
  }
  async function initialize(){
    client=W.createClient();if(!client)return;
    joinCode=currentCode();$('join-form').addEventListener('submit',join);
    try{
      const result=await preview();if(!result)return;
      const {data,error}=await client.auth.getSession();if(error)throw error;
      session=data.session;
      // 같은 행사에 이미 참여한 브라우저는 새로고침 시 기존 닉네임으로 복구합니다.
      if(session && storage.get('wonho_participant_code')===joinCode){
        const {data:mine,error:mineError}=await client.from('party_participants')
          .select('id,event_id,nickname').eq('user_id',session.user.id)
          .eq('event_id',storage.get('wonho_participant_event')||'00000000-0000-0000-0000-000000000000')
          .maybeSingle();
        if(!mineError&&mine){me=mine;await enterLobby();return;}
      }
      notice('');
    }catch(err){setError('행사 접속 확인 오류: '+failText(err));}
  }
  async function join(e){
    e.preventDefault();if(loading)return;
    loading=true;$('join-button').disabled=true;setError('참가 등록 중…');
    try{
      const nickname=$('nickname').value.trim().replace(/\s+/g,' ');
      if(nickname.length<2||nickname.length>16)throw Error('닉네임은 2~16자로 입력해 주세요.');
      if(!session){
        const response=await client.auth.signInAnonymously();
        if(response.error)throw response.error;
        session=response.data.session;
      }
      const joined=await client.rpc('party_join_event',{p_join_code:joinCode,p_nickname:nickname});
      if(joined.error)throw joined.error;
      const {data,error}=await client.from('party_participants')
        .select('id,event_id,nickname').eq('id',joined.data).single();
      if(error)throw error;
      me=data;
      storage.set('wonho_participant_code',joinCode);
      storage.set('wonho_participant_event',me.event_id);
      setError('');await enterLobby();
    }catch(err){setError('참가 실패: '+failText(err));$('join-button').disabled=false;}
    finally{loading=false;}
  }
  async function enterLobby(){
    if(!me)return;
    cleanup();show('join-panel',false);show('lobby-panel',true);
    setText('player-name',me.nickname);notice('');
    previousRoster='';
    await refresh();
    eventChannel=client.channel('guest-event-'+me.event_id)
      .on('postgres_changes',{event:'UPDATE',schema:'public',table:'party_events',filter:'id=eq.'+me.event_id},()=>refresh())
      .subscribe();
    pollTimer=setInterval(refresh,4000);
  }
  function drawRoster(names){
    const key=JSON.stringify(names);
    if(previousRoster===key)return;
    previousRoster=key;
    const wrap=$('lobby-roster');wrap.replaceChildren();
    names.forEach((name,i)=>{
      const item=node('span','nickname-chip'+(name===me?.nickname?' is-me':''),name);
      item.setAttribute('aria-label',`${i+1}번째 참가자 ${name}`);
      wrap.append(item);
    });
    if(!names.length)wrap.append(node('span','roster-empty','첫 참가자를 기다리고 있습니다.'));
  }
  async function refresh(){
    if(!me)return;
    const {data,error}=await client.rpc('party_lobby_snapshot',{p_join_code:joinCode});
    if(error){notice('대기실을 새로고침하지 못했습니다: '+failText(error),'error');return;}
    if(!data){notice('대기실 접근 권한을 확인하지 못했습니다. QR코드를 다시 확인해 주세요.','error');return;}
    notice('');
    setText('lobby-event-title',data.title);
    const names=Array.isArray(data.nicknames)?data.nicknames:[];
    setText('lobby-count',data.participant_count??names.length);
    drawRoster(names);
    const ended=data.status==='ended';
    const playing=!ended && !!data.game_title && ['collecting','revealing','results'].includes(data.game_phase);
    show('guest-ended',ended);show('guest-running',playing);show('guest-waiting',!ended&&!playing);
    if(playing)setText('guest-game-title',data.game_title);
    if(ended)setText('guest-end-message',data.display_message||'행사가 종료되었습니다.');
  }
  document.addEventListener('DOMContentLoaded',initialize);
})();
