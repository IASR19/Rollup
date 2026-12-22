import { Box, ButtonBase } from '@mui/material';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CircleCheck, CircleX } from 'lucide-react';
import { useState } from 'react';

import { formatDateShort, formatInt, plural } from '@/lib/format';
import { api } from '@/shared/api/client';
import { exportXlsx, sheet } from '@/shared/export/xlsx';
import { ExportButton } from '@/shared/ui/ExportButton';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { tokens } from '@/theme/tokens';

import { SlicerStrip } from './Slicer';
import { anySlicer, type PanelData, SLICERS, type SlicerKey, slicerLabel, slicerQuery, type SlicerSelection } from './slicers';

type Kind = 'SN' | 'AS';

/** Column headers of the Painel's table, as the sheet writes them. */
const HEADER: Record<string, string | Record<Kind, string>> = {
  scope: 'ESCOPO',
  acquisition: 'AQUISIÇÃO DE SITES',
  frozen: 'CONGELADO',
  survey: { SN: 'PROJ. EXECUTIVO', AS: 'VISTORIA' },
  wr: 'WR',
  wrApproval: 'APROVAÇÃO DE WR',
  ppi: 'PPI / BOQ',
  licensing: '08. LICENC.',
  frozenFly: '12. CONG / BLOQ FLY',
  aqsPoWork: '13. AQS+ PO+OBRA',
  aqsPo: '14. AQS+PO',
  aqsWork: '15. AQS+OBRA',
  poWork: '16. PO+OBRA',
  noSharing: '17. SEM COMPART',
  po: '18. PO',
  work: '19 / 20 / 21 OBRA',
  rfi: '22. RFI',
  mos: 'MOS',
  installation: 'INSTALAÇÃO',
  tx: 'TX',
  integration: 'INTEGRAÇÃO',
  activation: 'ATIVAÇÃO',
  accepted: 'ATIVO E ACEITO',
};

// The sheet's own colors: this tab copies the Excel Painel, so it stays light in the dark theme too.
const SHEET = {
  font: 'Calibri, Carlito, Arial, sans-serif',
  ink: '#000000',
  grid: '#D9D9D9',
  okRow: '#EEECE1',
  nokRow: '#E4E0CF',
  ok: '#00B050',
  nok: '#E00000',
  bar: 'linear-gradient(#5B8FD0, #2F5F9E)',
  barLabel: '#7030A0',
  axis: '#7F7F7F',
  badge: 'linear-gradient(#FAB675, #E46C0A)',
  button: 'linear-gradient(#E3ECF7, #B9CDE5)',
  buttonBorder: '#95B3D7',
};

/** Header cell color: from the sheet's teal blue (first stage) to its navy (last stage). */
function headerColor(i: number, n: number): string {
  const from = [0x2e, 0x86, 0xa8];
  const to = [0x1b, 0x2e, 0x4f];
  const t = n > 1 ? i / (n - 1) : 0;
  return `rgb(${from.map((f, k) => Math.round(f + (to[k] - f) * t)).join(',')})`;
}

const headerOf = (kind: Kind, key: string, label: string) => {
  const h = HEADER[key];
  return typeof h === 'string' ? h : (h?.[kind] ?? label.toUpperCase());
};

/** The Esteira as on screen: one line per stage with the ✓ (went past) and ✗ (stopped in it). */
function exportEsteira(kind: Kind, data: PanelData, selection: SlicerSelection) {
  return exportXlsx(
    [
      sheet({
        name: `Esteira ${kind}`,
        rows: data.esteira[kind],
        columns: [
          { header: 'Coluna da planilha', value: (s) => headerOf(kind, s.key, s.label), width: 24 },
          { header: 'Etapa', value: (s) => s.label, width: 24 },
          { header: 'Passaram (✓)', value: (s) => s.ok, format: 'int', width: 14 },
          { header: 'Parados na etapa (✗)', value: (s) => s.nok, format: 'int', width: 20 },
        ],
      }),
    ],
    {
      fileName: `esteira-${kind.toLowerCase()}-painel-pmo`,
      title: `Painel PMO · Esteira ${kind} (como no Excel) · ${data.total} sites no escopo`,
      filters: SLICERS.map(({ key, caption }): [string, string] => [caption, (selection[key] ?? []).map((v) => slicerLabel(key, v)).join(', ')]),
    },
  );
}

const panelKey = (kind: Kind, selection: SlicerSelection) => ['pmo', 'panel', kind, slicerQuery(selection)];
const fetchPanel = (kind: Kind, selection: SlicerSelection) => api.get<PanelData>('/pmo/panel', { kind, ...slicerQuery(selection) });

/**
 * The Painel of the PMO sheet, as it looks in Excel: one block per kind (Esteira SN, Esteira AS),
 * each with its own slicers, the table of sites that went past each stage (✓) and that are stopped
 * in it (✗), and the sheet's waterfall chart. Read-only; the admin and the PMO account see it.
 */
export function ExcelPanel() {
  const first = useQuery({ queryKey: panelKey('SN', {}), queryFn: () => fetchPanel('SN', {}) });
  if (first.isPending) return <LoadingBlock />;
  if (first.isError) return <ErrorBlock error={first.error} onRetry={() => first.refetch()} />;
  if (!first.data.importedAt)
    return <EmptyState title="A planilha do PMO ainda não foi importada.">O Painel aparece aqui assim que a planilha diária for importada no Rollup.</EmptyState>;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box sx={{ fontSize: 13, color: tokens.muted }}>
        Planilha importada em {formatDateShort(first.data.importedAt)}. Clique nas segmentações como no Excel: um clique mostra só aquele item, Ctrl+clique soma ou tira itens,
        Shift+clique pega um intervalo e o funil limpa o filtro.
      </Box>
      <EsteiraBlock kind="SN" />
      <EsteiraBlock kind="AS" />
    </Box>
  );
}

function EsteiraBlock({ kind }: { kind: Kind }) {
  const [selection, setSelection] = useState<SlicerSelection>({});
  const panel = useQuery({ queryKey: panelKey(kind, selection), queryFn: () => fetchPanel(kind, selection), placeholderData: keepPreviousData });
  const data = panel.data;
  const stages = data?.esteira[kind] ?? [];
  const setSlicer = (key: SlicerKey, values: string[]) => setSelection((s) => ({ ...s, [key]: values }));
  const filtered = anySlicer(selection);

  return (
    <Box
      component="section"
      aria-label={`Esteira ${kind}`}
      sx={{ background: '#FFFFFF', color: SHEET.ink, border: `1px solid ${SHEET.grid}`, fontFamily: SHEET.font, overflowX: 'auto' }}
    >
      <Box sx={{ minWidth: 1500, p: 1.25, display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Box sx={{ display: 'flex', gap: 0.75, alignItems: 'stretch' }}>
          <Box sx={{ width: 118, flex: '0 0 auto', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: 0.75 }}>
            <Box sx={{ fontSize: 11.5, color: SHEET.axis, lineHeight: 1.3 }}>{data ? plural(data.total, 'site no escopo', 'sites no escopo') : ' '}</Box>
            <Box sx={{ background: SHEET.badge, color: '#FFFFFF', fontWeight: 700, fontSize: 13, textAlign: 'center', py: 0.5, border: '1px solid #C55A11' }}>Esteira {kind}</Box>
          </Box>
          <SlicerStrip excel height={96} data={data} selection={selection} onChange={setSlicer} />
          <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', justifyContent: 'flex-end', gap: 0.75, minWidth: 120 }}>
            {/* While another selection loads, `data` is still the previous one: wait for the new numbers. */}
            <ExportButton disabled={!data || panel.isPlaceholderData} onExport={() => exportEsteira(kind, data!, selection)} />
            <ButtonBase
              disabled={!filtered}
              onClick={() => setSelection({})}
              sx={{
                px: 2,
                height: 30,
                fontSize: 11.5,
                fontFamily: SHEET.font,
                color: SHEET.ink,
                background: SHEET.button,
                border: `1px solid ${SHEET.buttonBorder}`,
                opacity: filtered ? 1 : 0.5,
              }}
            >
              Limpar filtros {kind}
            </ButtonBase>
          </Box>
        </Box>

        {panel.isError ? <ErrorBlock error={panel.error} onRetry={() => panel.refetch()} /> : !data ? <LoadingBlock /> : <EsteiraTable kind={kind} stages={stages} />}
      </Box>
    </Box>
  );
}

function EsteiraTable({ kind, stages }: { kind: Kind; stages: PanelData['esteira'][Kind] }) {
  const total = stages.reduce((s, st) => s + st.ok, 0);
  const chartHeight = 170;
  // The sheet's waterfall: each stage floats on top of the ones before it.
  let before = 0;
  const bars = stages.map((st) => {
    const bar = { base: before, value: st.ok };
    before += st.ok;
    return bar;
  });
  const scale = (n: number) => (total ? (n / total) * (chartHeight - 26) : 0);
  const cell = { border: `1px solid ${SHEET.grid}`, textAlign: 'center', fontSize: 12, height: 20, p: 0 } as const;
  const iconCell = { width: 26, p: 0, textAlign: 'center', verticalAlign: 'middle' } as const;

  return (
    <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontFamily: SHEET.font }}>
      <colgroup>
        <col style={{ width: 26 }} />
        {stages.map((s) => (
          <col key={s.key} />
        ))}
      </colgroup>
      <thead>
        <tr>
          <th aria-label="Situação" />
          {stages.map((s, i) => {
            return (
              <Box
                component="th"
                scope="col"
                key={s.key}
                sx={{
                  background: headerColor(i, stages.length),
                  color: '#FFFFFF',
                  fontSize: 10,
                  fontWeight: 700,
                  lineHeight: 1.2,
                  height: 40,
                  px: 0.5,
                  borderRight: '1px solid rgba(255,255,255,.35)',
                  boxShadow: 'inset 0 -3px 0 rgba(0,0,0,.18)',
                }}
              >
                {headerOf(kind, s.key, s.label)}
              </Box>
            );
          })}
        </tr>
      </thead>
      <tbody>
        <Box component="tr" sx={{ background: SHEET.okRow }}>
          <Box component="th" scope="row" sx={iconCell}>
            <CircleCheck size={16} color="#FFFFFF" fill={SHEET.ok} strokeWidth={2.5} aria-label="Passaram" />
          </Box>
          {stages.map((s) => (
            <Box component="td" key={s.key} sx={cell}>
              {formatInt(s.ok)}
            </Box>
          ))}
        </Box>
        <Box component="tr" sx={{ background: SHEET.nokRow }}>
          <Box component="th" scope="row" sx={iconCell}>
            <CircleX size={16} color="#FFFFFF" fill={SHEET.nok} strokeWidth={2.5} aria-label="Parados na etapa" />
          </Box>
          {stages.map((s) => (
            <Box component="td" key={s.key} sx={cell}>
              {formatInt(s.nok)}
            </Box>
          ))}
        </Box>
        <tr aria-hidden>
          <td />
          {stages.map((s, i) => (
            <Box
              component="td"
              key={s.key}
              sx={{
                height: chartHeight,
                p: 0,
                position: 'relative',
                verticalAlign: 'bottom',
                backgroundImage: `repeating-linear-gradient(to top, #EDEDED 0 1px, transparent 1px 21px)`,
              }}
            >
              <Box
                sx={{
                  position: 'absolute',
                  left: '12%',
                  right: '12%',
                  bottom: scale(bars[i].base),
                  height: Math.max(scale(bars[i].value), 2),
                  background: bars[i].value ? SHEET.bar : '#9DB7DA',
                  boxShadow: '0 1px 2px rgba(0,0,0,.3)',
                }}
              />
              <Box
                sx={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  bottom: scale(bars[i].base + bars[i].value) + 4,
                  textAlign: 'center',
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: SHEET.barLabel,
                }}
              >
                {formatInt(bars[i].value)}
              </Box>
            </Box>
          ))}
        </tr>
        <tr aria-hidden>
          <td />
          {stages.map((s, i) => (
            <Box
              component="td"
              key={s.key}
              sx={{ textAlign: 'center', fontSize: 11, fontWeight: 700, color: SHEET.axis, pt: i % 2 ? 0.25 : 2, pb: i % 2 ? 2 : 0.25, whiteSpace: 'nowrap' }}
            >
              {s.label}
            </Box>
          ))}
        </tr>
      </tbody>
    </Box>
  );
}
