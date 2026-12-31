// The original owner is checked by the database on every call. Never cache the bot token.
export async function telegram(container,rpc){
 const section=document.createElement('details')
 section.className='telegram'
 section.innerHTML='<summary>텔레그램 알림</summary><p class="muted">가입 신청과 자동 수집 실패를 개인 채팅으로 받습니다. 신청자 이메일은 관리자 화면에서만 확인할 수 있습니다.</p><div class="controls"></div><p role="status" aria-live="polite"></p>'
 const controls=section.querySelector('.controls'),status=section.querySelector('[role=status]')
 let busy=false, timer
 const stop=()=>{clearInterval(timer);timer=null}
 const add=(label,run)=>{
  const b=document.createElement('button')
  b.type='button';b.className='chip';b.textContent=label;b.onclick=run
  controls.append(b)
 }
 async function request(action='status',token=null){
  if(busy||!container.isConnected)return
  busy=true
  for(const b of controls.querySelectorAll('button'))b.disabled=true
  if(action!=='status')status.textContent='연결 상태를 확인하고 있습니다.'
  try{
   const state=await rpc('stand_telegram',{action,bot_token:token})
   if(!container.isConnected||!state||typeof state.connected!=='boolean'){
    if(state?.error==='token')status.textContent='봇 토큰을 확인하고 다시 시도하세요.'
    if(state?.error==='webhook')status.textContent='다른 서비스와 연결되지 않은 전용 봇을 사용하세요.'
    return
   }
   if(!section.isConnected)container.append(section)
   controls.replaceChildren()
   if(state.connected){
    stop()
    section.querySelector('summary').textContent='텔레그램 알림 · 연결됨'
    status.textContent=state.error==='delivery'?'전송에 실패해 재시도 중입니다. 봇 차단 여부를 확인하세요.':
     '@'+state.username+' 개인 채팅으로 알림을 받습니다.'+(state.last_sent?' 최근 전송 '+new Date(state.last_sent).toLocaleString('ko-KR'):'')
    add('알림 중지',()=>{if(window.confirm('텔레그램 전송을 중지하고 채팅 연결을 해제할까요?'))request('pause')})
   }else if(state.pairing&&/^[a-z0-9_]{5,32}$/i.test(state.username)&&/^[a-f0-9-]{36}$/i.test(state.pairing)){
    section.querySelector('summary').textContent='텔레그램 알림 · 연결 대기'
    const a=document.createElement('a')
    a.href='https://t.me/'+state.username+'?start='+state.pairing
    a.target='_blank';a.rel='noopener noreferrer';a.className='primary';a.textContent='텔레그램에서 봇 열기'
    controls.append(a)
    status.textContent='10분 안에 본인의 텔레그램에서 시작(Start)을 누르세요. 이 링크는 공유하지 마세요. 연결 확인은 약 1분 걸립니다.'
    add('연결 확인',()=>request())
    add('취소',()=>request('pause'))
    if(!timer)timer=setInterval(()=>{
     if(!section.isConnected)return stop()
     if(section.open&&!document.hidden)request()
    },15000)
   }else{
    stop()
    section.querySelector('summary').textContent='텔레그램 알림 · 연결 안 됨'
    if(state.configured)add('저장된 봇 다시 연결',()=>request('resume'))
    const input=document.createElement('input')
    input.type='password';input.autocomplete='off';input.spellcheck=false
    input.placeholder='BotFather 전용 봇 토큰';input.setAttribute('aria-label',input.placeholder)
    controls.append(input)
    add(state.configured?'다른 봇 연결':'봇 연결',()=>{
     const value=input.value.trim()
     input.value=''
     if(!/^[0-9]{5,15}:[a-zA-Z0-9_-]{30,64}$/.test(value)){
      status.textContent='BotFather가 발급한 봇 토큰 형식을 확인해 주세요.';return
     }
     request('connect',value)
    })
    status.textContent='토큰은 Supabase Vault에 암호화해 저장합니다. 연결을 중지해도 토큰은 유지됩니다.'
   }
  }catch{
   if(section.isConnected)status.textContent='연결을 확인할 수 없습니다. 잠시 후 다시 시도하세요.'
  }finally{
   busy=false
   for(const b of controls.querySelectorAll('button'))b.disabled=false
  }
 }
 await request()
}
