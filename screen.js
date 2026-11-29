/* WONHO PLAY 7단계 행사장 중계. 게임 시작 이전에는 행사명과 새 닉네임만 표시합니다. */
(() => {
  'use strict';
  const W=window.WONHO;
  const { $,setText,show,node,notice,failText,validCode,currentCode }=W;
  let client,code='',timer=null,previousNames=[];

  async function initialize(){
    client=W.createClient();if(!client)return;
    $('screen-code-form').addEventListener('submit',e=>{
      e.preventDefault();const next=$('screen-code').value.trim().toUpperCase();
      if(!validCode(next)){setText('screen-message','올바른 행사 코드를 입력해 주세요.');return;}
      code=next;const url=new URL(location.href);url.searchParams.set('code',code);
      history.replaceState(null,'',url);
      previousNames=[];start();
    });
    code=currentCode();
    if(!validCode(code)){
      show('screen-code-panel',true);setText('screen-message','사회자가 만든 행사 코드로 연결해 주세요.');return;
    }
    $('screen-code').value=code;start();
  }
  function start(){
    if(timer)clearInterval(timer);
    refresh();timer=setInterval(refresh,3000);
  }
  function renderArrivals(names){
    // 순서가 유지된 채 닉네임이 추가되면 새로운 사람만 등장 효과를 적용합니다.
    const wrap=$('screen-arrivals');
    const isAppend=names.length>=previousNames.length &&
      previousNames.every((n,i)=>names[i]===n);
    if(!isAppend){wrap.replaceChildren();previousNames=[];}
    if(names.length>0 && previousNames.length===0)wrap.replaceChildren();
    for(let i=previousNames.length;i<names.length;i++){
      const chip=node('span','arrival-chip arrival-new',names[i]);
      chip.style.animationDelay=`${Math.min((i-previousNames.length)*50,350)}ms`;
      wrap.append(chip);
    }
    previousNames=[...names];
    if(!names.length){wrap.replaceChildren(node('span','roster-empty','첫 번째 참가자를 기다리는 중…'));}
  }
  async function refresh(){
    if(!code)return;
    const {data,error}=await client.rpc('party_public_snapshot',{p_join_code:code});
    if(error){show('screen-message',true);setText('screen-message','연결 오류: '+failText(error));return;}
    if(!data){
      show('screen-code-panel',true);show('screen-message',true);
      setText('screen-message','행사를 찾을 수 없습니다. 코드를 확인해 주세요.');
      show('screen-waiting',false);show('screen-game',false);return;
    }
    show('screen-code-panel',false);show('screen-message',false);
    const names=Array.isArray(data.nicknames)?data.nicknames:[];
    const ended=data.status==='ended';
    const playing=!ended&&!!data.game_title&&['collecting','revealing','results'].includes(data.game_phase);
    show('screen-waiting',!ended&&!playing);
    show('screen-game',playing);show('screen-ended',ended);
    setText('screen-phase',ended?'행사 종료':playing?'진행 중':'입장 중');
    setText('screen-event-title',data.title);
    setText('screen-participant-count',data.participant_count??names.length);
    renderArrivals(names);
    if(playing){
      setText('screen-game-title',data.game_title);
      setText('screen-game-count',data.participant_count??names.length);
      setText('screen-game-phase',data.game_phase==='results'?'결과 발표':'진행 중');
    }
    if(ended){
      setText('screen-ended-title',data.title);
      setText('screen-ended-message',data.display_message||'함께해 주셔서 감사합니다!');
    }
  }
  document.addEventListener('DOMContentLoaded',initialize);
})();
