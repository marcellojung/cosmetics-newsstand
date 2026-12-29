// Exercise the desktop bridge against the same protocol used by the local host.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const messages = [], states = [], details = []
const window = {
  addEventListener(){},
  receive(...args) {states.push(args)},
  receiveDetail(...args) {details.push(args)},
  problem(message) {throw Error(message)}
}
const fetch = async (url, options) => {
  assert.equal(url,'api')
  assert.equal(options.method,'POST')
  const request = JSON.parse(options.body)
  messages.push(request)
  const data = request.action==='detail' ? {violation:'기록'} :
    {db:{items:{}},busy:false,scheduled:request.action==='schedule',key:'next'}
  return {ok:true,json:async()=>data}
}
const script = fs.readFileSync(require.resolve('./host.js'),'utf8')
vm.runInNewContext(script.replace('/*PREFERENCES*/{}','{"light":true}'),
  {window,fetch,setInterval(){},dialog(name){assert.equal(name,'sources')}})
const host = window.standHost
assert.equal(host.read('light',false),true)
assert.equal(host.read('readTo',0),0)
host.write('saved',['sample'])
assert.deepEqual(host.read('saved',[]),['sample'])
host.postMessage('ready')
host.postMessage('monitor')
host.postMessage('refresh')
host.postMessage('schedule')
host.postMessage({detail:'100'})
setImmediate(()=>{
  assert.deepEqual(messages.filter(m=>m.action!=='write'&&m.action!=='detail').map(m=>m.action),
    ['state','monitor','refresh','schedule'])
  assert.equal(messages.find(m=>m.action==='write').key,'saved')
  assert.equal(states.length,4)
  assert.equal(states[3][2],true)
  assert.deepEqual(details,[['100',{violation:'기록'}]])
  console.log('Windows UI bridge, settings, refresh, schedule and archived details OK')
})
