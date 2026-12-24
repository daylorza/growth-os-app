import { Global, Module, type DynamicModule } from '@nestjs/common'
import { AuditService } from './audit.service'
import { Store } from './store'
import { TenantAwareStore } from './tenant-store'

@Global()
@Module({})
export class DbModule {
  static forStore(store: Store, mongoUrl?: string): DynamicModule {
    const wrapped = store instanceof TenantAwareStore ? store : new TenantAwareStore(store, mongoUrl)
    return {
      module: DbModule,
      providers: [
        { provide: TenantAwareStore, useValue: wrapped },
        { provide: Store, useExisting: TenantAwareStore },
        AuditService,
      ],
      exports: [Store, TenantAwareStore, AuditService],
    }
  }
}
