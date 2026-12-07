const {test}=require('node:test'); const assert=require('node:assert/strict'); const {spawn,execFileSync}=require('node:child_process');
const {Pool}=require('pg');
const dbEnv={...process.env,NODE_ENV:'test',DB_HOST:'127.0.0.1',DB_PORT:'5432',DB_USERNAME:'gaia_migrator',DB_PASSWORD:'gaia-migrator-test-only',DB_NAME:'gaia_test'};
test('actual application boots on versioned schema; health and auth routing', {timeout:90000},async()=>{
 const pool=new Pool({host:'127.0.0.1',port:5432,user:'postgres',password:'gaia-test-only',database:'gaia_test'});
 try {await pool.query("CREATE ROLE gaia_app LOGIN PASSWORD 'gaia-app-test-only'; CREATE ROLE gaia_migrator LOGIN PASSWORD 'gaia-migrator-test-only'; CREATE EXTENSION IF NOT EXISTS pgcrypto; GRANT USAGE,CREATE ON SCHEMA public TO gaia_migrator; GRANT USAGE ON SCHEMA public TO gaia_app; ALTER DEFAULT PRIVILEGES FOR ROLE gaia_migrator IN SCHEMA public GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO gaia_app; ALTER DEFAULT PRIVILEGES FOR ROLE gaia_migrator IN SCHEMA public GRANT USAGE,SELECT ON SEQUENCES TO gaia_app;");} finally {await pool.end();}
 const run=script=>execFileSync(process.execPath,['dist-deploy/scripts/'+script+'.js'],{env:dbEnv,stdio:'pipe'});
 run('migrate');run('migrate');run('check-migrations');
 const env={...dbEnv,DB_USERNAME:'gaia_app',DB_PASSWORD:'gaia-app-test-only',PORT:'3301',API_BASE_PATH:'api',SUPABASE_URL:'https://example.supabase.co',SUPABASE_ANON_KEY:'test-anon',SUPABASE_SERVICE_ROLE_KEY:'test-service',FRONTEND_URL:'http://localhost:5173',QUEUE_DRIVER:'memory',QUEUE_CONSUMERS_ENABLED:'false'};
 const child=spawn(process.execPath,['dist/main.js'],{env,stdio:['ignore','pipe','pipe']});let logs='';
 child.stdout.on('data',d=>logs+=d);child.stderr.on('data',d=>logs+=d);
 try {
  let ready=false;
  for(let i=0;i<60;i++){if(child.exitCode!==null)break;try{if((await fetch('http://127.0.0.1:3301/ready')).status===200){ready=true;break;}}catch{} await new Promise(r=>setTimeout(r,500));}
  assert.ok(ready,logs);assert.equal((await fetch('http://127.0.0.1:3301/health')).status,200);
  assert.equal((await fetch('http://127.0.0.1:3301/api/auth/me')).status,401);
  assert.equal((await fetch('http://127.0.0.1:3301/auth/me')).status,404);
 }finally{child.kill('SIGTERM');await new Promise(resolve=>{if(child.exitCode!==null)return resolve();child.once('exit',resolve);setTimeout(()=>{child.kill('SIGKILL');resolve()},5000).unref()});}
});
