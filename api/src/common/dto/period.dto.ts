import { IsDateString, IsOptional } from 'class-validator';

import { PaginationDto } from './pagination.dto';

/** Period filters are ISO dates (YYYY-MM-DD) interpreted in America/Sao_Paulo. */
export class PeriodDto {
  @IsOptional()
  @IsDateString({ strict: true })
  from?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  to?: string;
}

export class PaginatedPeriodDto extends PaginationDto {
  @IsOptional()
  @IsDateString({ strict: true })
  from?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  to?: string;
}
