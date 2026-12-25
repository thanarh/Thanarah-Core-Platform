import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TenantCatalogStatus } from '../common/domain-enums';

const websitePriceOpenApiSchema = {
  type: 'object' as const,
  nullable: true,
  properties: {
    amountMinor: { type: 'integer' as const, minimum: 0 },
    currencyCode: { type: 'string' as const, enum: ['SAR'] },
    includesTax: { type: 'boolean' as const },
  } as const,
  required: ['amountMinor', 'currencyCode', 'includesTax'],
  additionalProperties: false,
};

export class CreateServiceRequestDto {
  @ApiProperty({ type: String, minLength: 1, maxLength: 191 })
  name!: string;

  @ApiPropertyOptional({
    type: String,
    minLength: 1,
    maxLength: 64,
    description: 'Optional code unique within the tenant.',
  })
  code?: string;

  @ApiPropertyOptional({
    type: String,
    minLength: 1,
    maxLength: 2000,
    nullable: true,
    description: 'Optional plain-text description. HTML markup is rejected.',
  })
  description?: string | null;

  @ApiPropertyOptional({
    ...websitePriceOpenApiSchema,
    description:
      'Optional public website display price in halalas. This does not configure invoice or tax settings.',
  })
  websitePrice?: { amountMinor: number; currencyCode: 'SAR'; includesTax: boolean } | null;
}

export class UpdateServiceRequestDto {
  @ApiPropertyOptional({ type: String, minLength: 1, maxLength: 191 })
  name?: string;

  @ApiPropertyOptional({
    type: String,
    minLength: 1,
    maxLength: 64,
    nullable: true,
    description: 'Tenant-unique code; null clears the code.',
  })
  code?: string | null;

  @ApiPropertyOptional({
    type: String,
    minLength: 1,
    maxLength: 2000,
    nullable: true,
    description: 'Plain-text description; null clears the description and HTML is rejected.',
  })
  description?: string | null;

  @ApiPropertyOptional({
    ...websitePriceOpenApiSchema,
    description: 'Public website display price; null clears it without changing invoice pricing.',
  })
  websitePrice?: { amountMinor: number; currencyCode: 'SAR'; includesTax: boolean } | null;
}

export class ServiceResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, maxLength: 191 })
  name!: string;

  @ApiProperty({ type: String, maxLength: 64, nullable: true })
  code!: string | null;

  @ApiProperty({ type: String, maxLength: 2000, nullable: true })
  description!: string | null;

  @ApiProperty({
    ...websitePriceOpenApiSchema,
    description: 'Public website price; independent from clinic invoice settings.',
  })
  websitePrice?: { amountMinor: number; currencyCode: 'SAR'; includesTax: boolean } | null;

  @ApiProperty({ type: String, enum: TenantCatalogStatus })
  status!: TenantCatalogStatus;

  @ApiProperty({ type: String, format: 'date-time' })
  statusChangedAt!: Date;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  suspendedAt!: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  deactivatedAt!: Date | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;
}

export class ServiceListResponseDto {
  @ApiProperty({ type: ServiceResponseDto, isArray: true })
  items!: ServiceResponseDto[];

  @ApiProperty({ type: Number, minimum: 1, maximum: 100 })
  limit!: number;

  @ApiProperty({ type: Number, minimum: 0 })
  offset!: number;

  @ApiProperty({
    type: Number,
    minimum: 0,
    description: 'Total matching services before applying limit and offset.',
  })
  total!: number;

  @ApiProperty({ type: Boolean, description: 'Whether another result slice is available.' })
  hasNext!: boolean;
}
