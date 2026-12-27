import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import type { NextFunction, Request, Response } from 'express'
import { AppModule } from './app.module'
import { TenantStore, tenantScope } from './common/tenant'
import type { AppConfig } from './config'
import type { Store } from './db/store'

/** Builds the Nest app on its default Express adapter. Shared by main.ts and the tests. */
export async function createApp(config: AppConfig, main: Store, logger = true, clients?: ReadonlyMap<string, Store>) {
  const store = new TenantStore(main, clients)
  const app = await NestFactory.create<NestExpressApplication>(AppModule.create(config, store), { logger: logger ? ['error', 'warn'] : false, bodyParser: false })
  app.use(tenantScope)
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    next()
  })
  app.useBodyParser('json', { limit: '10mb' })
  app.disable('x-powered-by')
  app.enableShutdownHooks()
  return app
}
