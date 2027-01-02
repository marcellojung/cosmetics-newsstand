// Use the bundled Supabase client with a synthetic, browser-local session and offline API.
const {JSDOM}=require('jsdom')
const {buildSync}=require('esbuild')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const code=buildSync({entryPoints:['main.js'],bundle:true,write:false,format:'iife',
 define:{PROJECT_URL:'"https://fixture.supabase.co"',PUBLISHABLE_KEY:'"sb_publishable_fixture"'}}).outputFiles[0].text
const sessionKey='sb-fixture-auth-token'
const identity={id:'test-admin',email:'owner@example.org'}
const session={user:identity,access_token:'local-test',refresh_token:'fixture',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600}
const html=fs.readFileSync('index.html','utf8')
const tick=()=>new Promise(resolve=>setImmediate(resolve))
async function waitFor(predicate){
 for(let i=0;i<80;i++){if(predicate())return;await tick()}
 assert.fail('Unexpected login or application state')
}
let grade='admin',approved=false,offline=false,refreshed=0
async function visit(saved,view){
 const dom=new JSDOM(html,{url:'https://example.org/newsstand/',pretendToBeVisual:true,runScripts:'outside-only'})
 const w=dom.window
 Object.assign(w,{Headers,Response,Request,TextEncoder,TextDecoder,structuredClone})
 w.confirm=()=>true
 w.localStorage.setItem(sessionKey,saved)
 w.sessionStorage.setItem('stand-view',view)
 w.fetch=async(url,options)=>{
  const path=new URL(url).pathname
  const reply=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json'}})
  if(path.endsWith('/token')){refreshed++;return reply({...session,access_token:'rotated',refresh_token:'rotated-fixture'})}
  if(path.endsWith('/user'))return reply(identity)
  if(path.endsWith('/stand_role'))return offline?reply({message:'temporarily disconnected'},400):reply(grade)
  if(path.endsWith('/stand_members'))return reply([{uid:identity.id,email:identity.email,joined:'2026-12-28',grade:'admin'},
    {uid:'new',email:'reader@example.org',joined:'2026-12-29',grade:approved?'monitor':'pending'}])
  if(path.endsWith('/stand_telegram'))return reply({configured:false,connected:false})
  if(path.endsWith('/stand_decide')){approved=JSON.parse(options.body).new_grade==='monitor';return reply(null)}
  if(path.endsWith('/stand_feeds'))return reply([])
  throw Error('Unexpected fixture request: '+path)
 }
 try{
  w.eval(fs.readFileSync('../shared/web/news.js','utf8')+'\n;'+code)
  await waitFor(()=>w.document.getElementById('members'))
  return w
 }catch(e){console.error(w.document.body.textContent.trim().slice(0,250));w.close();throw e}
}
;(async()=>{
 let w=await visit(JSON.stringify(session),'users')
 const $=id=>w.document.getElementById(id)
 try{
  await $('members').querySelector('button').onclick()
  assert.ok(approved&&!$('app').hidden)
  const saved=w.localStorage.getItem(sessionKey),view=w.sessionStorage.getItem('stand-view')
  assert.equal(view,'users')
  w.close()
  w=await visit(saved,view)
  assert.ok(!$('app').hidden&&$('members'))
  offline=true
  await $('check').onclick()
  await waitFor(()=>$('app').hidden)
  assert.equal($('page').textContent,'')
  assert.ok(w.localStorage.getItem(sessionKey))
  offline=false
  w.dispatchEvent(new w.Event('online'))
  await waitFor(()=>$('members'))
  w.close()
  w=await visit(JSON.stringify({...session,expires_at:Math.floor(Date.now()/1000)-1}),'users')
  assert.equal(refreshed,1)
  assert.equal(JSON.parse(w.localStorage.getItem(sessionKey)).refresh_token,'rotated-fixture')
  grade='blocked'
  await $('check').onclick()
  await waitFor(()=>$('app').hidden&&!$('members'))
  console.log('Supabase session restore, approval, reload, reconnect, token rotation and revocation passed')
 }finally{w.close()}
})().catch(e=>{console.error(e.message,e.stack?.split('\n').filter(l=>l.includes('session.cjs')));process.exit(1)})
