import { RequestMethod, type INestApplication } from '@nestjs/common'

export function configureHttp(app: INestApplication, env: NodeJS.ProcessEnv = process.env) {
  const production = env.NODE_ENV === 'production'
  const prefix = env.API_BASE_PATH ?? (production ? 'api' : '')
  if (prefix !== '' && prefix !== 'api') throw new Error('API_BASE_PATH must be api or empty')
  if (production && prefix !== 'api') throw new Error('Production API_BASE_PATH must be api')
  if (prefix) app.setGlobalPrefix(prefix, {
    exclude: [
      { path: 'health', method: RequestMethod.GET },
      { path: 'ready', method: RequestMethod.GET },
    ],
  })

  const configured = env.CORS_ALLOWED_ORIGINS ?? (production ? '' : 'http://localhost:5173,http://127.0.0.1:5173')
  const origins = configured.split(',').map(value => value.trim()).filter(Boolean)
  if (production && origins.length === 0) throw new Error('Production CORS_ALLOWED_ORIGINS is required')
  for (const origin of origins) {
    const url = new URL(origin)
    if (url.origin !== origin || !['http:', 'https:'].includes(url.protocol) || (production && url.protocol !== 'https:')) {
      throw new Error('Invalid CORS origin: ' + origin)
    }
  }
  const allowed = new Set(origins)
  app.enableCors({
    origin: (origin: string | undefined, callback: (error: Error | null, allowed?: boolean) => void) =>
      callback(null, origin !== undefined && allowed.has(origin)),
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
    credentials: false,
    maxAge: 600,
  })
}
