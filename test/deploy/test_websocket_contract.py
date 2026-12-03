import os,sys,unittest,json,importlib
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'deploy'))
class WebsocketContract(unittest.TestCase):
 def test_runtime_and_schema_env(self):
  raw=json.loads((ROOT/'config/deployment-targets/production.json').read_text())
  env={v[2:-1]:'test' for v in raw.values() if isinstance(v,str) and v.startswith('${')}
  config_arn='arn:aws:secretsmanager:ap-south-1:123456789012:secret:shared/supabase/config-AbC123'
  admin_arn='arn:aws:secretsmanager:ap-south-1:123456789012:secret:shared/supabase/admin-DeF456'
  env.update(AWS_REGION='ap-south-1',AWS_ACCOUNT_ID='123456789012',SUPABASE_ANON_KEY_SECRET_ARN=config_arn,SUPABASE_SERVICE_ROLE_KEY_SECRET_ARN=admin_arn,PUBLIC_INGRESS_ENABLED='false',SQS_ENABLED='false',SQS_SUBMISSION_ENABLED='false')
  with patch.dict(os.environ,env):
   import common
   importlib.reload(common)
   with patch.object(common,'ghcr',return_value='arn:ghcr'):
    api=common.container('image',['node','dist/main.js'],common.APP_USER,'arn:app','api')
    schema=common.container('image',['node','dist-deploy/scripts/migrate.js'],common.MIGRATOR_USER,'arn:migration','schema')
  appenv={v['name']:v['value'] for v in api['environment']}
  self.assertEqual(appenv['QUEUE_DRIVER'],'sqs')
  self.assertEqual(appenv['PUBLIC_SIGNUP_ENABLED'],'false')
  self.assertEqual(appenv['GAIA_SCHEMA_GENERATION'],'websocket-v1')
  self.assertEqual({v['name']:v['valueFrom'] for v in api['secrets']},{
   'DB_PASSWORD':'arn:app',
   'SUPABASE_URL':config_arn+':SUPABASE_URL::',
   'SUPABASE_ANON_KEY':config_arn+':SUPABASE_ANON_KEY::',
   'SUPABASE_SERVICE_ROLE_KEY':admin_arn+':SUPABASE_SERVICE_ROLE_KEY::',
  })
  self.assertFalse({'SUPABASE_URL','SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY'} & set(appenv))
  self.assertEqual(set(v['name'] for v in schema['secrets']),{'DB_PASSWORD'})
  self.assertFalse({'SUPABASE_URL','SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY'} & {v['name'] for v in schema['environment']})
  self.assertNotIn('dockerLabels',schema)
  self.assertNotIn('DB_USER',appenv)
 def test_supabase_base_arn_validation(self):
  raw=json.loads((ROOT/'config/deployment-targets/production.json').read_text())
  env={v[2:-1]:'test' for v in raw.values() if isinstance(v,str) and v.startswith('${')}
  env.update(AWS_REGION='ap-south-1',AWS_ACCOUNT_ID='123456789012')
  with patch.dict(os.environ,env):
   import common
   importlib.reload(common)
  base='arn:aws:secretsmanager:ap-south-1:123456789012:secret:shared/supabase/config-AbC123'
  for logical,key in (('supabase-anon','supabaseAnonSecretArn'),('supabase-service','supabaseServiceSecretArn')):
   with self.subTest(logical=logical),patch.dict(common.CFG,{key:base}):
    self.assertEqual(common.secret(logical),base)
   for invalid in (None,'','not-an-arn',
    base.replace('ap-south-1','us-east-1'),base.replace('123456789012','999999999999'),
    base+':SUPABASE_URL::',base+':::version',base[:-6],base.replace('config-AbC123','config:AbC123')):
    with self.subTest(logical=logical,invalid=invalid),patch.dict(common.CFG,{key:invalid}):
     with self.assertRaises(RuntimeError):common.secret(logical)
 def test_workflows_use_only_base_arn_variables(self):
  for name in ('infrastructure.yml','deploy-production.yml','verify-gaia-db.yml','recovery-gaia.yml'):
   workflow=(ROOT/'.github/workflows'/name).read_text()
   self.assertIn('SUPABASE_ANON_KEY_SECRET_ARN: ${{ vars.SUPABASE_ANON_KEY_SECRET_ARN }}',workflow)
   self.assertIn('SUPABASE_SERVICE_ROLE_KEY_SECRET_ARN: ${{ vars.SUPABASE_SERVICE_ROLE_KEY_SECRET_ARN }}',workflow)
   self.assertNotIn('SUPABASE_URL: ${{ vars.SUPABASE_URL }}',workflow)
 def test_no_runtime_sync_or_migrations(self):
  self.assertIn('synchronize: false',(ROOT/'src/database/database.module.ts').read_text())
  self.assertNotIn('db:migrate',(ROOT/'deployment/runtime/entrypoint.sh').read_text())
  self.assertNotIn('new Pool(',''.join(f.read_text() for f in (ROOT/'src').rglob('*.ts')))
 def test_legacy_migration_guard(self):
  s=(ROOT/'migrations/005_websocket_domain.sql').read_text()
  self.assertIn('Legacy research data exists',s)
  self.assertNotIn('DROP COLUMN',s)
  self.assertNotIn('DELETE FROM',s)
  self.assertIn('pg_advisory_xact_lock',(ROOT/'scripts/migrate.ts').read_text())
  self.assertIn('check_cutover',(ROOT/'deploy/schema_task.py').read_text())
