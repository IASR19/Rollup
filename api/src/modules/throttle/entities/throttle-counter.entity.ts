import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** Fixed-window rate-limit counter shared by every serverless instance. */
@Entity('throttle_counters')
export class ThrottleCounter {
  /** Key built by the throttler guard (throttler name + route + hashed client IP). */
  @PrimaryColumn({ type: 'varchar', length: 200 })
  key: string;

  @Column({ type: 'int' })
  hits: number;

  @Index('IDX_throttle_counters_expires')
  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;
}
