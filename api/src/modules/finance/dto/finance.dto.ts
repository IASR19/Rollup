import { Transform } from 'class-transformer';
import { IsDateString, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';

const trimOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export class MonthQuery {
  @Matches(MONTH, { message: 'Mês inválido (use AAAA-MM).' })
  month: string;
}

export class PayoutListQuery {
  @IsOptional()
  @Matches(MONTH, { message: 'Mês inválido (use AAAA-MM).' })
  month?: string;

  @IsOptional()
  @IsUUID('4')
  partnerId?: string;
}

export class CloseMonthDto {
  @Matches(MONTH, { message: 'Mês inválido (use AAAA-MM).' })
  month: string;

  @IsDateString({ strict: true }, { message: 'Data de pagamento inválida.' })
  paidOn: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}

export class CancelPayoutDto {
  @Transform(trimOrNull)
  @IsString({ message: 'Informe o motivo do cancelamento.' })
  @MaxLength(500)
  reason: string;
}
