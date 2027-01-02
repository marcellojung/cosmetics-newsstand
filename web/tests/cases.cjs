const {buildSync}=require('esbuild')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const code=buildSync({entryPoints:['cases.js'],bundle:true,write:false,format:'iife',globalName:'cases'}).outputFiles[0].text
const {caseLists}=vm.runInNewContext(code+'\ncases')
const d='2026-02-03'
const sample={date:d,company:'주식회사 가 나',action:'광고업무정지'}
const records={1:{...sample,id:'1'},2:{...sample,id:'2',action:'판매업무정지'},3:{...sample,id:'3',company:'다라',missing:'2026-03-01'}}
const sheets=['㈜가나','(주) 가나','다라','가나','가나','가나'].map((co,i)=>({co,d,when:'처분일',ref:[String(i)]}))
sheets[3].when='공고일'
sheets[4].d=''
sheets[5].d='2026-03-30'
const sanctions={records,changes:[{id:'3',at:'2026-03-01',event:'missing',before:records[3]}]}
const before=JSON.stringify({sanctions,sheets})
const {all,live,changes}=caseLists(sanctions,sheets)
assert.equal(live.length,2)
assert.equal(changes.length,1)
assert.equal(all.length,7)
assert.deepEqual(Array.from(all.filter(r=>r.src==='excel'),r=>r.ref[0]).sort(),['2','3','4','5'])
assert.equal(JSON.stringify({sanctions,sheets}),before)
assert.equal(caseLists({},sheets).all.length,6)
assert.equal(caseLists(sanctions,[]).all.length,3)
assert.equal(caseLists({records:{one:{...sample,id:'one',company:'㈜'}}},[{co:'(주)',d,when:'처분일'}]).all.length,2)
console.log('Public notice priority, separate notice IDs, bulletin dates, history and immutable sources passed')
if(process.argv.includes('--snapshot')){
 let raw=''
 process.stdin.setEncoding('utf8')
 process.stdin.on('data',s=>raw+=s)
 process.stdin.on('end',()=>{
  const {sanctions,archive}=JSON.parse(raw)
  const {all,live,changes}=caseLists(sanctions,archive)
  const published=Object.values(sanctions.records).filter(r=>!r.missing)
  assert.equal(live.length,published.length)
  assert.equal(new Set(live.map(r=>r.ref[0])).size,published.length)
  assert.equal(changes.length,sanctions.changes.length)
  const retained=all.filter(r=>r.src==='excel').length
  console.log({total:all.length,live:live.length,changes:changes.length,archive:archive.length,retained,excluded:archive.length-retained})
 })
}
