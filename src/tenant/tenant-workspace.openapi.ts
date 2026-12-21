import { ApiProperty } from '@nestjs/swagger';

export class TenantWorkspaceItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  tenantId!: string;

  @ApiProperty({ type: String })
  displayName!: string;

  @ApiProperty({ type: String })
  slug!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  membershipId!: string | null;

  @ApiProperty({ type: String, isArray: true })
  permissionCodes!: string[];

  @ApiProperty({ type: Boolean, required: false })
  platformAdminAccess?: boolean;
}

export class TenantWorkspaceListResponseDto {
  @ApiProperty({ type: TenantWorkspaceItemDto, isArray: true })
  items!: TenantWorkspaceItemDto[];
}
