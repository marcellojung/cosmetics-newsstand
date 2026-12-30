'use strict'
const $ = id => document.getElementById(id)
const esc = t => String(t??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const icons = {
  older:'<path d="m15 5-7 7 7 7"/>', newer:'<path d="m9 5 7 7-7 7"/>',
  mark:'<path d="M6 3h12a1 1 0 0 1 1 1v17l-7-5-7 5V4a1 1 0 0 1 1-1z"/>',
  refresh:'<path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/>',
  moon:'<path d="M21 13a9 9 0 0 1-10-10 9 9 0 1 0 10 10" fill="currentColor"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>'
}
const icon = name=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+icons[name]+'</svg>'
const native = window.standHost || window.webkit?.messageHandlers?.stand
const send = command => native?.postMessage(command)
const read = (k,fallback)=>{try{return window.standHost ? native.read(k,fallback) : JSON.parse(localStorage.getItem('cosmetics.'+k)??'null')??fallback}catch{return fallback}}
const write = (k,v)=>{try{if(window.standHost)return native.write(k,v);localStorage.setItem('cosmetics.'+k,JSON.stringify(v))}catch{toast('현재 창에서만 저장됩니다.')}}
const state = {limit:60,day:'',topic:'1면',view:'home',query:'',source:'',light:read('light',false),marks:new Set(read('saved',[])),busy:false}
let db, items, byUrl, days, timer, failed, scheduled=false
const stamp = t => t ? t.slice(5,10).replace('-','.')+' '+t.slice(11,16) : ''
const pretty = d=>new Date(d+'T12:00:00').toLocaleDateString('ko-KR',{year:'numeric',month:'long',day:'numeric',weekday:'long'})
function toast(message) {
  $('toast').hidden=false
  $('toast').textContent=message
  clearTimeout(timer)
  timer=setTimeout(()=>$('toast').hidden=true,2800)
}
function receive(payload, running=false, automatic=false) {
  // Detail-only saves must not recreate the search form while the user types.
  if(payload?.sanctions?.last && db?.sanctions?.last===payload.sanctions.last &&
     db.sanctions.attempt===payload.sanctions.attempt && db.attempt===payload.attempt &&
     state.busy===running && scheduled===automatic){
    for(const [id,r] of Object.entries(payload.sanctions.records)){
      const old=db.sanctions.records[id]
      if(old && r.details?.length>(old.details?.length||0)){
        old.details=r.details
        if($('violation')?.dataset.id===id)window.receiveDetail(id,r.details[r.details.length-1])
      }
    }
    return
  }
  state.busy=running
  scheduled=automatic
  if(payload){
    const newest = !state.day || state.day===days?.[0]
    db=payload
    ;({items,byUrl}=News.prepare(db))
    days=Object.keys(db.editions).sort().reverse()
    if(newest || !days.includes(state.day))state.day=days[0]||''
    failed=Object.values(db.status||{}).filter(s=>s.error).length+Number(!!db.sanctions?.error)
  }
  render()
}
window.receive=receive
window.problem=message=>{state.busy=false;render();toast(message)}
function theme(){
  document.documentElement.classList.toggle('light',state.light)
  $('theme').innerHTML=state.light?icon('sun')+'라이트':icon('moon')+'다크'
  $('theme').title=state.light?'다크 모드로 전환':'라이트 모드로 전환'
}
const link = a => '<a target="_blank" rel="noopener noreferrer" href="'+esc(a.url)+'">'+esc(a.title)+'</a>'
const meta = a => esc(a.name)+' · '+a.day.replaceAll('-','.')+(a.date?'':' 수집')
function bookmark(a){
  const on=state.marks.has(a.url)
  return '<button class="mark '+(on?'on':'')+'" data-mark="'+esc(a.url)+'" aria-pressed="'+on+'" title="'+(on?'보관 해제':'기사 보관')+'" aria-label="'+(on?'보관 해제':'기사 보관')+' '+esc(a.title)+'">'+icon('mark')+'</button>'
}
function article(a,lead=false){
  const h=lead?'h2':'h3'
  const primary=a.kinds[0]
  const section=state.topic==='1면'||state.topic===primary?primary:state.topic+'<small>'+primary+'</small>'
  return '<div class="kicker">'+(lead?'1면 머리기사 · ':'')+section+'</div><div class="titleRow"><'+h+'>'+link(a)+'</'+h+'>'+bookmark(a)+'</div><div class="byline">'+meta(a)+'</div>'+
    (!lead&&a.summary&&a.summary!==a.title?'<p class="desc">'+esc(a.summary)+'</p>':'')
}
function empty(message) {
  return '<div class="empty">'+message+'<button data-action="'+(days.length?'home':'sources')+'">'+(days.length?'최신 호 보기':'수집 현황 보기')+'</button></div>'
}
function list(rows, heading,filter=true) {
  const filtered=filter&&state.source?rows.filter(a=>a.source===state.source):rows
  const options = Object.entries(db.sources).map(([id,s])=>'<option value="'+esc(id)+'" '+(state.source===id?'selected':'')+'>'+esc(s.name)+'</option>').join('')
  return '<div class="topicHead"><h2>'+esc(heading)+'<small>'+filtered.length+'건</small></h2>'+(filter?'<select id="sourceFilter" aria-label="출처 필터"><option value="">전체 출처</option>'+options+'</select>':'')+'</div>'+
    (filtered.length?'<div class="list">'+filtered.slice(0,state.limit).map(a=>'<article>'+article(a)+'</article>').join('')+'</div>'+(filtered.length>state.limit?'<button class="chip more" data-action="more">기사 더 보기 · '+(filtered.length-state.limit)+'건 남음</button>':''):
      empty(state.view==='saved'&&!state.source?'기사 옆 책갈피를 누르면 여기에 보관됩니다.':'일치하는 기사가 없습니다.'))
}
function front(rows) {
  if(!rows.length) return empty(state.busy?'최신 기사와 공지를 수집하고 있습니다.':'아직 수집된 기사가 없습니다.')
  const {lead,related,grid,remaining,keywords}=News.front(rows)
  const notices=rows.filter(a=>a.notice).slice(0,5)
  const rel=related.length?'<ul class="related">'+related.map(a=>'<li>'+link(a)+'<small>'+esc(a.name)+'</small></li>').join('')+'</ul>':(lead.summary?'<p class="desc">'+esc(lead.summary)+'</p>':'')
  return '<div class="spread"><div class="front"><article class="lead">'+article(lead,true)+rel+'</article><div class="grid">'+grid.map(a=>'<article>'+article(a)+'</article>').join('')+'</div>'+
    (remaining.length?list(remaining,'더 읽을 기사',false):'')+'</div><aside><div class="kicker">오늘의 키워드 <small>최신 기사 제목 기준</small></div><img src="skincare.png" alt="">'+
    keywords.map(([w,n],i)=>'<button class="rank" data-word="'+esc(w)+'"><b>0'+(i+1)+'</b>'+esc(w)+'<span>'+n+'건</span>'+icon('newer')+'</button>').join('')+
    (notices.length&&rows.some(a=>!a.notice)?'<section class="sideNews"><button class="kicker" data-topic="기관 공지">기관 공지 '+icon('newer')+'</button>'+notices.map(a=>'<a target="_blank" rel="noopener noreferrer" href="'+esc(a.url)+'">'+esc(a.title)+'<small>'+meta(a)+'</small></a>').join('')+'</section>':'')+
    '</aside></div>'
}
function render(){
  theme()
  Monitoring.setup()
  const special=state.view==='cases'||state.view==='watch'
  $('newsHead').hidden=special
  $('monitorStrip').innerHTML=state.view==='home'&&!state.query&&state.topic==='1면'&&days[0]===state.day?Monitoring.strip():''
  const i=days.indexOf(state.day), pub=db.published?.[state.day]
  const historical=state.day&&!pub
  $('date').textContent=state.day?pretty(state.day)+' · '+(historical?'기사 모음':'제'+(Object.keys(db.published).sort().indexOf(state.day)+1)+'호'):'첫 발행 준비 중'
  $('pub').textContent=(pub&&!db.review?pub.slice(11,16)+' 발행 · ':'')+'매일 06:00'
  $('previous').innerHTML=icon('older')
  $('next').innerHTML=icon('newer')
  $('previous').disabled=i<0||i>=days.length-1
  $('next').disabled=i<=0
  $('issues').innerHTML=days.map(d=>'<option '+(state.day===d?'selected':'')+' value="'+d+'">'+d.replaceAll('-','.')+'</option>').join('')
  $('issues').disabled=!days.length
  $('sync').textContent=state.busy?'수집 중…':db.review?'검수용 기사 · '+(days[0]||'').replaceAll('-','.'):db.updated?'뉴스 업데이트 '+stamp(db.updated):'수집 대기 중'
  $('refresh').innerHTML=icon('refresh')+(state.busy?'수집 중…':native?'오늘 호 다시 만들기':'최신 호 보기')
  $('refresh').disabled=state.busy
  document.querySelectorAll('.switch button').forEach(b=>b.classList.toggle('active',b.dataset.action===state.view))
  $('topics').innerHTML=News.topics.map(t=>'<button class="'+(state.topic===t?'active':'')+'" data-topic="'+t+'">'+t+'</button>').join('')
  $('notice').innerHTML=failed&&!state.busy?'<button data-action="sources">'+failed+'곳 수집 실패 · '+(db.review?'검수용 기사를 표시합니다':days.length?'출처별 상태 확인':'수집 현황 확인')+' ›</button>':''
  if(special){
    $('notice').innerHTML=''
    $('content').innerHTML=state.view==='cases'?Monitoring.cases():Monitoring.watchesView()
    return
  }
  const rows=(db.editions[state.day]||[]).map(url=>byUrl.get(url)).filter(Boolean).sort((a,b)=>b.day.localeCompare(a.day))
  let pool=state.view==='saved'?items.filter(a=>state.marks.has(a.url)):state.query?items:rows
  if(state.topic!=='1면')pool=pool.filter(a=>a.kinds.includes(state.topic))
  if(state.query)pool=News.search(pool,state.query)
  const heading=[state.view==='saved'?'보관함':'',state.topic==='1면'?'':state.topic,state.query?'“'+state.query+'” 검색 결과':''].filter(Boolean).join(' · ')
  $('content').innerHTML=heading?list(pool,heading):front(rows)
  if(state.query) $('content').querySelector('.topicHead')?.insertAdjacentHTML('beforeend',Monitoring.trackButton(state.query))
}
function dialog(type) {
  const about=type==='about'
  $('modalTitle').textContent=about?'기사 선정 기준':'수집 현황'
  $('details').innerHTML=about?
    '<p>한국 시간 매일 오전 6시에 네 매체의 최신 기사와 세 기관의 공지 목록을 모읍니다. 식약처는 화장품 관련 공지만 포함합니다.</p><p>1면은 최근 기사 중 여러 매체가 같은 단어를 사용한 보도를 우선합니다. 제목과 기사 소개를 바탕으로 주제를 분류합니다. 한 기사가 여러 주제에 속할 수 있습니다.</p><p>정책·규제에는 법령 개정, 정부 지원 정책, 안전기준과 단속 소식을 담습니다. 개별 제품의 허가 신청과 기능성 심사 통과는 연구·원료에서 확인하세요.</p><p>키워드 순위는 해당 호에서 가장 최근 날짜의 기사 제목에 같은 단어가 등장한 건수입니다. 검색은 지난 호를 포함해 제목, 목록 소개, 출처와 주제를 살핍니다. 단어를 띄어 쓰면 모두 포함한 결과를 보여 줍니다.</p><p>기사 날짜는 원문 게시일입니다. 날짜가 없으면 처음 수집한 날을 표시합니다. 첫 수집 이전 날짜는 게시일별로 묶은 기사 모음입니다.</p>':
    '<p>'+(db.review?'웹에서 확인한 기사를 담은 검수본입니다. 표시된 건수는 검수용 자료 기준입니다.':'마지막 수집 시도 '+(stamp(db.attempt)||'없음'))+'</p>'+
    Object.entries(db.sources).map(([k,s])=>{
      const status=db.status?.[k]
      return '<div class="sourceRow"><a href="'+esc(s.url)+'" target="_blank" rel="noopener noreferrer">'+esc(s.name)+' ↗</a><span>'+(status?.error?'수집 실패'+(status.last?' · 최근 성공 '+stamp(status.last):''):status?status.count+'건':'대기 중')+'</span></div>'
    }).join('')+'<div class="sourceRow"><div>'+Monitoring.source()+' · 화장품 행정처분</div><span>'+(db.sanctions?.error?'수집 실패':db.sanctions?.last?stamp(db.sanctions.last)+' · '+db.sanctions.count+'건':'대기 중')+'</span></div><p>매일 06:00 (한국 시간) · '+(window.standHost?.tray
      ? '창을 닫아도 트레이에서 자동 수집합니다. 로그인 시 자동 실행은 트레이 아이콘을 우클릭해 설정하세요.'+
        (scheduled?' 트레이 앱을 종료해도 로그인 중에는 예약 수집합니다.':'')
      :native?(scheduled?'앱을 닫아도 로그인 중 자동 수집':'앱 실행 중 자동 수집, 놓친 발행은 다음 실행 때 확인'):'검수본은 고정된 지면입니다. 자동 수집은 데스크톱 앱에서 실행됩니다.')+'</p>'+
    (native?'<button class="chip" data-action="schedule">'+(window.standHost?.tray
        ? (scheduled?'종료 후 예약 수집 해제':'트레이 앱 종료 후에도 예약 수집')
        : (scheduled?'백그라운드 수집 해제':'앱이 닫혀 있을 때도 수집'))+'</button>':'')
  $('modal').showModal()
}
function reset(day=days[0]||''){
  Object.assign(state,{day,limit:60,view:'home',topic:'1면',query:'',source:''})
  $('query').value=''
  render()
}
function step(n){
  if($('newsHead').hidden)return
  const day=days[days.indexOf(state.day)+n]
  if(day)reset(day)
}
function search(word){
  state.limit=60
  state.query=word.trim()
  state.source=''
  $('query').value=word
  render()
}
$('issues').onchange=e=>reset(e.target.value)
$('search').onsubmit=e=>{e.preventDefault();search($('query').value)}
$('query').oninput=e=>{if(!e.target.value&&state.query)search('')}
$('content').onchange=e=>{if(e.target.id==='sourceFilter'){state.source=e.target.value;render()}}
document.addEventListener('keydown',e=>{
  if($('modal').open||/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)||e.altKey||e.metaKey||e.ctrlKey)return
  if(e.key==='ArrowLeft')step(1)
  if(e.key==='ArrowRight')step(-1)
  if(e.key==='/'){e.preventDefault();($('caseQ')||$('watchQ')||$('query')).focus()}
})
document.addEventListener('submit',Monitoring.submit)
document.addEventListener('change',Monitoring.change)
document.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(!b)return
  Monitoring.click(b)
  const {action,topic,word,mark}=b.dataset
  if(mark){
    const has=state.marks.has(mark)
    if(has)state.marks.delete(mark);else state.marks.add(mark)
    write('saved',[...state.marks])
    if(state.view==='saved')render();else b.outerHTML=bookmark(byUrl.get(mark))
    toast(has?'보관함에서 뺐습니다.':'보관함에 저장했습니다.')
  }else if(topic){
    state.topic=topic;state.source=''
    if(topic==='1면'&&state.view==='home')reset(state.day);else render()
  }else if(word){state.topic='1면';search(word)}
  else switch(action){
    case 'more':state.limit+=60;render();break
    case 'theme':state.light=!state.light;theme();write('light',state.light);break
    case 'sources':case 'about':dialog(action);break
    case 'close':$('modal').close();break
    case 'schedule':$('modal').close();send('schedule');break
    case 'refresh':reset();if(native){state.busy=true;render();send('refresh')}break
    case 'home':reset();break
    case 'saved':reset(state.day);state.view='saved';render();break
    case 'older':step(1);break
    case 'newer':step(-1);break
  }
})
receive(window.initial||{sources:{},items:{},editions:{}},!!native)
if(native)send('ready')
