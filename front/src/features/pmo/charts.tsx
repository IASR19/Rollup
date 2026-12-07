import { Box, ButtonBase, Tooltip } from '@mui/material';

import { formatInt, formatMonth } from '@/lib/format';
import { chipTones, tokens } from '@/theme/tokens';

import { type Bucket, type EsteiraStage, PO_LABEL, type PoKey, type PmoSummary } from './types';

/** Series colors (validated together for color-blind separation, light and dark). */
const SERIES = { SN: tokens.primary, AS: tokens.seriesAlt };

const GAP = '2px';

export function SeriesLegend() {
  return (
    <Box sx={{ display: 'flex', gap: 2, fontSize: 12, color: tokens.muted }} aria-hidden>
      {(['SN', 'AS'] as const).map((k) => (
        <Box key={k} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Box sx={{ width: 10, height: 10, borderRadius: '3px', background: SERIES[k] }} />
          {k === 'SN' ? 'SN · site novo' : 'AS · site existente'}
        </Box>
      ))}
    </Box>
  );
}

/** SN + AS segments of one bar, proportional to `max`. */
function SplitBar({ bucket, max, height = 10 }: { bucket: Bucket; max: number; height?: number }) {
  const width = max ? (bucket.total / max) * 100 : 0;
  return (
    <Box sx={{ display: 'flex', gap: GAP, width: `${Math.max(width, bucket.total ? 1.5 : 0)}%`, height }}>
      {bucket.sn > 0 && <Box sx={{ flex: bucket.sn, background: SERIES.SN, borderRadius: '4px 0 0 4px', ...(bucket.as ? {} : { borderRadius: '4px' }) }} />}
      {bucket.as > 0 && <Box sx={{ flex: bucket.as, background: SERIES.AS, borderRadius: bucket.sn ? '0 4px 4px 0' : '4px' }} />}
    </Box>
  );
}

const tip = (label: string, b: Bucket) => `${label}: ${formatInt(b.total)} (SN ${formatInt(b.sn)} · AS ${formatInt(b.as)})`;

/** Goal months as a row of buttons: one click filters everything by that month's goal. */
export function MonthBar({ months, value, current, onChange }: { months: Bucket[]; value: string; current: string; onChange: (month: string) => void }) {
  const total = months.reduce((s, m) => s + m.total, 0);
  const items: { key: string; label: string; sub: string; count: number; isCurrent?: boolean }[] = [
    { key: '', label: 'Todas as metas', sub: 'planilha inteira', count: total },
    ...months.map((m) => ({
      key: m.key ?? 'none',
      label: m.key ? formatMonth(m.key) : 'Sem meta',
      sub: `SN ${formatInt(m.sn)} · AS ${formatInt(m.as)}`,
      count: m.total,
      isCurrent: m.key === current,
    })),
  ];
  return (
    <Box role="group" aria-label="Filtrar pela meta do mês" sx={{ display: 'flex', gap: 1, overflowX: 'auto', pb: 0.5 }}>
      {items.map((m) => {
        const active = value === m.key;
        return (
          <ButtonBase
            key={m.key || 'all'}
            onClick={() => onChange(active && m.key ? '' : m.key)}
            aria-pressed={active}
            sx={{
              flex: '0 0 auto',
              minWidth: 104,
              px: 1.5,
              py: 1.25,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: 0.25,
              borderRadius: `${tokens.radius}px`,
              border: `1px solid ${active ? tokens.ink : m.isCurrent ? tokens.accentBorder : tokens.line}`,
              background: active ? tokens.ink : tokens.white,
              color: active ? tokens.white : tokens.ink,
              textAlign: 'left',
              '&:focus-visible': { outline: `2px solid ${tokens.primary}`, outlineOffset: 2 },
            }}
          >
            <Box sx={{ fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', opacity: 0.75, display: 'flex', gap: 0.75 }}>
              {m.label}
              {m.isCurrent && (
                <Box component="span" sx={{ color: active ? tokens.accent : chipTones.lime.fg }}>
                  · este mês
                </Box>
              )}
            </Box>
            <Box sx={{ fontFamily: 'Manrope, sans-serif', fontSize: 22, fontWeight: 800, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>{formatInt(m.count)}</Box>
            <Box sx={{ fontSize: 11, opacity: 0.7 }}>{m.sub}</Box>
          </ButtonBase>
        );
      })}
    </Box>
  );
}

/** Rollout funnel: PMTS in each stage of the PMO pipeline, SN and AS. Click a stage to filter. */
export function StageFunnel({
  stages,
  value,
  onChange,
  labelOf = (key) => key,
  emptyLabel = 'Sem etapa',
}: {
  stages: Bucket[];
  value: string;
  onChange: (stage: string) => void;
  /** Text of a bucket key (default: the key itself). */
  labelOf?: (key: string) => string;
  /** Text of the bucket without a key. */
  emptyLabel?: string;
}) {
  const max = Math.max(0, ...stages.map((s) => s.total));
  if (!stages.length) return <Box sx={{ color: tokens.muted, fontSize: 13 }}>Nenhum PMTS com estes filtros.</Box>;
  return (
    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
      {stages.map((s) => {
        const key = s.key ?? '';
        const label = s.key ? labelOf(s.key) : emptyLabel;
        const active = value === key && key !== '';
        return (
          <li key={label}>
            <Tooltip title={tip(label, s)} placement="top-start" disableInteractive>
              <ButtonBase
                onClick={() => key && onChange(active ? '' : key)}
                disabled={!key}
                aria-pressed={active}
                aria-label={tip(label, s)}
                sx={{
                  width: '100%',
                  display: 'grid',
                  gridTemplateColumns: 'minmax(120px, 34%) 1fr 44px',
                  alignItems: 'center',
                  gap: 1.5,
                  px: 1,
                  py: 0.75,
                  borderRadius: '6px',
                  background: active ? tokens.highlight : 'transparent',
                  '&:hover': { background: tokens.soft },
                  '&:focus-visible': { outline: `2px solid ${tokens.primary}`, outlineOffset: -2 },
                }}
              >
                <Box
                  sx={{
                    fontSize: 12.5,
                    color: tokens.tableText,
                    textAlign: 'left',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    fontWeight: active ? 700 : 500,
                  }}
                >
                  {label}
                </Box>
                <SplitBar bucket={s} max={max} />
                <Box sx={{ fontSize: 13, fontWeight: 700, color: tokens.ink, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{formatInt(s.total)}</Box>
              </ButtonBase>
            </Tooltip>
          </li>
        );
      })}
    </Box>
  );
}

/** Purchase orders per service: OK / NOK / not informed, with their counts written out. */
export function PoBars({ po, value, onChange }: { po: PmoSummary['po']; value: string; onChange: (status: string) => void }) {
  const keys: PoKey[] = ['project', 'equipment', 'survey', 'installer', 'integrator'];
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.75 }}>
      {keys.map((k) => {
        const p = po[k];
        const total = p.ok + p.nok + p.none;
        const parts = [
          { key: 'OK', n: p.ok, color: tokens.green, label: 'OK' },
          { key: 'NOK', n: p.nok, color: tokens.danger, label: 'Sem PO' },
          { key: 'none', n: p.none, color: tokens.line, label: 'Não informado' },
        ];
        const clickable = k === 'project';
        return (
          <Box key={k}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, mb: 0.5, gap: 1 }}>
              <Box component="strong" sx={{ color: tokens.ink, fontWeight: k === 'project' ? 800 : 600 }}>
                PO {PO_LABEL[k].toLowerCase()}
                {k === 'project' && (
                  <Box component="span" sx={{ color: tokens.muted, fontWeight: 500 }}>
                    {' '}
                    · o nosso
                  </Box>
                )}
              </Box>
              <Box sx={{ color: tokens.muted, fontVariantNumeric: 'tabular-nums', display: 'flex', gap: 1.25 }}>
                {parts
                  .filter((x) => x.n > 0)
                  .map((x) =>
                    clickable && x.key !== 'none' ? (
                      <ButtonBase
                        key={x.key}
                        onClick={() => onChange(value === x.key ? '' : x.key)}
                        aria-pressed={value === x.key}
                        sx={{
                          fontSize: 12.5,
                          color: value === x.key ? tokens.primary : tokens.muted,
                          fontWeight: value === x.key ? 700 : 500,
                          textDecoration: 'underline',
                          textUnderlineOffset: 3,
                        }}
                      >
                        {x.label} {formatInt(x.n)}
                      </ButtonBase>
                    ) : (
                      <span key={x.key}>
                        {x.label} {formatInt(x.n)}
                      </span>
                    ),
                  )}
              </Box>
            </Box>
            <Box sx={{ display: 'flex', gap: GAP, height: 8 }} role="img" aria-label={`PO ${PO_LABEL[k]}: ${parts.map((x) => `${x.label} ${x.n}`).join(', ')}`}>
              {total === 0 ? (
                <Box sx={{ flex: 1, background: tokens.lineSoft, borderRadius: '4px' }} />
              ) : (
                parts
                  .filter((x) => x.n > 0)
                  .map((x, i, arr) => (
                    <Box
                      key={x.key}
                      sx={{
                        flex: x.n,
                        background: x.color,
                        borderRadius: arr.length === 1 ? '4px' : i === 0 ? '4px 0 0 4px' : i === arr.length - 1 ? '0 4px 4px 0' : 0,
                      }}
                    />
                  ))
              )}
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}

const COL = 'minmax(58px, 1fr)';
const BAR_AREA = 76;

/**
 * The esteira of one kind, laid out like the sheet's Painel: a column per stage with a step bar
 * (sites that went past it, against the scope), the count that went past and the count stopped there.
 */
export function EsteiraChart({ kind, stages }: { kind: 'SN' | 'AS'; stages: EsteiraStage[] }) {
  const scope = stages[0]?.ok ?? 0;
  const cell = { fontSize: 12.5, textAlign: 'center' as const, fontVariantNumeric: 'tabular-nums', py: 0.5 };
  const rowLabel = { fontSize: 12, color: tokens.muted, fontWeight: 600, display: 'flex', alignItems: 'center', pr: 1 };
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Box
        role="table"
        aria-label={`Esteira ${kind === 'SN' ? 'SN, site novo' : 'AS, site existente'}`}
        sx={{ display: 'grid', gridTemplateColumns: `92px repeat(${stages.length}, ${COL})`, minWidth: 92 + stages.length * 58, columnGap: '2px' }}
      >
        <Box role="row" sx={{ display: 'contents' }}>
          <Box role="columnheader" sx={rowLabel} />
          {stages.map((s) => (
            <Box
              role="columnheader"
              key={s.key}
              sx={{
                fontSize: 11,
                fontWeight: 700,
                color: tokens.tableText,
                textAlign: 'center',
                lineHeight: 1.2,
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'center',
                minHeight: 30,
                pb: 0.5,
              }}
            >
              {s.label}
            </Box>
          ))}
        </Box>
        <Box role="row" sx={{ display: 'contents' }}>
          <Box role="rowheader" sx={rowLabel} />
          {stages.map((s) => {
            const h = scope ? (s.ok / scope) * (BAR_AREA - 18) : 0;
            return (
              <Tooltip key={s.key} title={`${s.label}: ${formatInt(s.ok)} passaram · ${formatInt(s.nok)} parados aqui`} disableInteractive>
                <Box
                  role="cell"
                  aria-hidden
                  sx={{ height: BAR_AREA, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', borderBottom: `1px solid ${tokens.line}` }}
                >
                  <Box sx={{ fontSize: 11.5, fontWeight: 700, color: tokens.ink, fontVariantNumeric: 'tabular-nums', mb: 0.25 }}>{formatInt(s.ok)}</Box>
                  <Box sx={{ width: '70%', height: Math.max(h, s.ok ? 3 : 1), background: s.ok ? SERIES[kind] : tokens.lineSoft, borderRadius: '4px 4px 0 0' }} />
                </Box>
              </Tooltip>
            );
          })}
        </Box>
        <Box role="row" sx={{ display: 'contents' }}>
          <Box role="rowheader" sx={rowLabel}>
            Passaram
          </Box>
          {stages.map((s) => (
            <Box role="cell" key={s.key} sx={{ ...cell, fontWeight: 700, color: tokens.ink, background: tokens.soft }}>
              {formatInt(s.ok)}
            </Box>
          ))}
        </Box>
        <Box role="row" sx={{ display: 'contents' }}>
          <Box role="rowheader" sx={rowLabel}>
            Parados aqui
          </Box>
          {stages.map((s) => (
            <Box role="cell" key={s.key} sx={{ ...cell, fontWeight: s.nok ? 700 : 400, color: s.nok ? tokens.danger : tokens.muted }}>
              {formatInt(s.nok)}
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  );
}

/** PMTS per state, largest first. Click to filter. */
export function UfBars({ ufs, value, onChange }: { ufs: Bucket[]; value: string; onChange: (uf: string) => void }) {
  const sorted = [...ufs].filter((u) => u.key).sort((a, b) => b.total - a.total);
  const max = Math.max(0, ...sorted.map((s) => s.total));
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 1 }}>
      {sorted.map((u) => {
        const active = value === u.key;
        return (
          <Tooltip key={u.key} title={tip(u.key!, u)} disableInteractive>
            <ButtonBase
              onClick={() => onChange(active ? '' : u.key!)}
              aria-pressed={active}
              aria-label={tip(u.key!, u)}
              sx={{
                display: 'grid',
                gridTemplateColumns: '28px 1fr 36px',
                alignItems: 'center',
                gap: 1,
                px: 1,
                py: 0.75,
                borderRadius: '6px',
                background: active ? tokens.highlight : 'transparent',
                '&:hover': { background: tokens.soft },
                '&:focus-visible': { outline: `2px solid ${tokens.primary}`, outlineOffset: -2 },
              }}
            >
              <Box sx={{ fontSize: 12.5, fontWeight: 700, color: tokens.ink }}>{u.key}</Box>
              <SplitBar bucket={u} max={max} height={8} />
              <Box sx={{ fontSize: 12.5, textAlign: 'right', color: tokens.tableText, fontVariantNumeric: 'tabular-nums' }}>{formatInt(u.total)}</Box>
            </ButtonBase>
          </Tooltip>
        );
      })}
    </Box>
  );
}
