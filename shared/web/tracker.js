// Matching is lexical. A mention in a news story does not establish a legal connection.
const Tracker = (() => {
  const normalize = s => (s||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'')
    .replace(/주식회사|\(주\)|유한회사|\(유\)/g,'')
  function company(s) {
    const stripped = s.normalize('NFKC').replace(/주식회사|\(주\)|유한회사|\(유\)/g,'').trim()
    return stripped || s
  }
  function matches(text, query) {
    const words = query.split(/[\s,]+/).map(normalize).filter(Boolean)
    if (!words.length) return !query.trim()
    const haystack = normalize(text)
    return words.every(word=>haystack.includes(word))
  }
  const text = r => [r.company,r.product,r.action,r.id].join('|')
  const eventLabels = {new:'신규 공개 확인',changed:'내용 변경',missing:'목록에서 빠짐',returned:'재등장'}
  const fields = {company:'업체명',product:'품목명',action:'처분명',date:'처분일자',until:'공개종료일자'}
  function kind(r){
    const s=normalize(r.action)
    const kinds=['광고','판매','제조','수입','등록취소','과징금','시정명령'].filter(k=>s.includes(k))
    return kinds.length?kinds:['기타']
  }
  function timeline(monitor, items) {
    const history = monitor.changes || []
    const rows = Object.values(monitor.records||{}).map(r=>({
      key:'case:'+r.id, date:r.date, row:r, text:text(r), source:'공식 처분'
    }))
    // A new listing is represented once, on the actual disposition date.
    for (const change of history) {
      if (change.event==='new') continue
      const r=monitor.records[change.id]
      rows.push({key:'update:'+change.id+':'+change.at,date:change.at.slice(0,10),row:r,
        change, text:[text(r),change.before?text(change.before):'',change.after?text(change.after):''].join('|'),
        source:eventLabels[change.event]})
    }
    for(const a of items) {
      rows.push({key:'article:'+a.url,date:a.day,article:a,
        text:[a.title,a.summary,a.name,...a.kinds].join('|'),source:a.notice?'기관 공지':'기사'})
    }
    return rows.sort((a,b)=>b.date.localeCompare(a.date))
  }
  function follow(rows, query, seen=[]) {
    const known=new Set(seen)
    const hits=rows.filter(a=>matches(a.text,query))
    return {hits, fresh:hits.filter(a=>!known.has(a.key))}
  }
  return {matches,company,text,eventLabels,fields,kind,timeline,follow,normalize}
})()
if (typeof module!=='undefined') module.exports=Tracker
