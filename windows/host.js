'use strict'
window.standHost = (() => {
  const prefs = /*PREFERENCES*/{}
  let key, pending = Promise.resolve(), writes = Promise.resolve()
  async function api(message) {
    const response = await fetch('api', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify(message), cache:'no-store', keepalive:message.action==='write' && JSON.stringify(message).length<15000
    })
    if (!response.ok) throw Error('request failed')
    return response.json()
  }
  function update(command='state') {
    pending = pending.then(async () => {
      const result = await api({action:command,key})
      if (result.db) {
        key = result.key
        window.receive(result.db,result.busy,result.scheduled)
        if (result.error) window.problem(result.error)
      }
      if (command==='schedule') dialog('sources')
    }).catch(()=>window.problem(command==='schedule'?'작업 스케줄러 권한과 실행 경로를 확인해 주세요.':'연결할 수 없습니다. 앱을 다시 열어 주세요.'))
  }
  function postMessage(command) {
    if (command==='ready') {
      update()
      setInterval(()=>update(),15000)
      window.addEventListener('focus',()=>update())
    } else if (command.detail) {
      api({action:'detail',id:command.detail}).catch(()=>({})).then(d=>window.receiveDetail(command.detail,d))
    } else update(command)
  }
  return {
    postMessage,
    tray: /*TRAY*/false,
    read:(k,fallback)=>prefs[k]??fallback,
    write(k,v) {
      prefs[k]=v
      writes=writes.then(()=>api({action:'write',key:k,value:v})).catch(()=>toast('설정을 저장할 수 없습니다.'))
    }
  }
})()
