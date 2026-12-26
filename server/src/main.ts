import { Logger } from '@nestjs/common'
import { createApp } from './bootstrap'
import { loadConfig } from './config'
import { MemoryStore } from './db/memory.store'
import { MongoStore } from './db/mongo.store'

async function main() {
  const config = loadConfig()
  const log = new Logger('growth-os')
  const open = (db: string) => (config.mongoUrl ? MongoStore.connect(config.mongoUrl, db) : new MemoryStore())
  const store = await open(config.mongoDb)
  const clients = new Map(await Promise.all((config.tenants ?? []).map(async (t) => [t.id, await open(t.mongoDb)] as const)))
  if (!config.mongoUrl) log.warn('GROWTH_OS_MONGO_URL is not set: using an in-memory store. Data is lost on restart.')
  const app = await createApp(config, store, true, clients)
  await app.listen(config.port, config.host)
  console.log(`Growth OS API listening on http://${config.host}:${config.port} (draft-only, ${config.keys.length} key(s), webhooks: ${Object.keys(config.webhooks).join(', ') || 'none'})`)
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
