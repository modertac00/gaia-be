import { createClient } from '@supabase/supabase-js'
import { DEFAULT_GAIA_ROLE, GAIA_APP_METADATA_KEY } from '@moderta/api-contracts/gaia'
async function main() {
  const {SUPABASE_URL:url,SUPABASE_SERVICE_ROLE_KEY:key,ACCOUNT_EMAIL:email,ACCOUNT_PASSWORD:password,ACCOUNT_NAME:name}=process.env
  if(!url || !key || !email || !password || password.length<12) throw Error('Supabase URL/key, account email and a strong password are required')
  if(!url.startsWith('https://')) throw Error('Supabase HTTPS required')
  const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}})
  // Never silently adopt an existing shared-tenant identity or overwrite roles/passwords.
  const {error}=await client.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{name:name||'Gaia User'},app_metadata:{[GAIA_APP_METADATA_KEY]:{roles:[DEFAULT_GAIA_ROLE]}}})
  if(error) throw Error(`Provisioning failed (${error.code||error.status||'unknown'}); existing users require explicit identity review`)
  console.log('Supabase account provisioned; verify Gaia access and ownership separately')
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
