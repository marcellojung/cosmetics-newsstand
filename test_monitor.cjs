// Exercise the same rendering and tab handlers used by the Mac app, offline.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const Tracker = require('./web/tracker.js')

const common = {company:'예시회사',action:'광고업무정지',date:'2026-06-08',product:'',
  until:'2026-12-29',first:'2026-12-28T08:00:00'}
const absent = {...common,id:'100',missing:'2026-12-29T08:00:00',details:[
  {at:'2026-12-28T08:01:00',violation:'기존 위반 내용',law:'근거 조항'},
  {at:'2026-12-28T09:01:00',violation:'수정된 위반 내용',law:'변경된 근거'}
]}
const current = {...common,id:'101',until:'2027-01-29'}
const db = {sanctions:{last:absent.missing, count:1,records:{100:absent,101:current},
  changes:[{id:'100',at:absent.missing,event:'missing',before:common,after:null}]}}
const elements = {modal:{showModal(){this.open=true}}}
const $ = id=>elements[id]??={}
const ctx = {Tracker,db,$,window:{},document:{addEventListener(){}},esc:String,
  items:[],state:{},icon:()=>'',native:true,read:(_,fallback)=>fallback,
  send:()=>assert.fail('A saved detail must be readable offline'),render:()=>{}}
const view=vm.runInNewContext(fs.readFileSync(require.resolve('./web/monitor.js'),'utf8')+'\nMonitoring',ctx)
view.setup()
const tab=mon=>{view.click({dataset:{mon}});return view.cases()}
const search=value=>{
  $('caseQ').value=value
  view.submit({target:{id:'caseSearch'},preventDefault(){}})
  return view.cases()
}
assert.match(search('예시회사'),/검색 결과 2건/)
assert.match(tab('listed'),/검색 결과 1건/)
assert.doesNotMatch(view.cases(),/data-case="100"/)
assert.match(tab('missing'),/검색 결과 1건/)
assert.doesNotMatch(view.cases(),/data-case="101"/)
assert.match(tab('changes'),/목록에서 빠짐/)
assert.match(search('100'),/검색 결과 1건/)
assert.match(tab('all'),/기록 보기/)
view.click({dataset:{case:'100'}})
for(const text of ['기존 위반 내용','수정된 위반 내용','변경된 근거','최초 수집','목록에서 빠짐']){
  assert.ok($('details').innerHTML.includes(text))
}
console.log('Case archive, history filters and offline detail versions OK')
