import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

import { IssueOwner, IssueStatus } from '../entities/issue.entity';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};

export class IssueListQuery {
  @IsOptional()
  @IsUUID()
  projectId?: string;

  @IsOptional()
  @IsUUID()
  siteId?: string;

  @IsOptional()
  @IsUUID()
  activityId?: string;

  @IsOptional()
  @IsEnum(IssueStatus)
  status?: IssueStatus;

  @IsOptional()
  @IsEnum(IssueOwner)
  owner?: IssueOwner;
}

export class CreateIssueDto {
  /** Site-level issue (admin). Partners always attach issues to one of their activities. */
  @ValidateIf((o: CreateIssueDto) => !o.activityId)
  @IsUUID()
  siteId?: string;

  @IsOptional()
  @IsUUID()
  activityId?: string;

  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Descreva a pendência em poucas palavras.' })
  @MaxLength(160)
  title: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(4000)
  description?: string | null;

  @IsEnum(IssueOwner)
  owner: IssueOwner;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((o: CreateIssueDto) => o.dueDate !== null)
  @IsDateString({ strict: true })
  dueDate?: string | null;
}

export class UpdateIssueDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  title?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(4000)
  description?: string | null;

  @IsOptional()
  @IsEnum(IssueOwner)
  owner?: IssueOwner;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((o: UpdateIssueDto) => o.dueDate !== null)
  @IsDateString({ strict: true })
  dueDate?: string | null;
}

export class ResolveIssueDto {
  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(2000)
  resolution?: string | null;
}
