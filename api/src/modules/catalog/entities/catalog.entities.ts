import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';

/** Type of work on a site (Site novo, Expansão, Capacidade, Swap, Modernização…). */
@Entity('scopes')
@Index('UQ_scopes_name', ['name'], { unique: true })
export class Scope extends BaseEntity {
  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Column({ type: 'boolean', default: true })
  active: boolean;
}

/** Document produced for a site (TSSR, Pré-Solução, PPI, PDI…). Projects choose which apply. */
@Entity('deliverable_types')
@Index('UQ_deliverable_types_code', ['code'], { unique: true })
export class DeliverableType extends BaseEntity {
  /** Short uppercase code used in file names (<SITE>_<CODE>_REVnn). */
  @Column({ type: 'varchar', length: 20 })
  code: string;

  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Column({ type: 'boolean', default: true })
  active: boolean;
}

/** National holidays (editable): business-day math for SLA skips them. */
@Entity('holidays')
export class Holiday {
  @PrimaryColumn({ type: 'date' })
  date: string;

  @Column({ type: 'varchar', length: 80 })
  name: string;
}

/** Single-row platform settings. */
@Entity('app_settings')
@Check('CHK_app_settings_singleton', 'id = 1')
@Check('CHK_app_settings_warning_days', 'deadline_warning_days BETWEEN 0 AND 30')
export class AppSetting {
  @PrimaryColumn({ type: 'int', default: 1 })
  id: number;

  /** Accepted upload extensions, lowercase without dot. */
  @Column({
    name: 'allowed_extensions',
    type: 'text',
    array: true,
    default: () => `'{xlsx,xlsm,pdf,dwg,zip,jpg,jpeg,png}'`,
  })
  allowedExtensions: string[];

  /** "Prazo vencendo" notice: days before the due date. */
  @Column({ name: 'deadline_warning_days', type: 'int', default: 2 })
  deadlineWarningDays: number;

  @Column({ name: 'daily_digest_enabled', type: 'boolean', default: true })
  dailyDigestEnabled: boolean;

  @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
  updatedAt: Date;
}
