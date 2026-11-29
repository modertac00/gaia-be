const test=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
// Tests use actual SDK command types with an in-memory transport, never AWS credentials.
test('worker sends only to jobs, polls only status, acknowledges after persistence',async()=>{
  require('reflect-metadata');const {MessagingWorker}=require('../../dist/messaging/messaging.worker');
  const env={...process.env};const region='ap-south-1',jobs=`https://sqs.${region}.amazonaws.com/123456789012/jobs`,status=`https://sqs.${region}.amazonaws.com/123456789012/status`;
  Object.assign(process.env,{SQS_ENABLED:'true',SQS_SUBMISSION_ENABLED:'true',AWS_REGION:region,SQS_QUEUE_URL:jobs,AI_STATUS_QUEUE_URL:status});delete process.env.QUEUE_ENDPOINT;
  const taskId=randomUUID(),researchId=randomUUID(),receipt='receipt',messageId=randomUUID();const calls=[];let worker;
  try{
    const repo={claim:async()=>({task_id:taskId,token:'token',attempts:1,envelope:{payload:{taskId}}}),sent:async()=>{calls.push('sent');worker.stopping=true},retry:async()=>{throw Error('unexpected retry')},persist:async()=>{calls.push('persist')}};
    worker=new MessagingWorker(repo);worker.client={send:async cmd=>{const name=cmd.constructor.name;calls.push(name);assert.equal(cmd.input.QueueUrl,jobs);return {}}};await worker.publishLoop();assert.deepEqual(calls,['SendMessageCommand','sent']);
    calls.length=0;worker.stopping=false;const payload={taskId,kind:'clarification',status:'succeeded',researchId,result:{researchId,questions:[]}};const body=JSON.stringify({messageId,type:'ai.task.status',version:1,sequence:0,occurredAt:new Date().toISOString(),correlationId:taskId,payload});
    worker.client={send:async cmd=>{const name=cmd.constructor.name;calls.push(name);assert.equal(cmd.input.QueueUrl,status);if(name==='ReceiveMessageCommand')return {Messages:[{Body:body,ReceiptHandle:receipt,MessageId:messageId}]};assert.equal(name,'DeleteMessageCommand');assert.equal(cmd.input.ReceiptHandle,receipt);worker.stopping=true;return {}}};await worker.consumeLoop();assert.deepEqual(calls,['ReceiveMessageCommand','persist','DeleteMessageCommand']);
    calls.length=0;worker.stopping=false;repo.persist=async()=>{calls.push('persist-failed');worker.stopping=true;throw Error('db failed')};await worker.consumeLoop();assert.deepEqual(calls,['ReceiveMessageCommand','persist-failed']);
  }finally{for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env)}
});
