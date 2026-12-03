"use strict";
const test = require('node:test');
const assert = require('node:assert/strict');
const { App } = require('aws-cdk-lib');
const { Template } = require('aws-cdk-lib/assertions');
const { GaiaFoundationStack } = require('../dist/lib/foundation-stack');

// Synthesizing the real CDK stack protects against changes to IAM action/resource
// semantics without needing live AWS credentials or accessing production secrets.
test('Gaia app-deployer ListTasks only covers container instances in its existing cluster', () => {
  const account = '123456789012';
  const region = 'ap-south-1';
  const cluster = 'moderta-production-cluster';
  const secret = name => `arn:aws:secretsmanager:${region}:${account}:secret:gaia/${name}-AbC123`;
  const cfg = {
    account, region, cluster, service: 'moderta-production-gaia-api',
    schemaFamily: 'moderta-production-gaia-schema',
    deployRoleName: 'moderta-gaia-prod-app-deployer',
    executionRoleName: 'moderta-gaia-prod-execution',
    runtimeRoleName: 'moderta-gaia-prod-task',
    dbAppPasswordSecretArn: secret('db-app'),
    dbMigratorPasswordSecretArn: secret('db-migrator'),
    supabaseAnonSecretArn: secret('anon'), supabaseServiceSecretArn: secret('service'), ghcrSecretArn: secret('ghcr'),
    logGroup: '/ecs/moderta/production/gaia-api',
    rdsIdentifier: 'moderta-prod-postgres', alarmPrefix: 'moderta-production-gaia-api-',
  };
  const app = new App();
  const stack = new GaiaFoundationStack(app, 'GaiaTestFoundation', {
    env: { account, region }, cfg,
    appSubject: 'repo:example@123/gaia-be@456:environment:production',
  });
  const resources = Template.fromStack(stack).toJSON().Resources;
  const policies = Object.values(resources)
    .filter(resource => resource.Type === 'AWS::IAM::Policy')
    .flatMap(resource => resource.Properties.PolicyDocument.Statement);
  const listing = policies.filter(statement =>
    [statement.Action].flat().includes('ecs:ListTasks')
  );
  assert.equal(listing.length, 1, 'Expected exactly one ListTasks policy statement');
  assert.equal(listing[0].Effect, 'Allow');
  assert.deepEqual([listing[0].Resource].flat(), [
    `arn:aws:ecs:${region}:${account}:container-instance/${cluster}/*`,
  ]);
  assert.deepEqual(listing[0].Condition, {
    ArnEquals: { 'ecs:cluster': `arn:aws:ecs:${region}:${account}:cluster/${cluster}` },
  });
  assert.ok(![listing[0].Resource].flat().includes('*'), 'No global wildcard resource');
});

test('Gaia runtime has queue-specific permissions without provisioning queues', () => {
  const account='123456789012',region='ap-south-1';const secret=n=>`arn:aws:secretsmanager:${region}:${account}:secret:gaia/${n}-AbC123`;
  const cfg={account,region,cluster:'moderta-production-cluster',service:'moderta-production-gaia-api',schemaFamily:'moderta-production-gaia-schema',deployRoleName:'deploy',executionRoleName:'exec',runtimeRoleName:'runtime',dbAppPasswordSecretArn:secret('app'),dbMigratorPasswordSecretArn:secret('migration'),supabaseAnonSecretArn:secret('anon'),supabaseServiceSecretArn:secret('service'),ghcrSecretArn:secret('ghcr'),logGroup:'/ecs/gaia',alarmPrefix:'gaia-',rdsIdentifier:'moderta-prod-postgres',sqsEnabled:true,jobsQueueName:'moderta-prod-ai-jobs',statusQueueName:'moderta-prod-ai-status'};
  const stack=new GaiaFoundationStack(new App(),'MessagingTest',{env:{account,region},cfg,appSubject:'repo:example@123/gaia-be@456:environment:production'});
  const resources=Object.values(Template.fromStack(stack).toJSON().Resources);assert.ok(!resources.some(r=>r.Type==='AWS::SQS::Queue'));
  const statements=resources.filter(r=>r.Type==='AWS::IAM::Policy').flatMap(r=>r.Properties.PolicyDocument.Statement).filter(s=>[s.Action].flat().some(a=>a.startsWith('sqs:')));
  assert.equal(statements.length,2);const jobs=statements.find(s=>s.Sid==='PublishGaiaJobs'),status=statements.find(s=>s.Sid==='ConsumeGaiaStatus');assert.deepEqual([jobs.Resource].flat(),[`arn:aws:sqs:${region}:${account}:moderta-prod-ai-jobs`]);assert.deepEqual(new Set([jobs.Action].flat()),new Set(['sqs:SendMessage','sqs:GetQueueAttributes']));assert.deepEqual([status.Resource].flat(),[`arn:aws:sqs:${region}:${account}:moderta-prod-ai-status`]);assert.deepEqual(new Set([status.Action].flat()),new Set(['sqs:ReceiveMessage','sqs:DeleteMessage','sqs:ChangeMessageVisibility','sqs:GetQueueAttributes']));
});

test('ECS execution role reads base Supabase secret ARNs; deploy role reads metadata only', () => {
  const account='123456789012',region='ap-south-1';
  const secret=name=>`arn:aws:secretsmanager:${region}:${account}:secret:shared/${name}-AbC123`;
  const config=secret('supabase-config'),admin=secret('supabase-admin');
  const cfg={account,region,cluster:'moderta-production-cluster',service:'moderta-production-gaia-api',schemaFamily:'moderta-production-gaia-schema',deployRoleName:'deploy',executionRoleName:'exec',runtimeRoleName:'runtime',dbAppPasswordSecretArn:secret('db-app'),dbMigratorPasswordSecretArn:secret('db-migrator'),supabaseAnonSecretArn:config,supabaseServiceSecretArn:admin,ghcrSecretArn:secret('ghcr'),logGroup:'/ecs/gaia',alarmPrefix:'gaia-',rdsIdentifier:'moderta-prod-postgres'};
  const stack=new GaiaFoundationStack(new App(),'SecretsTest',{env:{account,region},cfg,appSubject:'repo:example@123/gaia-be@456:environment:production'});
  const statements=Object.values(Template.fromStack(stack).toJSON().Resources)
    .filter(resource=>resource.Type==='AWS::IAM::Policy')
    .flatMap(resource=>resource.Properties.PolicyDocument.Statement);
  const execution=statements.filter(statement=>[statement.Action].flat().includes('secretsmanager:GetSecretValue'));
  assert.equal(execution.length,1);
  assert.equal(execution[0].Sid,'ReadGaiaSecretsOnly');
  assert.ok([config,admin].every(arn=>[execution[0].Resource].flat().includes(arn)));
  const metadata=statements.find(statement=>statement.Sid==='DescribeGaiaSecrets');
  assert.ok(metadata);
  assert.deepEqual([metadata.Action].flat(),['secretsmanager:DescribeSecret']);
  assert.ok([config,admin].every(arn=>[metadata.Resource].flat().includes(arn)));
  assert.ok([...execution,...[metadata]].every(statement=>[statement.Resource].flat().every(arn=>!arn.includes('::'))));
  assert.ok(!statements.some(statement=>[statement.Action].flat().includes('kms:Decrypt')));
  assert.throws(()=>new GaiaFoundationStack(new App(),'SelectorTest',{
    env:{account,region},cfg:{...cfg,supabaseAnonSecretArn:config+':SUPABASE_URL::'},
    appSubject:'repo:example@123/gaia-be@456:environment:production',
  }),/base ARN/);
});
