// Data is fetched only after database authorization. The template contains no records.
const norm=s=>s.toLowerCase().replace(/주식회사|㈜|\(주\)|\s/g,'')
const labels={new:'신규 공개',missing:'공개종료',changed:'내용 변경',returned:'재공개'}

// Match only a disposition date, never the date of a bulletin. The key is
// for suppressing legacy Excel rows, not for collapsing distinct notice IDs.
function dispositionKey(row){
 if(!row.d || !row.co || row.when!=='처분일')return null
 const name=norm(row.co).replace(/[^a-z0-9가-힣]/g,'')
 return name ? row.d+'|'+name : null
}

export function caseLists(sanctions,archive){
 const notices=Object.values(sanctions.records||{}).map(r=>{
  const versions=r.details||[],last=versions.at(-1)||{}
  return {d:r.date,co:r.company,prod:r.product,act:r.action,why:last.violation,law:last.law,
   older:versions.slice(0,-1).reverse().map(v=>[v.at,v.violation,v.law].join(' · ')).join('\n'),
   src:r.missing?'missing':'live',ref:[r.id],when:'처분일',until:r.until,missing:r.missing?.slice(0,10)}
 })
 const liveKeys=new Set(notices.filter(r=>r.src==='live').map(dispositionKey).filter(Boolean))
 const retained=archive.filter(r=>!liveKeys.has(dispositionKey(r))).map(r=>({...r,src:'excel'}))
 const all=[...notices,...retained].sort((a,b)=>(b.d||'').localeCompare(a.d||''))
 for(const row of all)row.search=norm(Object.values(row).join(' '))
 const official=new Map(notices.map(r=>[String(r.ref[0]),r]))
 const changes=[]
 for(const c of [...(sanctions.changes||[])].reverse()){
  const row=official.get(String(c.id)),info=c.after||c.before
  if(!row||!info)continue
  changes.push({...row,co:info.company,prod:info.product,act:info.action,d:info.date,until:info.until,event:c,
   search:norm([row.search,labels[c.event],c.at,...Object.values(c.before||{}),...Object.values(c.after||{})].join(' '))})
 }
 return {all,live:all.filter(r=>r.src==='live'),changes}
}

export function mountCases(container, sanctions, archive) {
 const root=container.shadowRoot||container.attachShadow({mode:'open'})
 root.innerHTML=`<style>
*{box-sizing:border-box}:host{display:block;background:#191a18;color:#f1f0eb;margin:0 auto;padding:10px 0 50px;max-width:1390px;font:15px/1.6 'Apple SD Gothic Neo','Malgun Gothic',sans-serif;word-break:keep-all;overflow-wrap:anywhere;color-scheme:dark}
header,nav,.filters,.count{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
header,.count{justify-content:space-between}header{border-bottom:3px double #d8d7cc;padding-bottom:15px}header strong{font-size:20px;letter-spacing:-1px}h1{font-size:32px;letter-spacing:-1.6px;margin:30px 0 0}p,small,time{color:#bdbcb4}p{margin:4px 0 20px}small,time,.tag{font-size:13px}button,select,input{font:inherit;color:inherit;cursor:pointer;padding:9px 14px;border:1px solid #494a46;border-radius:9px;background:#252624}
input{flex:1;min-width:200px;cursor:text}button:hover,summary:hover,.mint,b{color:#7bdbbc}nav{margin:21px 0 16px;border-bottom:1px solid #4f514e;gap:0 24px}nav button{padding:10px 0;border:0;border-radius:0;background:none;border-bottom:3px solid transparent;color:#bdbcb4;font-weight:bold}nav [aria-pressed=true]{border-color:#7bdbbc;color:#7bdbbc}
.count{margin:25px 0 9px}#list{border-top:1px solid #cecec8}details{border-bottom:1px solid #41423e}summary{display:grid;list-style:none;grid-template-columns:112px minmax(100px,1fr) minmax(220px,2fr) 100px 16px;gap:17px;padding:18px 5px;align-items:start;cursor:pointer}summary::-webkit-details-marker{display:none}summary::after{content:'＋';font-weight:bold}details[open] summary::after{content:'−'}details[open]{background:#222320}summary strong{font-size:16px}summary small{display:block}.tag{font-weight:bold;color:#80d5b3}.excel{color:#9ebde6}.missing{color:#ebc384}.clamp{display:-webkit-box;overflow:hidden;-webkit-line-clamp:2;-webkit-box-orient:vertical}.body{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(410px,100%),1fr));gap:14px;padding:0 12px 20px}.panel{padding:19px;background:#191a18;border:1px solid #444642;border-radius:10px;min-width:0}.panel h3{margin:5px 0 12px}dl{display:grid;grid-template-columns:96px 1fr;gap:9px;margin:0}dt{color:#b7bab2}dd{margin:0;white-space:pre-line}#more{display:block;margin:24px auto}#more[hidden]{display:none}
@media(max-width:720px){ :host{padding:8px 0 48px}summary{grid-template-columns:minmax(0,1fr) 110px;gap:7px}summary>:nth-child(3){grid-column:1/-1}summary time{grid-row:1;grid-column:2;text-align:right}summary>:nth-child(2){grid-column:1/-1}summary::after{display:none}.filters>*{flex-grow:1}.body{padding:0 0 15px}.panel{padding:13px}dl{grid-template-columns:72px 1fr}}
nav span{font-size:13px;color:#aaa99f}nav [aria-pressed=true] span{color:inherit}
nav button{white-space:nowrap}select:disabled{opacity:.6}.tag.excel{color:#c5c4ba}

nav{gap:clamp(16px,4vw,36px);margin:12px 0 18px}
nav button{display:flex;align-items:center;gap:8px;min-height:46px;font-size:17px}
nav span{font-weight:600;font-variant-numeric:tabular-nums}
nav button:focus-visible{outline:2px solid #7bdbbc;outline-offset:2px}
@media(max-width:480px){nav{justify-content:space-between;gap:4px}nav button{gap:4px}nav span{font-size:12px}}
@media(max-width:340px){nav button{flex-direction:column;gap:0}}
.filters{gap:8px}.filters input{min-width:250px}.filters>*{font-size:14px}#clear{background:none;border-color:transparent;color:#c0beb4}#clear:hover{color:#7bdbbc}
#choices{margin:16px 0 12px;display:grid;gap:10px}.chips{display:flex;flex-wrap:wrap;gap:7px;align-items:center}.chips>strong{font-size:13px;color:#c5c4ba;min-width:66px}
.chips button{border-radius:999px;padding:5px 13px;font-size:14px;line-height:1.55;background:#222421;border-color:#40433e}
.chips button:hover{border-color:#79b8a3}.chips [aria-pressed=true],.chips .custom{background:#244637;border-color:#66c9a1;color:#a4efce}
#guide{font-size:13px;margin-top:12px;color:#b9b8ac}#note{max-width:78%}.count{margin-top:22px}
#custom:empty{display:none}.delta{color:#ebc384}#eventStatus[hidden],#status[hidden],#kind[hidden]{display:none}
@media(max-width:720px){.filters input{flex-basis:100%;min-width:0;font-size:16px}.chips>strong{width:100%}.chips button{padding:4px 10px}nav button{font-size:16px}#note{max-width:100%}h1{font-size:27px}nav{margin-top:8px}}
</style><h1>행정처분 이력</h1>
<nav id="tabs" aria-label="행정처분 보기">
 <button data-tab="all" aria-pressed="true">전체<span id="allCount"></span></button>
 <button data-tab="live" aria-pressed="false">공개<span id="liveCount"></span></button>
 <button data-tab="changes" aria-pressed="false">변경이력<span id="changeCount"></span></button>
</nav>
<div class="filters">
<input id="q" type="search" placeholder="업체명, 제품명, 위반 내용 검색 · Enter로 키워드 추가" aria-label="검색어 입력 후 Enter로 키워드 추가">
<select id="year" aria-label="연도"></select>
<select id="eventStatus" aria-label="변경 유형" hidden><option value="">전체 변경 유형</option><option value="new">신규 공개</option><option value="missing">${labels.missing}</option><option value="changed">내용 변경</option><option value="returned">재공개</option></select>
<select id="status" aria-label="자료 구분"><option value="all">전체 자료</option><option value="excel">엑셀 이력</option><option value="missing">${labels.missing}</option></select>
<select id="kind" aria-label="분류"><option value="">전체 분류</option><option>CLAIM</option><option>RA</option><option>QC</option></select><button id="clear">초기화</button></div>
<div id="choices"><div class="chips" id="reasons" role="group" aria-label="처분 사유"></div><div class="chips" id="actions" role="group" aria-label="처분 유형"></div><div class="chips" id="custom"></div></div>
<div id="guide">같은 줄에서는 하나라도 일치하면 표시합니다. 다른 줄의 조건과 직접 추가한 검색어는 모두 적용합니다.</div>
<div class="count"><strong aria-live="polite" id="total"></strong><small id="note"></small></div>
<section id="list"></section><button id="more">더 보기</button>
`
 const $=s=>root.getElementById(s),esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const types={live:'공개 중',missing:labels.missing,excel:'엑셀 이력'}
const fields={company:'업체명',product:'제품명',action:'처분명',date:'처분일',until:'공개종료일'}
const lists=caseLists(sanctions,archive)
const keywords={
 reasons:[
 ['의약품 오인',/의약품.{0,10}(오인|잘못인식|혼동)/],
 ['소비자 오인',/소비자.{0,9}(오인|잘못인식)|사실과다[른르]/],
 ['기능성 오인',/^기능성$|기능성(화장품)?.{0,12}(오인|잘못인식|혼동)|기능성화장품이아닌/],
 ['제조업 등록',/제조업등록|제조업의등록|제조업자등록/],
 ['라벨·포장',/라벨|포장|용기.{0,8}표시/],
 ['의사 등 추천',/(의사|의료기관|약사).{0,28}(추천|보증)/],
 ['배합금지성분',/배합금지|사용할수없는원료/]],
 actions:[
 ['광고업무정지',/광고(업무)?정지/],['판매업무정지',/판매(업무)?정지/],['제조업무정지',/제조(업무)?정지/],['수입업무정지',/수입(대행)?(업무)?정지/],['등록취소',/등록(의)?취소/],['과징금',/과징금/],['시정명령',/시정명령/]]
}
const selected={reasons:new Set(),actions:new Set()},terms=new Map()
let tab='all',limit=25,shown=[]
const yearOf=r=>/^[0-9]{4}-/.test(r.event?.at||r.d)?(r.event?.at||r.d).slice(0,4):'unknown'
for(const r of [...lists.all,...lists.changes]){
 const reason=norm(r.cat||r.why||'')
 const action=norm(r.act||'')
 r.reasons=keywords.reasons.filter(([,re])=>re.test(reason)).map(([k])=>k)
 r.actions=keywords.actions.filter(([,re])=>re.test(action)).map(([k])=>k)
}
function initChips(){
 for(const name of Object.keys(keywords)){
  $(name).innerHTML='<strong>'+(name==='reasons'?'처분 사유':'처분 유형')+'</strong>'+keywords[name].map(([k])=>'<button type="button" data-key="'+k+'" aria-pressed="false">'+k+'</button>').join('')
  $(name).onclick=e=>{
   const k=e.target.dataset.key
   if(!k)return
   const set=selected[name]
   if(set.has(k))set.delete(k);else set.add(k)
   reset()
  }
 }
}
function updateYears(){
 const prev=$('year').value
 const years=[...new Set(lists[tab].map(yearOf))].filter(y=>y!=='unknown').sort().reverse()
 if(lists[tab].some(r=>yearOf(r)==='unknown'))years.push('unknown')
 $('year').innerHTML='<option value="">전체 연도</option>'+years.map(y=>'<option value="'+y+'">'+(y==='unknown'?'연도 미상':y+'년')+'</option>').join('')
 $('year').value=years.includes(prev)?prev:''
}
function panel(r){
 const vals=[['출처',r.src==='excel'?'모니터링 엑셀':'의약품안전나라'],[r.when==='공고일'?'공고일':'처분일',r.d||'미기재'],['분류',r.kind],['처분 사유',r.cat],['품목 수',r.n],['제품명',r.prod],['위반 내용',r.why],['광고 출처',r.media],['처분명',r.act],['처분기간',r.period],['근거 법령',r.law],['이전 상세 기록',r.older],['공개종료일',r.until],['공개종료 확인일',r.missing], [r.src==='excel'?'엑셀 위치':'공고 번호',r.ref.join(' · ')]]
 return '<section class="panel"><span class="tag '+r.src+'">'+types[r.src]+'</span><h3>'+esc(r.co||'업체명 미기재')+'</h3><dl>'+vals.filter(v=>v[1]).map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl></section>'
}

function changeDetail(r){
 const c=r.event
 const diff=c.before&&c.after?Object.entries(fields).filter(([k])=>c.before[k]!==c.after[k]).map(([k,v])=>'<dt>'+v+'</dt><dd>'+esc(c.before[k]||'미기재')+' → '+esc(c.after[k]||'미기재')+'</dd>').join(''):''
 return '<section class="panel"><strong class="delta">'+labels[c.event]+' · '+esc(c.at.slice(0,16).replace('T',' '))+' 확인</strong><dl>'+diff+'</dl>'+(c.event==='missing'?'<p>공개 목록에서 더 이상 확인되지 않는다는 뜻입니다. 처분 취소를 의미하지 않습니다.</p>':'')+'</section>'+panel(r)
}
function summary(r){
 const tag=r.event?'delta':r.src
 const desc=r.event?labels[r.event.event]:types[tag]
 return '<details><summary><div class="tag '+tag+'">'+desc+'</div><div><strong>'+esc(r.co||'업체명 미기재')+'</strong><small>'+esc([r.kind,r.cat||r.reasons.join(' · ')].filter(Boolean).join(' · '))+'</small></div><div><div class="clamp">'+esc(r.act||r.why||'처분명 미기재')+'</div><small class="clamp">'+esc(r.prod||'')+'</small></div><time>'+esc(r.event?r.event.at.slice(0,10):r.d||'미기재')+'<small>'+(r.event?'변경 확인일':esc(r.when))+'</small></time></summary><div class="body"></div></details>'
}
function render(){
 const history=tab==='changes',status=tab==='all'?$('status').value:'all'
 const y=$('year').value,k=$('kind').hidden?'':$('kind').value,ev=history?$('eventStatus').value:''
 const words=[...terms.keys(),norm($('q').value)].filter(Boolean)
 const matches=r=>(status==='all'||r.src===status)&&(!y||yearOf(r)===y)&&(!k||r.kind===k)&&(!ev||r.event?.event===ev)&&words.every(w=>r.search.includes(w))&&Object.keys(selected).every(n=>!selected[n].size||r[n].some(v=>selected[n].has(v)))
 shown=lists[tab].filter(matches)
 for(const b of $('tabs').querySelectorAll('button'))b.setAttribute('aria-pressed',b.dataset.tab===tab)
 for(const n of Object.keys(selected))for(const b of $(n).querySelectorAll('button'))b.setAttribute('aria-pressed',selected[n].has(b.dataset.key))
 $('custom').innerHTML=terms.size?'<strong>검색어</strong>'+[...terms.values()].map((v,i)=>'<button class="custom" data-remove="'+i+'" aria-label="'+esc(v).replaceAll('"','&quot;')+' 삭제">'+esc(v)+' ×</button>').join(''):''
 $('total').textContent='검색 결과 '+shown.length.toLocaleString('ko-KR')+'건'
 $('note').textContent=history?'변경을 확인한 날짜 기준입니다.':tab==='live'?'최근 수집 시점에 공개된 공고입니다.':status==='missing'?'공개 목록에서 더 이상 확인되지 않는 기록입니다. 처분 취소를 의미하지 않습니다.':status==='excel'?'공개 공고와 겹치는 엑셀 이력은 제외했습니다.':'업체명과 처분일이 겹치면 공개 공고만 표시합니다.'
 const visible=shown.slice(0,limit)
 $('list').innerHTML=visible.map(summary).join('')||'<p>조건과 일치하는 이력이 없습니다. 선택한 칩을 다시 누르거나 필터를 초기화하세요.</p>'
 $('list').querySelectorAll('details').forEach((detail,i)=>{
  detail.ontoggle=()=>{
   const body=detail.lastElementChild
   if(detail.open&&detail.isConnected&&!body.hasChildNodes())
    body.innerHTML=history?changeDetail(visible[i]):panel(visible[i])
  }
 })
 $('more').hidden=shown.length<=limit
}
function reset(){limit=25;render()}
function controls(){
 $('status').hidden=tab!=='all';$('eventStatus').hidden=tab!=='changes'
 $('kind').hidden=tab!=='all'||$('status').value==='missing'
 reset()
}
$('tabs').onclick=e=>{const b=e.target.closest('button');if(b){tab=b.dataset.tab;updateYears();controls()}}
$('q').oninput=$('kind').onchange=$('year').onchange=$('eventStatus').onchange=reset
$('q').onkeydown=e=>{
 if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){
  e.preventDefault()
  const v=e.target.value.trim()
  if(norm(v))terms.set(norm(v),v)
  e.target.value='';reset()
 }
}
$('custom').onclick=e=>{const i=e.target.dataset.remove;if(i!=null){terms.delete([...terms.keys()][Number(i)]);reset()}}
$('status').onchange=controls
$('clear').onclick=()=>{
 $('year').value=$('q').value=$('kind').value=$('eventStatus').value=''
 $('status').value='all'
 terms.clear();selected.reasons.clear();selected.actions.clear();controls()
}
$('more').onclick=()=>{limit+=50;render()}
$('allCount').textContent=lists.all.length.toLocaleString('ko-KR')
$('liveCount').textContent=lists.live.length.toLocaleString('ko-KR')
$('changeCount').textContent=lists.changes.length.toLocaleString('ko-KR')
const excelCount=lists.all.filter(r=>r.src==='excel').length
$('status').querySelector('[value="excel"]').textContent='엑셀 이력 '+excelCount.toLocaleString('ko-KR')+'건'
initChips();updateYears();controls()

}
