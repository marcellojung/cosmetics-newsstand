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

// A decision about one product is distinct from a rule for all products.
const classify=(title,summary='',source='a')=>News.prepare({sources,items:[
  {title,summary,source,date:'2026-12-28',url:'https://example.com/topic'}
]}).items[0].kinds
for(const a of items.slice(0,2))assert.deepEqual(a.kinds,['연구·원료'])
assert.deepEqual(classify('애브비 주름개선제 FDA 허가관문 트라이 어게인','미간주름 개선제 재신청'),['연구·원료','글로벌'])
assert.deepEqual(classify('신약 FDA 허가 신청','허가 절차에 따라 신청서를 제출했다.'),['연구·원료','글로벌'])
assert.deepEqual(classify('화장품 주가, 해외 매출이 평가 기준'),['산업·기업','글로벌'])
assert.deepEqual(classify('새 광고 캠페인 공개'),['유통·마케팅'])
assert.deepEqual(classify('신세계 백화점 입점'),['유통·마케팅'])
assert.deepEqual(classify('바이오연구소, 스킨케어 신제품 출시'),['브랜드·신제품'])
assert.deepEqual(classify('겨울이 기다려지는 이유','겨울 한정판 립밤을 출시한다.'),['브랜드·신제품'])
assert.deepEqual(classify('화장품 연구개발비 증가'),['산업·기업'])
assert.deepEqual(classify('화장품 부당광고 적발'),['정책·규제'])
for(const title of [
  'FDA, 화장품 허가 절차 개편','식약처, 기능성화장품 심사 기준 강화','화장품 안전성 평가 의무화',
  '해외직구 화장품 안전기준 부적합','화장품법 위반 업체 행정처분','식약처, 시험·검사기관 차등 관리',
  '화장품 표시·광고 가이드라인 발표','해외 판매자 서류 요건 강화','중기부 수출바우처 지원 확대',
  '화장품 원료 사용금지 목록 개정','화장품 산업 지원 정책 발표','EU 화장품 규제 강화'
])assert.equal(classify(title)[0],'정책·규제',title)
for(const title of ['화장품법 시행령 일부개정령 공포 안내','화장품법 시행규칙 일부개정령 공포 안내']){
  assert.deepEqual(classify(title,'','c'),['기관 공지','정책·규제'])
}
assert.deepEqual(classify('식약처, 달라지는 화장품 관리 방향','화장품법 시행규칙을 개정한다.'),['정책·규제'])
for(const title of ['법정의무교육 화장품 책임판매관리자 교육 일정 안내','수출규제 설명회 참가 안내']){
  const labels=classify(title,'','c')
  assert.equal(labels[0],'기관 공지')
  assert.ok(!labels.includes('정책·규제')&&!labels.includes('유통·마케팅'))
}
for(const title of ['식약처 사칭 위조 공문 주의','품질 안전성 시험 통과','광고 모델 심사','주가 평가 기준','소비자 선정 안전 브랜드','기업의 취약계층 지원','원료 안전성 연구 성과']){
  assert.ok(!classify(title).includes('정책·규제'),title)
}
console.log('Policy, product approval, compliance, notices and cross-topic regressions OK')
