const News = (() => {
  const topics = ['1면','산업·기업','브랜드·신제품','연구·원료','글로벌','유통·마케팅','정책·규제','기관 공지']
  const normal = str => str.normalize('NFKC').toLowerCase().replace(/[\s·∙ㆍ‐‑–—-]/g,'')
  const policyRules = [
    // Legislation and rules covering the industry, not a product's approval status.
    /화장품법|약사법|표시광고법|시행령|시행규칙|법률안|개정안|입법예고|행정예고|법령|법안|법개정|법제화|규제(?!지도|설명회|세미나|교육|대응교육)|입법발의/,
    /(?:심사|허가|인허가|승인|등록|인증|신고|안전성평가|품질관리|수출입|수입|표시광고|사용)(?:기준|규정|요건|절차|제도|지침|가이드라인|면제|의무|대상확대)/,
    /(?:표시|광고|품질|안전|성분|원료|제조|유통|수출|수입|판매|제출|안전성|허가|심사|검사|서류|제품).{0,12}(?:규정|가이드라인|법적의무|의무화|금지목록|허용목록|제한물질|사용금지|사용제한|준수사항|공식지침|표시의무)/,
    /(?:기준|규정|요건|고시|지침|제도|가이드라인|의무)(?:을|를|이|가|일부|전면|대폭|단계적|추가|한시적|안|의)*(?:개정|제정|시행|신설|강화|완화|폐지|개편|의무화|전면도입|시행유예)/,
    /(?:화장품|표시광고|기능성|성분|원료|안전성|안전관리).{0,12}(?:허용한도|배합금지|배합한도|표시기준|시행유예|고시안|규칙개정|개정고시)/,
    /(?:관세|통관|수입|수출)(?:장벽|율|절차|요건|제한|금지|부과|인상|인하|철폐|면제|유예)/,
    // Enforcement, inspection results and compliance requests.
    /행정처분|허가철회|과징금|과태료|시정명령|영업정지|업무정지|품목정지|허가취소|등록취소|판매금지|판매중지|리콜|회수명령|회수폐기|위해화장품|무허가|불법유통|부적합판정|위반업체|위반사례/,
    /(?:허위|과대|거짓|과장|부당|불법|기만)(?:과장|과대|표시)?광고|(?:광고|표시).{0,6}(?:위반|부당행위|불법사례)|(?:법|규정|의무|표시|광고|기준|규격|법령)(?:위반|부적합|초과)|기준치.{0,8}(?:초과|검출)/,
    /(?:표시광고|광고|안전기준|품질관리|화장품|판매업체|제조업체|시험검사기관).{0,16}(?:단속|적발|행정지도|점검강화|집중점검|차등관리|협조요청)/,
    /(?:식약처|식품의약품안전처|공정위|환경부|fda|eu).{0,24}(?:단속|적발|실태조사|일제점검|안전점검|회수|금지|경고장|가이드라인|고시개정|제도개선)/,
    // Government policy and funded programs, not corporate support or donations.
    /(?:정부|중기부|산업부|복지부|중소벤처기업부).{0,20}(?:수출바우처|예산|지원책|지원사업|육성방안|지원방안|종합계획|육성전략)/,
    /(?:지원|산업|육성|정부|진흥|통상|수출|화장품|규제)정책(?!설명회|세미나)|정책(?:변경|개편|시행|발표|방향|동향|수립|전환|도입)/
  ]
  function isPolicy(title, summary) {
    // Training dates and sign-up notices belong in the notice feed.
    if (/교육일정|교육운영일정|참가신청|참가안내|수강생모집/.test(title)
        && !/시행령|시행규칙|개정|신설|제정|의무화/.test(title)) return false
    if (policyRules.some(re=>re.test(title))) return true
    // Only use a summary to clarify a headline with an actual regulatory signal.
    if (/사칭|위조공문|주가|투자기준|심사통과|허가신청|재신청|허가획득|승인획득/.test(title)) return false
    return /식약처|식품의약품안전처|공정위|정부|세관|당국|통관|법규|안전관리|표시광고|의무화/.test(title)
      && policyRules.some(re=>re.test(summary))
  }
  const rules = [
    ['연구·원료', /소재|원료|신기술|특허|연구(?!원|소|개발비)|연구(?:원|소).{0,20}(?:규명|발견|입증|개발성공)|성분|효능|미백|임상|기능성|논문|제형|피부장벽|기술(?:개발|이전|혁신|입증|확보|적용)|선케어기술|주름개선|인체적용시험|시험결과|추출물|효과입증|효과확인|(?:제품|화장품|신약|소재|원료)개발/],
    ['글로벌', /글로벌(?!환경상)|수출|해외|(?<!신)세계|수입|일본|미국|중국|베트남|인도|동남아|유럽|아시아|러시아|태국|이탈리아|중동|프랑스|아마존|세포라|북미|영국|호주|대만|라스베이거스|美|中|日|\bfda\b|\beu\b/],
    ['유통·마케팅', /유통|마케팅|채널|올리브영|올영세일|유튜브|매장|라이브|팝업|스토어|행사|캠페인|방송|백화점|면세점|입점|온라인|광고|앰배서더|프로모션|쇼핑|커머스|(?<!책임)판매|구독자|기획전|블랙프라이데이|인플루언서|홍보모델/],
    ['브랜드·신제품', /브랜드|신제품(?!출시기간)|출시(?!기간)|론칭|런칭|컬렉션|리뉴얼|선물|크림|마스크팩|로션|뷰티템|세럼|토너|향수|메이크업|샴푸|에센스|립스틱|스킨케어|에디션|쿠션|립밤|립마스크|립케어|입술집중케어|한정판|퍼퓸|선크림|미용의료기기/],
    ['산업·기업', /기업|업계|협약|투자|인수|계약|수주|실적|영업|매출|산업|시장|지원|제조|협력|인사|기부|성장|콜마|코스맥스|전망|상장|주가|공급망|연구개발비|odm|oem/]
  ]
  function tags(article, source) {
    const title = normal(article.title)
    const summary = normal(article.summary||'')
    const policy = isPolicy(title,summary)
    const approval = !policy && /(?:허가|승인|심사|인증)(?:신청|재신청|통과|관문|도전|획득|취득|완료|성공|불발|반려|요청|추진|진입|결과|받|따내|확보)|(?:식약처|식품의약품안전처|fda).{0,12}(?:허가|승인|심사|인증)/.test(title)
      && /화장품|기능성|임상|개선제|신약|보툴리눔|식약처|의약품|fda|의료기기/.test(title+summary)
    const matches = new Set(rules.filter(([, re])=>re.test(title)).map(([name])=>name))
    let primary

    const promote = name=>{
      matches.add(name)
      primary=name
    }
    // A teaser can identify a new product when a creative headline omits it.
    if (!matches.size && /신제품|출시|한정판|리뉴얼|신규브랜드/.test(summary)) promote('브랜드·신제품')
    if (/주가|실적|연구개발비|상장추진|기업분석|영업이익/.test(title)) promote('산업·기업')
    if (/입점|팝업스토어|유튜브|캠페인|앰배서더|라이브커머스|구독자/.test(title)) promote('유통·마케팅')
    if (/신제품(?!출시기간)|출시(?!기간)|론칭|리뉴얼|에디션/.test(title)) promote('브랜드·신제품')
    if (approval) promote('연구·원료')
    if (policy) {
      // A compliance story about advertising is not a marketing campaign.
      if (!/전자상거래|온라인몰|플랫폼|직구|직판/.test(title)) matches.delete('유통·마케팅')
      promote('정책·규제')
    }
    if (source.notice) promote('기관 공지')
    if (!primary) primary=matches.values().next().value || '산업·기업'
    matches.delete(primary)
    return [primary,...matches]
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
