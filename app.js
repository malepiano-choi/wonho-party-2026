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
  window.WONHO={ $,setText,show,node,storage,validCode,currentCode,failText,notice,createClient };
})();
