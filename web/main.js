import {createClient} from '@supabase/supabase-js'
import {start} from './portal.js'

// The one-time verifier must survive the Google redirect. Keep session tokens in memory.
const memory=new Map()
const storage={
 getItem:key=>key.endsWith('-code-verifier')?sessionStorage.getItem(key):memory.get(key)??null,
 setItem(key,value){if(key.endsWith('-code-verifier'))sessionStorage.setItem(key,value);else memory.set(key,value)},
 removeItem(key){memory.delete(key);if(key.endsWith('-code-verifier'))sessionStorage.removeItem(key)}
}
const client=createClient(PROJECT_URL,PUBLISHABLE_KEY,{
 auth:{flowType:'pkce',storage,autoRefreshToken:true,detectSessionInUrl:true},
 global:{fetch:(url,init)=>fetch(url,{...init,cache:'no-store',referrerPolicy:'no-referrer'})}
})
start(client)
