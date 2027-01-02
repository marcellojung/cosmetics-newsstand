import {createClient} from '@supabase/supabase-js'
import {start} from './portal.js'

// Let the SDK coordinate persistent sessions and token rotation across tabs.
// Access decisions always come from stand_role and the database policies.
const client=createClient(PROJECT_URL,PUBLISHABLE_KEY,{
 auth:{flowType:'pkce',persistSession:true,autoRefreshToken:true,detectSessionInUrl:true},
 global:{fetch:(url,init)=>fetch(url,{...init,cache:'no-store',referrerPolicy:'no-referrer'})}
})
start(client)
