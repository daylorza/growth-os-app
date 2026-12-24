import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, Param, Patch, Post } from '@nestjs/common'
import { CreateTenantDto, UpdateTenantDto, type TenantConfig } from '@growth-os/contracts'
import { Writer, type WriteContext } from '../common/actor'
import { CollectionService } from '../common/collection.service'

/**
 * Multi-tenant client workspace configuration.
 * Enables running this exact growth engine for paying clients (e.g. med spa, realtor team)
 * purely via configuration: isolated database name, brand profile, platform accounts,
 * discovery queries, and independent approval gate.
 */
@Injectable()
export class TenantsService extends CollectionService<TenantConfig> {
  protected readonly collectionName = 'tenants'
  protected readonly idPrefix = 'TN'

  protected defaults(input: Partial<TenantConfig>): Omit<TenantConfig, 'id'> {
    const slug = (input.id ?? 'client').replace(/[^a-z0-9]/g, '_')
    return {
      name: '',
      industry: 'other',
      dbName: `growth_os_${slug}`,
      active: true,
      profile: {
        creatorName: '',
        brandName: '',
        company: '',
        projectName: '',
        handles: {},
        agents: {
          analyst: { name: 'Analyst', role: 'Analytics & Insights' },
          creative: { name: 'Creative', role: 'Content & Replies' },
        },
        sample: false,
      },
      approvalGate: {
        requireCreatorApproval: true,
        bufferOrganizationId: '',
        bufferChannels: {},
        allowKeywordAutoSend: false,
      },
      discoveryQueries: [],
      createdAt: new Date().toISOString().slice(0, 10),
    }
  }

  create(ctx: WriteContext, input: Partial<TenantConfig>) {
    const slug = (input.id ?? 'client').replace(/[^a-z0-9]/g, '_')
    return super.create(ctx, { ...input, dbName: input.dbName?.trim() || `growth_os_${slug}` })
  }

  protected checkWrite(_ctx: WriteContext, _prev: TenantConfig | null, next: TenantConfig) {
    if (!next.approvalGate.requireCreatorApproval) {
      throw new BadRequestException('Every tenant must keep requireCreatorApproval enabled (draft-only hard rule).')
    }
  }
}

@Controller('api/tenants')
export class TenantsController {
  constructor(private readonly tenants: TenantsService) {}

  @Get()
  list() {
    return this.tenants.list()
  }

  @Post()
  create(@Writer() w: WriteContext, @Body() body: CreateTenantDto) {
    return this.tenants.create(w, body as Partial<TenantConfig>)
  }

  @Patch(':id')
  update(@Writer() w: WriteContext, @Param('id') id: string, @Body() body: UpdateTenantDto) {
    return this.tenants.update(w, id, body as Partial<TenantConfig>)
  }

  @Delete(':id')
  remove(@Writer() w: WriteContext, @Param('id') id: string) {
    return this.tenants.remove(w, id)
  }
}

@Module({ controllers: [TenantsController], providers: [TenantsService], exports: [TenantsService] })
export class TenantsModule {}
