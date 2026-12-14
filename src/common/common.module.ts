import { Global, Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import {
  JwtAuthGuard,
  MetadataUserAccessResolver,
  RoleAbilityRegistry,
  RolesGuard,
  USER_ACCESS_RESOLVER,
} from './auth'


@Global()
@Module({
  providers: [
    RoleAbilityRegistry,
    { provide: USER_ACCESS_RESOLVER, useClass: MetadataUserAccessResolver },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [RoleAbilityRegistry, USER_ACCESS_RESOLVER],
})
export class CommonModule { }
