const News = (() => {
  const rules = [
    ['연구·원료', /개발|소재|원료|신기술|선케어|특허|연구|성분|효능|미백|임상|기능성|바이오|논문|화학|기술|과학|피부 장벽/i],
    ['정책·규제', /처분|부당|규제|법령|식약|의무|규정|허가|고시|법안|가이드라인|위반|규격|안전|광고|심사|기준/],
    ['글로벌', /글로벌|수출|해외|세계|수입|일본|미국|중국|베트남|인도|동남아|유럽|아시아|러시아|태국|이탈리아|중동|프랑스|아마존|세포라|북미/],
    ['유통·마케팅', /유통|마케팅|채널|올리브영|유튜브|매장|라이브|팝업|스토어|행사|캠페인|방송|백화점|면세점|입점|온라인|광고|앰배서더|프로모션|쇼핑|커머스|판매/],
    ['브랜드·신제품', /브랜드|신제품|출시|론칭|런칭|컬렉션|리뉴얼|선물|크림|마스크팩|로션|뷰티템|세럼|토너|향수|메이크업|샴푸|에센스|립스틱|스킨케어|에디션|쿠션|립밤/],
    ['산업·기업', /기업|업계|협약|투자|인수|계약|수주|실적|영업|매출|산업|시장|지원|제조|협력|인사|기부|성장|콜마|코스맥스|전망|상장|ODM|OEM/i]
  ]
  const topics = ['1면','산업·기업','브랜드·신제품','연구·원료','글로벌','유통·마케팅','정책·규제','기관 공지']
  const normal = str => str.normalize('NFKC').toLowerCase().replace(/[\s·‐‑–—-]/g,'')
  const tags = (article, source) => {
    const matches = rules.filter(([, re])=>re.test(article.title)).map(([name])=>name)
    if (source.notice) matches.unshift('기관 공지')
    return matches.length ? matches : ['산업·기업']
  }
  function prepare(db) {
    const items = Object.values(db.items).map(a=>{
      const src = db.sources[a.source]
      const kinds = tags(a,src)
      return {...a, kinds, name:src.name, notice:src.notice, day:a.date||a.seen,
        index:normal([a.title,a.summary,src.name,...kinds].join('|'))}
    }).sort((a,b)=>b.day.localeCompare(a.day))
    const byUrl = new Map(items.map(a=>[a.url,a]))
    return {items,byUrl}
  }
  function search(items, text) {
    const words = text.split(/[\s,]+/).filter(Boolean).map(normal).filter(Boolean)
    return items.filter(a=>words.every(w=>a.index.includes(w)))
  }
  const skip = new Set('화장품 뷰티 뉴스 업계 위해 공략 확대 전년 대비 최초 최초로 국내 시장 통해 향한 위한 지난 올해 최대 내년 본격 기업 제품 출시 업계의 관련 이상 국내외 대한 한국 지원 사업 모집 안내 공지 공고 개최 결과 화장품의 화장품을'.split(' '))
  function tokens(a) {
    return new Set((a.title.match(/K[-‐]?뷰티|[가-힣A-Za-z0-9]{2,}/gi)||[])
      .map(x=>x.replace(/([가-힣]{2,})(에서|으로|으로는|과의|으로의|에는|에도|을|를|은|는|의|로|에|이|가)$/,'$1'))
      .filter(x=>!skip.has(x)&&!/^\d/.test(x)&&!/(했다|하다|는다|한다|겠다|시킨다)$/.test(x)))
  }
  function front(items) {
    const press = items.filter(a=>!a.notice)
    const news = press.length ? press : items
    const sets = new Map(news.map(a=>[a,tokens(a)]))
    function matches(a,b) {
      const common = [...sets.get(a)].filter(x=>sets.get(b).has(x))
      return common.reduce((n,x)=>n+(x.length>=3&&!['글로벌','K-뷰티','마케팅','화장품','브랜드'].includes(x)?2:1),0)
    }
    const latest = news.filter(a=>a.day===news[0].day).slice(0,100)
    const candidates = latest.map(a=>{
      const related = latest.filter(b=>b.source!==a.source && matches(a,b)>=3)
        .sort((b,c)=>matches(a,c)-matches(a,b))
      const score = new Set(related.map(b=>b.source)).size*10 +
        Math.min(4, related.reduce((sum,b)=>sum+matches(a,b),0)/4) +
        (a.title.length>=21 && a.title.length<=42 ? 2 : 0) + (a.summary ? 0.3 : 0)
      return {a,related,score}
    }).sort((a,b)=>b.score-a.score)
    const lead = candidates[0].a
    const related = candidates[0].related.slice(0,3)
    const chosen = new Set([lead,...related])
    const rest = news.filter(a=>!chosen.has(a))
    const grid = []
    for (const distinct of [true,false]) {
      for (const a of rest) {
        if (grid.length===4) break
        if (a.day!==lead.day||grid.some(b=>a.kinds[0]===b.kinds[0]||matches(a,b)>=3)) continue
        if (distinct && grid.some(b=>b.source===a.source)) continue
        grid.push(a)
      }
    }
    const remaining = rest.filter(a=>!grid.includes(a))
    while(grid.length<4 && remaining.length) grid.push(remaining.shift())
    const counts = new Map()
    for (const a of latest) for (const word of sets.get(a)) counts.set(word,(counts.get(word)||0)+1)
    const keywords = [...counts].filter(([w])=>w.length<=14)
      .sort((a,b)=>b[1]-a[1]||Math.min(4,b[0].length)-Math.min(4,a[0].length)).slice(0,5)
    return {lead,related,grid,remaining,keywords}
  }
  return {topics,prepare,search,front}
})()
if(typeof module!=='undefined') module.exports=News
