/* WONHO PLAY 7단계 공통 실행기.
 * 이 파일에는 게임 목록, 관리자 비밀번호 및 비밀키가 들어 있지 않습니다.
 */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const setText = (id, value) => {const el=$(id); if(el) el.textContent=String(value??'');};
  const show = (id, visible) => {const el=$(id);if(el) el.hidden=!visible;};
  const node = (tag, cls, text) => {
    const el=document.createElement(tag);
    if(cls) el.className=cls;
    if(text!==undefined) el.textContent=String(text);
    return el;
  };
  const storage = {
    get(k){try{return localStorage.getItem(k);}catch{return null;}},
    set(k,v){try{localStorage.setItem(k,String(v));}catch{/* 로컬 저장 차단 */}},
    remove(k){try{localStorage.removeItem(k);}catch{/* 로컬 저장 차단 */}}
  };
  const validCode = (code) => /^[A-F0-9]{8,32}$/.test(String(code||'').trim().toUpperCase());
  const currentCode = () => (new URLSearchParams(location.search).get('code')||'').trim().toUpperCase();
  const failText = (error) => {
    const msg=error?.message||String(error||'알 수 없는 오류');
    if(/rate limit|too many requests|429/i.test(msg))
      return '요청이 일시적으로 제한되었습니다. 학교 Wi-Fi에서 여러 사람이 동시에 로그인하면 제한될 수 있습니다. ('+msg+')';
    return msg;
  };
  const notice = (text, type='') => {
    const el=$('system-notice');if(!el)return;
    el.textContent=text;el.className='status-banner '+type;el.hidden=!text;
  };
  function createClient(){
    const c=window.WONHO_CONFIG||{};
    if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(c.supabaseUrl||'')||
       !/^sb_publishable_[A-Za-z0-9_-]+$/.test(c.supabasePublishableKey||'')){
      notice('Supabase 설정 파일(config.js)의 프로젝트 주소 또는 공개용 키를 확인해 주세요.','error');return null;
    }
    if(!window.supabase?.createClient){
      notice('데이터 연결 모듈을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.','error');return null;
    }
    return window.supabase.createClient(c.supabaseUrl,c.supabasePublishableKey,{
      auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}
    });
  }
  const PRESENT={
    rps:{name:'가위바위보',icon:'✊✌️✋',sentences:['이번 게임에서는 사회자와 가위바위보를 합니다.','주어진 10초 동안 가위·바위·보 중 하나를 선택해 주세요.','마지막까지 살아남은 3명이 상품을 받습니다!']},
    stopwatch:{name:'10초 맞추기',icon:'⏱️',sentences:['연습게임에서는 7초, 본게임에서는 10초를 맞힙니다.','마음속으로 시간을 센 뒤 정확한 순간에 멈추기를 눌러 주세요.','본게임에서 10초에 가장 가까운 3명이 상품을 받습니다!']},
    quiz:{name:'도전 원호벨!',icon:'🔔',sentences:['원호초등학교에 관한 재미있는 퀴즈 10문제에 도전합니다.','20초 안에 정답을 고르세요. 정확하고 빠르게 맞힐수록 높은 점수를 받습니다.','최종 점수가 가장 높은 3명이 상품을 받습니다!']},
    tug:{name:'셋이서 하나되어',icon:'🪢',sentences:['무작위로 편성된 팀원들과 힘을 합쳐 줄다리기를 합니다.','연습 7초, 본게임 10초 동안 화면의 줄을 최대한 빠르게 터치해 주세요.','줄을 가장 멀리 당긴 1위 팀의 모든 팀원이 상품을 받습니다!']},
    bingo:{name:'빙고',icon:'▦',sentences:['참가자마다 서로 다른 5×5 숫자 빙고판을 받습니다.','내 차례가 오면 10초 안에 숫자를 선택해 주세요.','빙고 3줄을 완성하고 빙고 버튼을 가장 먼저 누른 3명이 상품을 받습니다!']},
    raffle:{name:'행운권 추첨',icon:'🎱',sentences:['이번 게임은 모든 참가자에게 행운의 기회가 주어지는 추첨 게임입니다.','추첨기가 7초 동안 돌아간 뒤 행운의 당첨자를 공개합니다.','당첨자는 추첨된 순서대로 원하는 상품 번호를 선택합니다!']}
  };
  const bingoSvg=`<svg viewBox="0 0 100 100" width="1em" height="1em" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect x="7" y="7" width="86" height="86" rx="12" fill="#284775" stroke="#a6dbff" stroke-width="5"/><g stroke="#aad3ff" stroke-width="3"><path d="M24 10V91M41 10V91M58 10V91M75 10V91M10 24H90M10 41H90M10 58H90M10 75H90"/></g><path d="M14 14l19 19m0-19L14 33M46 46l22 22m0-22L46 68M64 12l22 22m0-22L64 34" stroke="#ffbc78" stroke-linecap="round" stroke-width="7"/></svg>`;
  const raffleSvg=`<svg viewBox="0 0 100 110" width="1em" height="1em" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M48 84v13M20 101h60" stroke="#fdc45f" stroke-width="6" stroke-linecap="round"/><circle cx="48" cy="43" r="38" fill="#273a5a" stroke="#ffca75" stroke-width="6"/><path d="M11 43h74M48 6c-30 20-30 56 0 74M48 6c30 20 30 56 0 74" fill="none" stroke="#9cb7cf" stroke-width="3"/><g stroke="#fff" stroke-width="1"><circle cx="31" cy="31" r="9" fill="#ff786a"/><circle cx="57" cy="24" r="9" fill="#72dcb8"/><circle cx="37" cy="56" r="9" fill="#ffcf68"/><circle cx="64" cy="56" r="9" fill="#a59cf4"/></g><path d="M74 80l14 10" stroke="#ffca75" stroke-width="6" stroke-linecap="round"/></svg>`;
  function setGameIcon(el,key){if(!el)return;el.replaceChildren(); if(key==='bingo'||key==='raffle')el.innerHTML=key==='bingo'?bingoSvg:raffleSvg;else el.textContent=PRESENT[key]?.icon||'✨';}
  const setGameIntro=(el,key)=>{if(!el)return;el.replaceChildren();(PRESENT[key]?.sentences||[]).forEach((t,i)=>{const line=node('p',i===2?'intro-emphasis':'intro-line',t);el.append(line);});};
  window.WONHO_PRESENT=PRESENT;
  window.WONHO={ $,setText,show,node,storage,validCode,currentCode,failText,notice,createClient,setGameIcon,setGameIntro,PRESENT };
})();
