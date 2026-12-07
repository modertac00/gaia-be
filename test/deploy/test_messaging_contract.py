import importlib,json,os,pathlib,sys,unittest
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'deploy'))
class MessagingDeploymentTests(unittest.TestCase):
 def test_queues_are_derived_and_flags_default_off(self):
  raw=json.loads((ROOT/'config/deployment-targets/production.json').read_text())
  values={v[2:-1]:'test-value' for v in raw.values() if isinstance(v,str) and v.startswith('${')}
  values.update(AWS_ACCOUNT_ID='516900616370',AWS_REGION='ap-south-1')
  with patch.dict(os.environ,{**values,'SQS_ENABLED':'','SQS_SUBMISSION_ENABLED':''}):
   import common
   importlib.reload(common)
   env=common.messaging_env()
   self.assertEqual(env['QUEUE_CONSUMERS_ENABLED'],'false');self.assertEqual(env['SQS_SUBMISSION_ENABLED'],'false')
   self.assertEqual(env['AI_TASK_QUEUE_URL'],'https://sqs.ap-south-1.amazonaws.com/516900616370/moderta-prod-ai-jobs')
   self.assertEqual(env['AI_STATUS_QUEUE_URL'],'https://sqs.ap-south-1.amazonaws.com/516900616370/moderta-prod-ai-status')
   with patch.dict(os.environ,{'SQS_SUBMISSION_ENABLED':'true'}):
    with self.assertRaisesRegex(RuntimeError,'requires'):common.messaging_env()
   with patch.dict(os.environ,{'SQS_ENABLED':'true','SQS_SUBMISSION_ENABLED':'false'}):
    self.assertEqual(common.messaging_env()['QUEUE_CONSUMERS_ENABLED'],'true')
 def test_release_is_still_opt_in(self):
  s=(ROOT/'.github/workflows/deploy-production.yml').read_text()
  self.assertIn('workflow_dispatch:',s);self.assertIn("inputs.confirmation == 'DEPLOY'",s)
  self.assertIn('SQS_SUBMISSION_ENABLED: ${{ vars.SQS_SUBMISSION_ENABLED }}',s)
  self.assertIn('node --test test/production/*.test.cjs',s)
 def test_additive_migration_and_queue_ownership(self):
  s=(ROOT/'migrations/004_gaia_ai_messaging.sql').read_text().lower()
  self.assertNotIn('drop table',s);self.assertIn('gaia_ai_outbox',s);self.assertIn('gaia_ai_idempotency',s)
  c=(ROOT/'infra/lib/foundation-stack.ts').read_text()
  self.assertNotIn('new sqs.Queue',c)
  self.assertIn('PublishGaiaJobs',c);self.assertIn('ConsumeGaiaStatus',c)
