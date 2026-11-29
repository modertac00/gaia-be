/** Runtime enable flags are independent of the CDK permission contract. */
export function messagingConfig(env: NodeJS.ProcessEnv = process.env) {
  function flag(key: string) {
    const value = env[key] || 'false'
    if (value !== 'true' && value !== 'false') throw new Error(`Invalid ${key}`)
    return value === 'true'
  }
  const enabled = flag('SQS_ENABLED')
  const submit = flag('SQS_SUBMISSION_ENABLED')
  if (submit && !enabled) throw new Error('SQS_SUBMISSION_ENABLED requires SQS_ENABLED')
  const region = env.AWS_REGION || 'ap-south-1'
  const jobs = env.SQS_QUEUE_URL || ''
  const status = env.AI_STATUS_QUEUE_URL || ''
  const endpoint = env.QUEUE_ENDPOINT || undefined
  if (enabled) {
    if (!jobs || !status || jobs === status) throw new Error('Two distinct SQS queue URLs required')
    if (env.NODE_ENV === 'production' && endpoint) throw new Error('QUEUE_ENDPOINT is local-only')
    if (endpoint) {
      const local = new URL(endpoint)
      if (!['http:', 'https:'].includes(local.protocol) || local.username || local.password || local.search || local.hash) throw new Error('Invalid local SQS endpoint')
    }
    for (const value of [jobs, status]) {
      const u = new URL(value)
      if (u.username || u.password || u.search || u.hash || (!endpoint && (u.protocol !== 'https:' || u.hostname !== `sqs.${region}.amazonaws.com` || u.port || !/^\/\d{12}\/[\w-]{1,80}$/.test(u.pathname) || u.pathname.endsWith('-dlq')))) throw new Error('Invalid queue URL')
      if (endpoint && u.origin !== new URL(endpoint).origin) throw new Error('Local queue URL must match QUEUE_ENDPOINT')
    }
    if (!endpoint && new URL(jobs).pathname.split('/')[1] !== new URL(status).pathname.split('/')[1]) throw new Error('Queues must belong to the same AWS account')
  }
  return { enabled, submit, region, jobs, status, endpoint }
}
