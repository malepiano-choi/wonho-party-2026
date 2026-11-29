/* WONHO PLAY 8단계 공개 PC 화면: 대기실과 가위바위보 실시간 중계 */
(() => {
'use strict';
const W=window.WONHO,{ $,setText,show,node,failText,validCode,currentCode }=W;
const HAND=['✌️ 가위','✊ 바위','✋ 보'];
let client,code='',timer=null,rpsTimer=null,previousNames=[],activeRps=false,rps=null,fetchAt=0,loadingRps=false,lastPendingKey='';
let activeSw=false,sw=null,loadingSw=false,lastSwPendingKey='';
async function initialize(){
  client=W.createClient();if(!client)return;
  $('screen-code-form').addEventListener('submit',e=>{
    e.preventDefault();const v=$('screen-code').value.trim().toUpperCase();
    if(!validCode(v)){setText('screen-message','올바른 행사 코드를 입력하세요.');return;}
    code=v;const u=new URL(location.href);u.searchParams.set('code',code);history.replaceState(null,'',u);
    previousNames=[];start();
  });
  code=currentCode();if(!validCode(code)){
    show('screen-code-panel',true);setText('screen-message','사회자가 만든 행사 코드로 연결해 주세요.');return;
  }
  $('screen-code').value=code;start();
}
function start(){
  if(timer)clearInterval(timer);if(rpsTimer)clearInterval(rpsTimer);
  void refresh();timer=setInterval(refresh,2000);
  rpsTimer=setInterval(()=>{renderClock();if(activeRps)void refreshRps();if(activeSw)void refreshSw();},1500);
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
    if(!data){show('screen-code-panel',true);show('screen-message',true);
      setText('screen-message','행사를 찾을 수 없습니다.');show('screen-waiting',false);show('screen-game',false);return;}
    show('screen-code-panel',false);show('screen-message',false);
    const names=Array.isArray(data.nicknames)?data.nicknames:[];
    const ended=data.status==='ended';
    const playing=!ended&&!!data.game_key&&['collecting','revealing','results'].includes(data.game_phase);
    activeRps=playing&&data.game_key==='rps';
    activeSw=playing&&data.game_key==='stopwatch';
    show('screen-waiting',!ended&&!playing);show('screen-game',playing);show('screen-ended',ended);
    setText('screen-phase',ended?'행사 종료':playing?'진행 중':'입장 중');
    setText('screen-event-title',data.title);setText('screen-participant-count',data.participant_count??names.length);
    renderArrivals(names);
    if(playing){
      setText('screen-game-title',data.game_title);
      setText('screen-game-count',data.participant_count??names.length);
      setText('screen-game-phase',data.game_phase==='results'?'결과 발표':'선택 중');
      show('screen-rps',activeRps);show('screen-stopwatch',activeSw);show('screen-generic',!activeRps&&!activeSw);
      if(activeRps)await refreshRps();else rps=null;
      if(activeSw)await refreshSw();else sw=null;
    }else {rps=null;sw=null;activeSw=false;}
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
  setText('screen-sw-round',sw.mode==='practice'?'연습 게임 · 결과는 순위에 반영되지 않습니다.':'본게임 · 가장 정확한 3명 선발');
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
    const results=(sw.results||[]).slice(0,sw.mode==='main'?3:5);
    results.forEach(x=>wrap.append(node('div','screen-sw-rank',`${x.rank}위  ${x.nickname}  ·  ${(x.elapsed_ms/1000).toFixed(3)}초  ·  오차 ${(Math.abs(x.elapsed_ms-10000)/1000).toFixed(3)}초${x.winner?' 🏆':''}`)));
    if(!results.length)wrap.append(node('span','roster-empty','제출된 기록이 없습니다.'));
    setText('screen-sw-result-message',sw.mode==='practice'?'연습 결과입니다. 본게임에서는 모두 다시 시작합니다.':'🏆 최종 상위 3명 선정!');
  }
}

document.addEventListener('DOMContentLoaded',initialize);
})();
