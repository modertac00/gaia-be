"""First WebSocket release must be explicitly drained by operator; no shared AWS mutations."""
import os
from common import aws, service, fail, guard, CLUSTER, SERVICE

def main():
    guard()
    current=service()
    if not current: return
    definition=aws('ecs','describe-task-definition','--task-definition',current['taskDefinition'])['taskDefinition']
    env={v['name']:v['value'] for c in definition['containerDefinitions'] for v in c.get('environment',[])}
    if env.get('GAIA_SCHEMA_GENERATION')=='websocket-v1': return
    if os.getenv('SQS_ENABLED')=='true' or os.getenv('SQS_SUBMISSION_ENABLED')=='true' or os.getenv('PUBLIC_INGRESS_ENABLED')=='true':
        fail('First legacy cutover must deploy private with both SQS flags off')
    if any(current.get(key,0) for key in ('runningCount','pendingCount','desiredCount')):
        fail('First WebSocket cutover requires manually drained legacy service (desired/running/pending = 0); see runbook')
    tasks=aws('ecs','list-tasks','--cluster',CLUSTER,'--service-name',SERVICE,'--desired-status','RUNNING').get('taskArns',[])
    if tasks: fail('Legacy tasks are still present')
if __name__=='__main__':main()
