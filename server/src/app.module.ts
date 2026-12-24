import { Inject, Injectable, Module, NotFoundException, ValidationPipe, type DynamicModule, type MiddlewareConsumer, type NestModule, type NestMiddleware } from '@nestjs/common'
import { APP_PIPE } from '@nestjs/core'
import { AnalyticsModule } from './analytics/analytics.module'
import { AudienceModule } from './audience/audience.module'
import { AuthModule } from './auth/auth.module'
import { BriefModule } from './brief/brief.module'
import { VALIDATION } from './common/validation'
import { CONFIG, type AppConfig } from './config'
import { ContentModule } from './content/content.module'
import { CouponsModule } from './coupons/coupons.module'
import { CreativeModule } from './creative/creative.module'
import { DiscoveryModule } from './discovery/discovery.module'
import { EventsModule } from './events/events.module'
import { McpModule } from './mcp/mcp.module'
import { OpenApiModule } from './openapi/openapi.module'
import { DbModule } from './db/db.module'
import type { Store } from './db/store'
import { TenantAwareStore } from './db/tenant-store'
import { EngagementModule } from './engagement/engagement.module'
import { ExperimentsModule } from './experiments/experiments.module'
import { HandoffsModule } from './handoffs/handoffs.module'
import { HealthModule } from './health/health.module'
import { LeadsModule } from './leads/leads.module'
import { ProfilesModule } from './profiles/profiles.module'
import { StateModule } from './state/state.module'
import { TenantsModule } from './tenants/tenants.module'
import { WorkspaceModule } from './workspace/workspace.module'

@Injectable()
class TenantContextMiddleware implements NestMiddleware {
  constructor(@Inject(TenantAwareStore) private readonly tenantStore: TenantAwareStore) {}

  use(req: { headers?: Record<string, string | string[] | undefined> }, _res: unknown, next: (err?: unknown) => void) {
    const raw = req.headers?.['x-growth-tenant']
    const tenantId = (Array.isArray(raw) ? raw[0] : raw)?.trim().toLowerCase() || process.env.GROWTH_OS_TENANT?.trim().toLowerCase()
    if (!tenantId || tenantId === 'default') return next()
    this.tenantStore.registry
      .forTenant(tenantId)
      .then((store) => this.tenantStore.runWith(store, () => next()))
      .catch(() => next(new NotFoundException(`Unknown or inactive tenant: ${tenantId}`)))
  }
}

@Module({})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(TenantContextMiddleware).forRoutes('*')
  }

  static create(config: AppConfig, store: Store): DynamicModule {
    return {
      module: AppModule,
      imports: [
        { module: ConfigHolder, global: true, providers: [{ provide: CONFIG, useValue: config }], exports: [CONFIG] },
        DbModule.forStore(store, config.mongoUrl),
        AuthModule,
        HealthModule,
        ProfilesModule,
        BriefModule,
        AudienceModule,
        AnalyticsModule,
        EventsModule,
        ContentModule,
        CreativeModule,
        HandoffsModule,
        ExperimentsModule,
        EngagementModule,
        DiscoveryModule,
        CouponsModule,
        TenantsModule,
        LeadsModule,
        WorkspaceModule,
        StateModule,
        OpenApiModule,
        McpModule,
      ],
      providers: [TenantContextMiddleware, { provide: APP_PIPE, useValue: new ValidationPipe(VALIDATION) }],
    }
  }
}

@Module({})
class ConfigHolder {}
