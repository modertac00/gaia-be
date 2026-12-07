import 'reflect-metadata'
import { type ConfigType } from '@nestjs/config'
import { RequestMethod } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module'
import { appConfig } from './config'
import { REQUEST_ID_HEADER } from '@/common/http/request-id'
import { setupSwagger } from '@/common/swagger'
import { CorsIoAdapter } from '@/realtime/cors-io.adapter'

async function bootstrap() {
  const app = await NestFactory.create(AppModule)
  // Lets the queue consumers finish their in-flight messages when ECS stops the task (SIGTERM).
  app.enableShutdownHooks()
  const config = app.get<ConfigType<typeof appConfig>>(appConfig.KEY)

  const prefix = process.env.API_BASE_PATH ?? (config.nodeEnv === 'production' ? 'api' : '')
  if (prefix) app.setGlobalPrefix(prefix, { exclude: [{ path: 'health', method: RequestMethod.GET }, { path: 'ready', method: RequestMethod.GET }] })
  app.enableCors({ origin: config.frontendOrigin, credentials: false, exposedHeaders: [REQUEST_ID_HEADER] })

  app.useWebSocketAdapter(new CorsIoAdapter(app, config.frontendOrigin))

  setupSwagger(app)

  await app.listen(config.port, '0.0.0.0')
}

void bootstrap()
