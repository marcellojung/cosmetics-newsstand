const {strict:assert}=require('assert')
const News=require('./web/news.js')
const sources={a:{name:'매체 A'},b:{name:'매체 B'},c:{name:'기관',notice:true}}
const rows=[
 ['a','유씨엘, 제주 당유자 미백 화장품 식약처 심사 통과'],
 ['b','유씨엘 제주 당유자 기능성 심사 통과'],
 ['b','선케어 기술 혁신'],
 ['c','화장품 수출 교육'],
 ['a','유통 시장 동향']
].map(([source,title],i)=>({title,source,url:'https://example.com/'+i,date:'2026-12-28'}))
const {items}=News.prepare({sources,items:rows})
assert.equal(News.search(items,'유씨엘 심사').length,2)
assert.equal(News.search(items,'매체A 미백')[0].source,'a')
assert.equal(News.search(items,'글로벌').length,1)
assert.equal(News.search(items,'기관 공지').length,1)
assert.equal(News.search(items,'선케어 수출').length,0)
const page=News.front(items)
assert.equal(page.related.length,1)
assert.equal(page.grid.length,2)
assert.equal(News.front([items[3]]).lead.title,'화장품 수출 교육')
assert.equal(News.front(items).keywords[0][1],2)
console.log('Search, tags, lead, related articles and ranking OK')
