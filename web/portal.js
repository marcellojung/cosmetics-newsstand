import {telegram} from './telegram.js'
import {mountCases} from './cases.js'

const $=id=>document.getElementById(id)
const esc=value=>String(value??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))
const roles={admin:'관리자',monitor:'모니터',pending:'승인 대기',blocked:'접근 차단'}
const allowed={admin:['news','cases','users'],monitor:['news','cases']}

function renderNews(feed,refresh){
 const {items,byUrl}=News.prepare(feed)
 const days=Object.keys(feed.editions).sort().reverse()
 const page=$('page')
 page.innerHTML='<div class="paper"><div class="edition"><strong id="updated"></strong><div class="actions"><select id="issues" aria-label="발행일"></select><button class="chip" id="refresh">새로고침</button></div></div>'+
 '<div class="mast"><h1>화장품 뉴스 스탠드</h1><p>K-뷰티 · 산업 · 연구 · 정책을 한 장에</p></div><nav id="topics" aria-label="주제"></nav>'+
 '<form id="search"><label for="query">주제별 모아보기</label><div class="field"><input type="search" id="query" placeholder="지난 호까지 검색" maxlength="120"></div><button class="chip">검색</button></form><section id="articles"></section></div>'
 $('updated').textContent=feed.updated?'최근 수집 '+feed.updated.slice(0,16).replace('T',' '):'첫 발행 준비 중'
 $('issues').innerHTML=days.map(d=>'<option>'+esc(d)+'</option>').join('')
 $('refresh').onclick=refresh
 let topic='1면',limit=40
 const article=(a,lead=false)=>{
  const h=lead?'h2':'h3'
  const href=/^https?:\/\//i.test(a.url)?a.url:'#'
  return '<article class="'+(lead?'lead':'headline')+'"><div class="kicker">'+esc(topic==='1면'?a.kinds[0]:topic)+'</div><'+h+'><a target="_blank" rel="noopener noreferrer" href="'+esc(href)+'">'+esc(a.title)+'</a></'+h+'><div class="byline">'+esc(a.name)+' · '+esc(a.day)+'</div><p>'+esc(a.summary)+'</p></article>'
 }
 function draw(){
  $('topics').innerHTML=News.topics.map(t=>'<button class="'+(topic===t?'active':'')+'" data-topic="'+esc(t)+'">'+esc(t)+'</button>').join('')
  const q=$('query').value.trim()
  let pool=q?News.search(items,q):(feed.editions[$('issues').value]||[]).map(u=>byUrl.get(u)).filter(Boolean).sort((a,b)=>b.day.localeCompare(a.day))
  if(topic!=='1면')pool=pool.filter(a=>a.kinds.includes(topic))
  if(!pool.length){$('articles').innerHTML='<p class="empty">표시할 기사가 없습니다.</p>';return}
  if(!q&&topic==='1면'){
   const {lead,grid,remaining,related,keywords}=News.front(pool)
   const rest=[...related,...grid,...remaining]
   $('articles').innerHTML='<div class="spread"><div class="front">'+article(lead,true)+rest.slice(0,limit).map(a=>article(a)).join('')+'</div><aside><div class="kicker">오늘의 키워드</div><img src="skincare.png" alt="">'+keywords.map(([w,n],i)=>'<button class="rank" data-word="'+esc(w)+'"><b>0'+(i+1)+'</b>'+esc(w)+'<span>'+n+'건</span></button>').join('')+'</aside></div>'
   pool=rest
  }else $('articles').innerHTML='<div class="topicHead"><h2>'+esc(q||topic)+' <small>'+pool.length+'건</small></h2></div>'+pool.slice(0,limit).map(a=>article(a)).join('')
  if(pool.length>limit)$('articles').insertAdjacentHTML('beforeend','<button id="more" class="more chip">기사 더 보기</button>')
 }
 $('articles').onclick=e=>{
  const b=e.target.closest('button');if(!b)return
  if(b.id==='more')limit+=40
  else if(b.dataset.word){$('query').value=b.dataset.word;limit=40}
  draw()
 }
 $('topics').onclick=e=>{if(e.target.dataset.topic){topic=e.target.dataset.topic;limit=40;draw()}}
 $('issues').onchange=()=>{$('query').value='';limit=40;draw()}
 $('search').onsubmit=e=>{e.preventDefault();limit=40;draw()}
 $('query').oninput=e=>{if(!e.target.value)draw()}
 draw()
}

function renderMembers(members,uid,decide){
 $('page').innerHTML='<section class="paper"><h2>가입 승인·등급 관리</h2><p class="muted">Google 로그인을 마친 계정입니다. 승인 전에는 자료를 열 수 없습니다.</p><p class="muted">모니터는 뉴스·행정처분·엑셀 이력을 볼 수 있습니다. 가입 승인과 계정 관리는 관리자만 할 수 있습니다.</p><p id="adminMessage" role="status"></p><div id="members"></div></section>'
 for(const m of members){
  const row=document.createElement('div')
  row.className='account'
  row.innerHTML='<div><strong>'+esc(m.email)+'</strong><small>'+esc(roles[m.grade])+' · '+esc(m.joined.slice(0,10))+' 가입</small></div>'
  if(m.uid===uid)row.insertAdjacentHTML('beforeend','<span class="tag">내 계정</span>')
  else{
   const select=document.createElement('select')
   select.setAttribute('aria-label',m.email+' 등급')
   for(const code of ['monitor','admin','blocked'])select.add(new Option(roles[code]+' ('+code+')',code))
   select.value=m.grade==='pending'?'monitor':m.grade
   const button=document.createElement('button')
   button.className='primary'
   const update=()=>{
    button.disabled=select.value===m.grade
    button.textContent=select.value==='blocked'?'차단':m.grade==='pending'?'가입 승인':'등급 변경'
   }
   select.onchange=update;update()
   button.onclick=async()=>{
    const next=select.value
    if(!window.confirm(m.email+' 계정의 상태를 '+roles[next]+'로 설정할까요?'))return
    button.disabled=select.disabled=true
    try{await decide(m,next)}
    catch{
     const msg=$('adminMessage')
     if(msg)msg.textContent='처리할 수 없습니다. 목록을 다시 열고 계정 상태를 확인하세요.'
     select.disabled=false;update()
    }
   }
   row.append(select,button)
  }
  $('members').append(row)
 }
}

export async function start(client){
 const callback=new URL(location.href)
 if(callback.hash==='#approvals')sessionStorage.setItem('stand-view','users')
 const hash=new URLSearchParams(callback.hash.slice(1))
 const interrupted=callback.searchParams.has('error')||hash.has('error')||callback.searchParams.has('code')
 $('message').textContent='로그인 확인 중…'
 let grade='',uid='',generation=0,current='',checking=false,recheck=false
 let retryTimer, signingOut=false, suspended=false
 function retry(){
  clearTimeout(retryTimer)
  retryTimer=setTimeout(()=>{if(!document.hidden)check()},10000)
 }
 const rpc=async(name,args)=>{
  const result=await client.rpc(name,args)
  if(result.error)throw result.error
  return result.data
 }
 function clear(){
  generation++;current='';grade='';uid=''
  $('page').replaceChildren();$('statusText').textContent='';$('grade').textContent=''
  $('app').hidden=true;$('gate').hidden=false
  $('cases').hidden=$('users').hidden=true
 }
 function gate(title,message,session){
  clear()
  $('title').textContent=title
  $('help').hidden=!!session
  $('google').hidden=!!session
  $('google').disabled=false
  $('check').hidden=$('leave').hidden=!session
  $('message').textContent=message
 }
 async function show(view){
  if(!allowed[grade]?.includes(view))return
  const id=++generation
  current=view
  sessionStorage.setItem('stand-view',view)
  $('page').replaceChildren()
  $('statusText').textContent='불러오는 중…'
  for(const k of ['news','cases','users'])$(k).classList.toggle('active',k===view)
  try{
   if(view==='users'){
    const members=await rpc('stand_members')
    if(id!==generation)return
    renderMembers(members,uid,async(m,next)=>{
     if(id!==generation)return
     await rpc('stand_decide',{target_id:m.uid,expected_email:m.email,expected_grade:m.grade,new_grade:next})
     if(id===generation)await show('users')
    })
    void telegram($('members').parentElement,rpc)
   }else{
    const kinds=view==='news'?['news']:['sanctions','archive']
    const {data,error}=await client.from('stand_feeds').select('kind,payload').in('kind',kinds)
    if(id!==generation)return
    if(error)throw error
    const feeds=Object.fromEntries(data.map(d=>[d.kind,d.payload]))
    if(view==='news'&&feeds.news)renderNews(feeds.news,()=>show('news'))
    else if(view==='cases'&&(feeds.sanctions||feeds.archive)){
     const container=document.createElement('div')
     $('page').append(container)
     mountCases(container,feeds.sanctions||{},feeds.archive||[])
    }else{
     $('statusText').textContent='아직 준비된 자료가 없습니다. 잠시 후 다시 확인하세요.'
     return
    }
   }
   $('statusText').textContent=''
  }catch{
   if(id===generation)$('statusText').textContent='자료를 불러오지 못했습니다. 권한과 연결을 확인하고 다시 시도하세요.'
  }
 }
 async function check(){
  if(signingOut||suspended)return
  if(checking){recheck=true;return}
  clearTimeout(retryTimer)
  checking=true
  const id=generation
  try{
   const {data:{session},error}=await client.auth.getSession()
   if(error)throw error
   if(id!==generation)return
   if(!session){
    if(interrupted)history.replaceState(null,'',location.pathname)
    gate('로그인',interrupted?'로그인을 완료하지 못했습니다. 같은 브라우저에서 다시 시도해 주세요.':'',false)
    return
   }
   const next=await rpc('stand_role')
   if(id!==generation)return
   if(!Object.hasOwn(allowed,next)){
    gate(next==='pending'?'가입 승인 대기':'접근 제한',next==='pending'?'가입 신청이 접수되었습니다. 관리자가 승인한 뒤 아래 버튼으로 확인하세요.':'관리자에게 계정 상태를 문의하세요.',true)
    return
   }
   if(grade===next&&uid===session.user.id)return
   clear()
   grade=next;uid=session.user.id
   $('grade').textContent=roles[grade]
   $('gate').hidden=true;$('app').hidden=false
   $('cases').hidden=!allowed[grade].includes('cases')
   $('users').hidden=grade!=='admin'
   const saved=sessionStorage.getItem('stand-view')
   await show(allowed[grade].includes(saved)?saved:'news')
  }catch{
   if(id===generation){
    // Hide protected data until authorization succeeds again. Keep the session.
    gate('연결 확인','연결을 확인하고 있습니다. 잠시 후 자동으로 다시 시도합니다.',true)
    retry()
   }
  }finally{
   checking=false
   if(recheck){recheck=false;void check()}
  }
 }
 async function logout(){
  if(signingOut)return
  signingOut=true
  clearTimeout(retryTimer)
  sessionStorage.removeItem('stand-view')
  gate('로그아웃 중','',false)
  $('google').hidden=true
  try{
   const {error}=await client.auth.signOut({scope:'local'})
   if(error)throw error
   location.replace(location.pathname)
  }catch{
   signingOut=false
   gate('로그아웃 실패','연결을 확인한 뒤 다시 로그아웃해 주세요.',true)
  }
 }
 $('google').onclick=async()=>{
  if($('google').hidden||$('google').disabled)return
  $('google').disabled=true
  $('message').textContent='Google 계정 선택 화면으로 이동합니다.'
  try{
   const {error}=await client.auth.signInWithOAuth({provider:'google',options:{
    redirectTo:new URL('.',location.href).href,queryParams:{prompt:'select_account'}
   }})
   if(error)throw error
  }catch{
   $('message').textContent='Google 로그인에 연결하지 못했습니다. 다시 시도해 주세요.'
   $('google').disabled=false
  }
 }
 for(const k of ['news','cases','users'])$(k).onclick=()=>show(k)
 $('check').onclick=check
 $('logout').onclick=$('leave').onclick=logout
 window.addEventListener('pageshow',e=>{if(e.persisted){suspended=false;void check()}})
 window.addEventListener('pagehide',()=>{suspended=true;clearTimeout(retryTimer);clear()})
 const verify=()=>{if(!document.hidden&&(current||!$('check').hidden))void check()}
 document.addEventListener('visibilitychange',verify)
 window.addEventListener('online',verify)
 setInterval(verify,60000)
 client.auth.onAuthStateChange((event,session)=>{
  if(signingOut)return
  if(event==='SIGNED_OUT'){
   clearTimeout(retryTimer)
   sessionStorage.removeItem('stand-view')
   gate('로그인','',false)
  }else if(event==='SIGNED_IN'||event==='TOKEN_REFRESHED'||event==='USER_UPDATED'){
   if(uid&&session?.user?.id!==uid)clear()
   // Run outside the auth callback to avoid waiting on the SDK's session lock.
   setTimeout(()=>void check(),0)
  }
 })
 return check()
}
