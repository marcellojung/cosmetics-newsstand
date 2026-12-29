const {strict:assert}=require('assert')
const t=require('./web/tracker.js')
const row={id:'10',company:'(주)예시업체',product:'',date:'2026-12-02',action:'광고업무정지 * 샘플 토너'}
const article={title:'예시업체 연말 발표',day:'2026-12-23',url:'https://example.org/1',kinds:[]}
const monitor={records:{10:row},changes:[]}
const feed=t.timeline(monitor,[article])
assert.equal(t.company('㈜예시업체'),'예시업체')
assert.deepEqual(t.follow(feed,'주식회사 예시업체').hits.map(r=>r.source),['기사','공식 처분'])
assert.equal(t.follow(feed,'샘플토너').hits.length,1)
assert.equal(t.follow(feed,'샘플 토너 광고').hits.length,1)
assert.equal(t.follow(feed,'샘플 수출').hits.length,0)
const seen=feed.map(a=>a.key)
assert.equal(t.follow(feed,'예시업체',seen).fresh.length,0)
monitor.changes.push({id:'10',event:'changed',at:'2026-12-26T06:00:00',before:row,after:{...row,action:'처분내용 수정'}})
const after=t.timeline(monitor,[article,{...article,url:'https://example.org/2'}])
assert.equal(t.follow(after,'예시업체',seen).fresh.length,2)
assert.equal(t.follow(after,'예시업체',after.map(a=>a.key)).fresh.length,0)
console.log('Issue timeline, corporate names, product text, new article and change alerts OK')
