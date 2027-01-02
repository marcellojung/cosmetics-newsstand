const {JSDOM}=require('jsdom')
const {buildSync}=require('esbuild')
const fs=require('fs')
const assert=require('node:assert/strict')
const code=buildSync({entryPoints:['portal.js'],bundle:true,write:false,format:'iife',globalName:'portal'}).outputFiles[0].text
const html=fs.readFileSync('index.html','utf8')
const newsJS=fs.readFileSync('../shared/web/news.js','utf8')
const day='2026-05-02'
const url='https://example.org/news'
const article={source:'sample',title:'테스트 신제품',date:day,summary:'공개 뉴스',url}
const news={items:{[url]:article},editions:{[day]:[url]},sources:{sample:{name:'뉴스'}}}
const sanctions={records:{123:{id:'123',date:day,company:'표본',action:'광고업무정지',details:[{violation:'의약품 오인'}]}},
 changes:[{event:'new',at:day,id:'123',after:{company:'표본',date:day,action:'광고업무정지'}}]}
const ended={id:'124',date:'2025-01-15',company:'종료 표본',action:'판매업무정지'}
sanctions.records[124]={...ended,missing:day}
sanctions.changes.unshift({event:'missing',at:day,id:'124',before:ended})
const archive=[{d:'2024-01-01',co:'과거자료',kind:'CLAIM',cat:'의약품 오인',when:'공고일',ref:['2024 공고 7행'],act:'광고업무정지'}]
archive.push({...archive[0],co:'㈜ 표 본',d:day,when:'처분일',why:'중복원문',ref:['2026 공고 9행']})
const feeds={news,sanctions,archive}
const tick=()=>new Promise(resolve=>setImmediate(resolve))
async function check(grade){
 const dom=new JSDOM(html,{url:'https://example.org/newsstand/',runScripts:'outside-only'})
 const w=dom.window, $=id=>w.document.getElementById(id)
 const calls=[],members=[{uid:'abc',email:'one@example.org',grade:'admin',joined:day},{uid:'def',grade:'pending',email:'two@example.org',joined:day}]
 const client={
  auth:{signInWithOAuth:async args=>{calls.push(args);return {error:Error('offline')}},getSession:async()=>({data:{session:grade?{user:{id:'abc'}}:null}}),onAuthStateChange(){}},
  rpc:async(name,args)=>{calls.push(name);if(name==='stand_telegram')return {data:{configured:false,connected:false}};if(name==='stand_decide'){assert.equal(args.new_grade,'monitor');assert.equal(args.target_id,'def');members[1].grade='monitor'}
   return {data:name==='stand_role'?grade:members}},
  from:()=>({select:()=>({in:async(_,kinds)=>{calls.push(...kinds);return {data:kinds.map(kind=>({kind,payload:feeds[kind]}))}}})})
 }
 try{
  w.confirm=()=>true
  w.eval(newsJS+'\n'+code+'\nwindow.runPortal=portal.start')
  await w.runPortal(client)
  if(!grade||['blocked','pending'].includes(grade)){
   assert.equal($('app').hidden,true)
   assert.equal(calls.includes('news'),false)
   assert.equal($('signin'),null)
   assert.equal($('google').hidden,!!grade)
   if(!grade){
    await $('google').onclick()
    assert.equal(calls[0].provider,'google')
    assert.equal(calls[0].options.redirectTo,'https://example.org/newsstand/')
    assert.equal(calls[0].options.queryParams.prompt,'select_account')
    assert.equal($('google').disabled,false)
    assert.match($('message').textContent,/다시 시도/)
   }
   return
  }
  assert.ok($('page').textContent.includes(article.title))
  assert.equal($('cases').hidden,false)
  assert.equal($('users').hidden,grade!=='admin')
  await $('cases').onclick()
  {
   const root=$('page').firstChild.shadowRoot
   assert.equal(root.getElementById('allCount').textContent,'3')
   assert.equal(root.getElementById('changeCount').textContent,'2')
   assert.equal(root.getElementById('liveCount').textContent,'1')
   assert.deepEqual([...root.querySelectorAll('#tabs button')].map(b=>b.firstChild.textContent),['전체','공개','변경이력'])
   assert.doesNotMatch(root.textContent,/대조 후보/)
   const status=root.getElementById('status')
   assert.equal(status.querySelector('[value="pair"]'),null)
   const q=root.getElementById('q')
   q.value='중복원문';q.oninput()
   assert.equal(root.querySelectorAll('details').length,0)
   q.value='';q.oninput()
   const first=root.querySelector('details')
   first.open=true
   first.dispatchEvent(new w.Event('toggle'))
   assert.match(first.textContent,/공개 중/)
   assert.equal(first.querySelectorAll('.panel').length,1)
   assert.doesNotMatch(first.textContent,/중복원문/)
   assert.match(status.querySelector('[value="excel"]').textContent,/엑셀 이력 1건/)
   assert.equal(status.querySelector('[value="missing"]').textContent,'공개종료')
   status.value='missing';status.onchange()
   assert.equal(root.querySelectorAll('details').length,1)
   assert.equal(root.querySelector('summary .tag').textContent,'공개종료')
   status.value='excel';status.onchange()
   assert.equal(root.querySelectorAll('details').length,1)
   assert.match(root.querySelector('summary').textContent,/과거자료/)
   root.querySelector('[data-tab="live"] span').click()
   assert.equal(root.querySelectorAll('details').length,1)
   assert.match(root.querySelector('summary').textContent,/공개 중/)
   assert.ok(status.hidden && root.getElementById('eventStatus').hidden && root.getElementById('kind').hidden)
   assert.equal(root.querySelector('[data-tab="live"]').getAttribute('aria-pressed'),'true')
   assert.equal(root.getElementById('year').querySelector('[value="2024"]'),null)
   root.getElementById('clear').click()
   assert.match(root.querySelector('summary').textContent,/공개 중/)
   root.querySelector('[data-tab="all"]').click()
   status.value='all';status.onchange()
   root.querySelector('[data-key="의약품 오인"]').click()
   const year=root.getElementById('year')
   year.value='2024';year.onchange()
   assert.equal(root.querySelectorAll('details').length,1)
   assert.match(root.querySelector('summary').textContent,/과거자료/)
   const detail=root.querySelector('details')
   detail.open=true
   detail.dispatchEvent(new w.Event('toggle'))
   assert.match(detail.querySelector('.body').textContent,/2024 공고 7행/)
   root.querySelector('[data-tab="changes"]').click()
   assert.match(root.querySelector('summary').textContent,/신규 공개/)
   const events=root.getElementById('eventStatus')
   assert.ok(!events.hidden && status.hidden)
   root.getElementById('clear').click()
   assert.equal(events.querySelector('[value="missing"]').textContent,'공개종료')
   events.value='missing';events.onchange()
   assert.equal(root.querySelectorAll('details').length,1)
   const endedRow=root.querySelector('details')
   assert.equal(endedRow.querySelector('summary .tag').textContent,'공개종료')
   endedRow.open=true
   endedRow.dispatchEvent(new w.Event('toggle'))
   assert.match(endedRow.textContent,/공개종료 확인일/)
   assert.match(endedRow.textContent,/처분 취소를 의미하지 않습니다/)
   assert.doesNotMatch(root.textContent,/목록에서 빠짐/)
  }
  await $('users').onclick()
  if(grade==='admin'){
   await tick()
   assert.ok(w.document.querySelector('.telegram input[type=password]'))
   assert.equal(w.document.querySelector('.telegram input').value,'')
   const sel=$('members').querySelector('select')
   assert.deepEqual(Array.from(sel.options,o=>o.value),['monitor','admin','blocked'])
   assert.equal(sel.value,'monitor')
   await $('members').querySelector('button').onclick()
   assert.equal(members[1].grade,'monitor')
   assert.equal($('app').hidden,false)
   assert.equal($('grade').textContent,'관리자')
   assert.ok($('members'))
   grade='monitor'
   await $('check').onclick()
   assert.equal($('users').hidden,true)
   assert.equal($('cases').hidden,false)
   assert.ok(!$('page').textContent.includes('two@example.org'))
  }else assert.ok(!calls.includes('stand_members')&&!calls.includes('stand_telegram'))
  w.dispatchEvent(new w.Event('pagehide'))
  assert.equal($('page').textContent,'')
  await tick()
 }finally{w.close()}
}
;(async()=>{for(const g of ['', 'pending','blocked','monitor','admin'])await check(g)
 console.log('Login gates, roles, news, history, filters, account approval, downgrade and cleanup passed')})()
