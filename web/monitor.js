const Monitoring = (() => {
  const base='https://nedrug.mfds.go.kr/pbp/CCBAO01/'
  const external = (url,label)=>'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+' ↗</a>'
  const source=()=>external(base+'getList?searchTypeCode=C','의약품안전나라')
  const official=r=>external(base+'getItem?dispsApplySeq='+encodeURIComponent(r.id)+'&searchTypeCode=C','처분 원문')
  const label = (kind,txt)=>'<span class="tag '+kind+'">'+esc(txt)+'</span>'
  const fmt = t => t ? t.slice(0,10).replaceAll('-','.')+' '+t.slice(11,16) : '확인 전'
  const prefs={q:'',kind:'',from:'',to:'',tab:'all',limit:25,focus:'',unread:false}
  const kinds=['광고','판매','제조','수입','등록취소','과징금','시정명령','기타']
  let watches, readTo, data, records, changes, feed, groups, unseen, fresh
  function setup(){
    const m=db.sanctions||{}
    data=m
    records=Object.values(m.records||{}).sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id))
    changes=[...(m.changes||[])].reverse()
    feed=Tracker.timeline(m,items)
    watches ??= read('watchlist',[])
    readTo ??= read('readTo',0)
    groups=watches.map(w=>({...w,...Tracker.follow(feed,w.word,w.seen)}))
    unseen=changes.slice(0,Math.max(0,changes.length-readTo))
    fresh=new Set(groups.flatMap(g=>g.fresh.map(r=>r.key)))
    $('casesNav').innerHTML='행정처분'+(m.error?' <em>!</em>':unseen.length?' <em>'+unseen.length+'</em>':'')
    $('watchNav').innerHTML='관심 이슈'+(fresh.size?' <em>'+fresh.size+'</em>':'')
  }
  function isTracking(word){return watches.some(w=>Tracker.normalize(w.word)===Tracker.normalize(word))}
  function trackButton(word, text='이슈 추적'){
    if(!Tracker.normalize(word).replaceAll(',',''))return ''
    const on=isTracking(word)
    return '<button class="chip follow '+(on?'following':'')+'" data-track="'+esc(word)+'" title="'+esc(word)+'">'+(on?'✓ 추적 중':'＋ '+text)+'</button>'
  }
  const badge=n=>n?'<em>'+n+'</em>':''
  const warn=()=>data.error?'<p class="warning" role="status">목록 갱신 실패 · '+(data.last?'마지막으로 확인한 자료입니다.':'공식 사이트에서 직접 확인해 주세요.')+' '+esc(data.error)+'</p>':''
  function strip(){
    const latest=records.find(r=>!r.missing)
    const status=data.error?'갱신 실패':data.last?'공개 목록 '+data.count+'건':'확인 대기'
    return '<div class="monitorStrip"><button data-action="cases"><strong>화장품 행정처분</strong> '+status+' '+(unseen.length?badge(unseen.length)+' 미확인 변동':latest?'<span>최근 처분일 '+latest.date+'</span>':'')+' '+icon('newer')+'</button>'+
      '<button data-action="watch">관심 이슈 '+watches.length+'개 '+badge(fresh.size)+icon('newer')+'</button></div>'
  }
  function changeDetails(c){
    if(c.event!=='changed'&&c.event!=='returned')return ''
    const diff=Object.entries(Tracker.fields).filter(([field])=>c.before[field]!==c.after[field])
    return diff.map(([field,name])=>'<div class="diff"><b>'+name+'</b><p>이전 · '+esc(c.before[field]||'미기재')+'</p><p>변경 · '+esc(c.after[field]||'미기재')+'</p></div>').join('')
  }
  function savedDetails(record, pending=false) {
    const versions=record.details||[]
    const latest=versions[versions.length-1]
    const outdated=latest && !record.missing && latest.revision!==record.revision
    const status=pending?'상세 원문을 확인하고 있습니다…':'저장된 상세 정보가 없습니다. '+official(record)
    if(!latest)return '<p>'+status+'</p>'
    const fields=d=>'<dl><dt>위반 내용</dt><dd>'+esc(d.violation)+'</dd><dt>근거 법령</dt><dd>'+esc(d.law||'미기재')+'</dd></dl>'
    return (outdated?'<p class="warning">이전 기록입니다. '+(pending?status:'변경 후 상세 원문을 확인하지 못했습니다.')+'</p>':'')+
      fields(latest)+'<small>상세 원문 저장 '+fmt(latest.at)+'</small>'+
      versions.slice(0,-1).reverse().map(d=>'<details><summary>이전 상세 기록 · '+fmt(d.at)+'</summary>'+fields(d)+'</details>').join('')
  }
  function showDetail(number, fields) {
    const record=data.records[number]
    if(!record)return
    if(fields.violation && fields.revision===record.revision){
      record.details??=[]
      if(!record.details.some(d=>d.revision===fields.revision))record.details.push(fields)
    }
    const target=$('violation')
    if(!target||target.dataset.id!==number)return
    target.innerHTML=savedDetails(record)
  }
  window.receiveDetail=showDetail
  function detail(id) {
    const r=data.records[id]
    if(!r)return
    const events=changes.filter(c=>c.id===id)
    const latest=r.details?.[r.details.length-1]
    const fetchDetail=native&&(!latest||(!r.missing&&latest.revision!==r.revision))
    const keyword=Tracker.company(r.company)
    const related=feed.filter(a=>a.article&&Tracker.matches(a.text,keyword))
    $('modalTitle').textContent=r.company
    $('details').innerHTML='<div class="caseInfo"><div class="caseTools">'+official(r)+trackButton(keyword,'업체 추적')+'</div>'+
      (r.missing?'<p class="warning">'+fmt(r.missing)+'에 공개 목록에서 빠진 것을 확인했습니다. 이 사실만으로 처분 취소 여부를 알 수 없습니다.</p>':'')+
      '<dl><dt>공고 번호</dt><dd>'+esc(id)+'</dd><dt>처분일자</dt><dd>'+r.date+'</dd><dt>공개종료일자</dt><dd>'+r.until+'</dd>'+(r.product?'<dt>품목명</dt><dd>'+esc(r.product)+'</dd>':'')+
      '<dt>처분명</dt><dd>'+esc(r.action)+'</dd></dl>'+
      '<div id="violation" data-id="'+id+'" role="status">'+savedDetails(r,fetchDetail)+'</div>'+
      '<p>공개종료일은 게시 종료일입니다. 실제 업무정지 기간은 처분명과 원문에서 확인하세요.</p>'+
      '<h3>목록 변동 이력</h3>'+
      (r.lastSeen||!r.missing?'<p>마지막 공개 확인 '+fmt(r.lastSeen||data.last)+'</p>':'')+
      events.map(c=>'<div class="event">'+fmt(c.at)+' · '+Tracker.eventLabels[c.event]+changeDetails(c)+'</div>').join('')+
      (!events.some(c=>c.event==='new')?'<div class="event">'+fmt(r.first)+' · 최초 수집</div>':'')+
      '<h3>업체명과 일치하는 기사·공지 '+related.length+'건</h3>'+
      (related.length?'<p>동일한 표현이 포함된 자료입니다. 해당 처분과의 관련성은 원문에서 확인하세요.</p>'+related.slice(0,6).map(a=>'<div class="event">'+link(a.article)+'<small>'+meta(a.article)+'</small></div>').join(''):'<p>현재 수집된 자료에 일치하는 보도가 없습니다.</p>')+
      '<button class="chip" data-timeline="'+esc(keyword)+'">이슈 흐름 보기 '+icon('newer')+'</button></div>'
    if(!$('modal').open)$('modal').showModal()
    $('modal').scrollTop=0
    if(fetchDetail)send({detail:id})
  }
  function row(r,c=null){
    const info=c?(c.after||c.before):r
    const pending=unseen.find(x=>x.id===r.id)
    const tag=c?label('alert',Tracker.eventLabels[c.event]):r.missing?label('archived','목록에서 빠짐'):pending?label('alert',Tracker.eventLabels[pending.event]):''
    return '<article class="caseRow"><div class="caseCompany"><button data-case="'+r.id+'">'+esc(info.company)+'</button>'+tag+
      (c?'<small>'+fmt(c.at)+' 확인</small>':r.missing?'<small>'+fmt(r.missing)+' 확인</small>':'')+'</div><div class="caseText">'+(info.product?'<b>'+esc(info.product)+'</b>':'')+esc(info.action)+
      (c?changeDetails(c):'')+'</div><div class="caseDates"><span>'+info.date+'</span><small>공개 종료 '+info.until+'</small></div>'+
      '<div class="caseButtons"><button data-case="'+r.id+'">'+(r.missing?'기록 보기':'상세 보기')+' '+icon('newer')+'</button>'+official(r)+'</div></article>'
  }
  const more=count=>count>prefs.limit?'<button class="chip more" data-mon="more">더 보기 · '+(count-prefs.limit)+'건 남음</button>':''
  function listCases(){
    const changeMode=prefs.tab==='changes'
    const missing=records.filter(r=>r.missing)
    const visible=prefs.tab==='missing'?missing:prefs.tab==='listed'?records.filter(r=>!r.missing):records
    let entries=changeMode?changes.map(c=>({c,r:data.records[c.id]})):visible.map(r=>({r}))
    entries=entries.filter(({c,r})=>{
      const info=c?(c.after||c.before):r
      return Tracker.matches(Tracker.text(info)+'|'+r.id+(c?.before?'|'+Tracker.text(c.before):''),prefs.q)&&
        (!prefs.kind||Tracker.kind(info).includes(prefs.kind))&&
        (!prefs.from||info.date>=prefs.from)&&(!prefs.to||info.date<=prefs.to)
    })
    const chosen=!!(prefs.kind||prefs.from||prefs.to||prefs.q)
    const tab=(key,name,count,extra='')=>'<button data-mon="'+key+'" aria-pressed="'+(prefs.tab===key)+'" class="'+(prefs.tab===key?'selected':'')+'">'+name+' '+count+extra+'</button>'
    return '<div class="caseTabs">'+tab('all','전체 이력',records.length)+tab('listed','공개 목록',data.count??'–')+
      tab('missing','목록에서 빠짐',missing.length)+tab('changes','변동 이력',changes.length,unseen.length?' <em>미확인 '+unseen.length+'</em>':'')+
      (changeMode&&unseen.length?'<button class="chip" data-mon="read">전체 변동 확인 처리</button>':'')+
      (chosen?'<span>검색 결과 '+entries.length+'건</span><button data-mon="clear">필터 초기화</button>':'')+'</div>'+
      (prefs.from&&prefs.to&&prefs.from>prefs.to?'<p class="warning">시작일이 종료일보다 늦습니다.</p>':'')+
      (entries.length?'<div class="caseRow caseLabels"><span>업체명</span><span>처분명 · 대상 품목</span><span>처분일자</span><span>확인</span></div>'+
      entries.slice(0,prefs.limit).map(({r,c})=>row(r,c)).join('')+more(entries.length):
      '<p class="empty">'+(chosen?'검색 조건과 일치하는 기록이 없습니다.':!data.last?'화장품 공개 목록을 아직 확인하지 못했습니다.':prefs.tab==='missing'?'현재 공개 목록에서 빠진 기록이 없습니다.':'첫 수집 이후 확인된 변동이 없습니다.')+'</p>')
  }
  function header(title, intro){
    return '<div class="monitorHead"><div><h2>'+title+'</h2><p>'+intro+'</p></div>'+
      (native?'<button class="chip" data-mon="refresh" '+(state.busy?'disabled':'')+'>'+icon('refresh')+(state.busy?'확인 중…':'행정처분 새로고침')+'</button>':'')+'</div>'+warn()
  }
  function cases(){
    const choices=kinds.map(k=>'<option '+(prefs.kind===k?'selected':'')+'>'+k+'</option>').join('')
    return header('화장품 행정처분',source()+' · 품목구분 화장품 · 마지막 확인 '+fmt(data.last))+
      '<form id="caseSearch"><div class="field"><input type="search" id="caseQ" aria-label="행정처분 검색" placeholder="업체명, 제품명, 처분 내용 검색" value="'+esc(prefs.q)+'" maxlength="100"></div>'+
      '<button class="chip">검색</button><select id="caseType" aria-label="처분 유형"><option value="">모든 유형</option>'+choices+'</select>'+
      '<label>처분일 <span class="dateControl" data-hint="시작일"><input type="date" id="caseFrom" aria-label="처분일 검색 시작" value="'+prefs.from+'"></span></label> ~ <span class="dateControl" data-hint="종료일"><input type="date" id="caseTo" aria-label="처분일 검색 종료" value="'+prefs.to+'"></span></form>'+
      '<div class="monitorNote"><span>공개 목록에서 빠진 처분도 이 Mac에 보관합니다. 목록에서 빠졌다는 사실만으로 처분 취소 여부를 알 수 없습니다.</span>'+trackButton(prefs.q)+'</div>'+
      '<section id="caseResults">'+listCases()+'</section>'
  }
  function watchesView(){
    const active=groups.find(g=>g.word===prefs.focus)
    const all=active||!prefs.focus
    const matches=active?active.hits:all?feed.filter(a=>groups.some(g=>g.hits.includes(a))):Tracker.follow(feed,prefs.focus).hits
    const pending=active?new Set(active.fresh.map(x=>x.key)):all?fresh:new Set()
    const rows=prefs.unread?matches.filter(a=>pending.has(a.key)):matches
    const watchButtons=groups.map(g=>'<button class="'+(prefs.focus===g.word?'selected':'')+'" data-timeline="'+esc(g.word)+'">'+esc(g.word)+' '+badge(g.fresh.length)+'</button>').join('')
    const addWord=prefs.focus&&!active?trackButton(prefs.focus,'이슈 추적'):''
    return header('관심 이슈','업체·제품·주제를 등록하면 행정처분과 기사, 공지를 날짜순으로 모읍니다.')+
      '<form id="trackForm"><div class="field"><input type="search" id="watchQ" aria-label="관심 이슈 입력" placeholder="업체명, 제품명 또는 키워드 입력" maxlength="100" required></div><button class="chip">＋ 이슈 등록</button></form>'+
      '<div class="caseTabs"><button data-timeline="" class="'+(!prefs.focus?'selected':'')+'">전체 '+badge(fresh.size)+'</button>'+watchButtons+'</div>'+
      (!watches.length&&!prefs.focus?'<div class="empty">관심 키워드를 등록하거나 행정처분 상세에서 ‘업체 추적’을 눌러보세요.</div>':
      '<div class="watchTools"><h3>'+esc(prefs.focus||'전체 이슈')+' · '+rows.length+'건</h3>'+addWord+
      (active?'<button data-unfollow="'+esc(active.word)+'">추적 해제</button>':'')+
      (pending.size?'<button class="chip" data-mon="unread">'+(prefs.unread?'전체 보기':'새 소식 '+pending.size+'건')+'</button><button data-mon="seen">확인 처리</button>':'')+'</div>'+
      '<p class="monitorNote">키워드가 일치한 자료입니다. 같은 이름이 등장해도 해당 처분과 관련된 보도인지는 원문에서 확인하세요.</p>'+
      (rows.length?rows.slice(0,prefs.limit).map(a=>'<article class="timelineRow"><time>'+a.date+'</time><div>'+label(a.row?'official':'',a.source)+(pending.has(a.key)?label('alert','새 소식'):'')+'</div><div>'+
        (a.article?'<h3>'+link(a.article)+'</h3><small>'+esc(a.article.name)+'</small>':'<button data-case="'+a.row.id+'">'+esc((a.change?.after||a.change?.before||a.row).company)+' '+icon('newer')+'</button><p>'+esc((a.change?.after||a.change?.before||a.row).action)+'</p>'+(a.change?changeDetails(a.change):'')+(a.row.missing?label('alert','현재 목록 미표시'):''))+
        '</div></article>').join('')+more(rows.length):'<div class="empty">현재 일치하는 자료가 없습니다. 다음 수집 때 다시 확인합니다.</div>'))
  }
  function show(view,focus=''){
    state.view=view
    Object.assign(prefs,{limit:25,focus,unread:false})
    render()
    window.scrollTo(0,0)
  }
  function follow(value){
    const word=value.trim()
    if(!Tracker.normalize(word).replaceAll(',',''))return toast('구체적인 업체명이나 키워드를 입력하세요.')
    const found=watches.find(w=>Tracker.normalize(w.word)===Tracker.normalize(word))
    if(!found){
      watches.push({word,seen:Tracker.follow(feed,word).hits.map(x=>x.key)})
      write('watchlist',watches)
      toast('‘'+word+'’ 이슈를 추적합니다.')
    }
    if($('modal').open)$('modal').close()
    show('watch',found?.word||word)
  }
  function submit(e){
    if(e.target.id==='caseSearch'){
      e.preventDefault()
      prefs.q=$('caseQ').value.trim()
      prefs.limit=25
      render()
    }else if(e.target.id==='trackForm'){
      e.preventDefault()
      follow($('watchQ').value)
    }
  }
  function click(b){
    const {action,mon,track,timeline,unfollow}=b.dataset
    if(action==='cases'||action==='watch')return show(action)
    if(b.dataset.case)return detail(b.dataset.case)
    if(track!==undefined)return follow(track)
    if(timeline!==undefined){
      if($('modal').open)$('modal').close()
      return show('watch',timeline)
    }
    if(unfollow!==undefined){
      watches=watches.filter(w=>w.word!==unfollow)
      write('watchlist',watches)
      return show('watch')
    }
    switch(mon){
      case 'refresh':state.busy=true;send('monitor');break
      case 'clear':Object.assign(prefs,{q:'',kind:'',from:'',to:'',limit:25});break
      case 'changes':case 'listed':case 'missing':case 'all':prefs.tab=mon;prefs.limit=25;break
      case 'read':readTo=changes.length;write('readTo',readTo);break
      case 'more':prefs.limit+=25;break
      case 'unread':prefs.unread=!prefs.unread;break
      case 'seen':
        for(const w of watches)if(!prefs.focus||w.word===prefs.focus)w.seen=Tracker.follow(feed,w.word).hits.map(x=>x.key)
        write('watchlist',watches);prefs.unread=false;break
      default:return
    }
    render()
  }
  document.addEventListener('input',e=>{
    if(e.target.id==='caseQ' && !e.target.value && prefs.q){
      prefs.q=''
      prefs.limit=25
      render()
      $('caseQ').focus()
    }
  })
  function change(e){
    const prop={caseType:'kind',caseFrom:'from',caseTo:'to'}[e.target.id]
    if(prop){
      prefs[prop]=e.target.value
      if(e.target.type==='date')e.target.setAttribute('value',e.target.value)
      prefs.limit=25
      $('caseResults').innerHTML=listCases()
    }
  }
  return {setup,strip,cases,watchesView,click,change,submit,trackButton,source}
})()
