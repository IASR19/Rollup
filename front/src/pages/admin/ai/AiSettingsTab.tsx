import { Box, Button, CircularProgress } from '@mui/material';
import { Save } from 'lucide-react';
import { useState } from 'react';

import { pricePerMillion, parseUsd } from '@/features/ai-admin/format';
import { type SettingsPatch, useAiSettings, useUpdateAiSettings } from '@/features/ai-admin/queries';
import type { AiSettings, ModelPrice, PriceField, PriceTable } from '@/features/ai-admin/types';
import { errorMessage } from '@/shared/api/client';
import { Note } from '@/shared/ui/Feedback';
import { SelectInput, TextInput } from '@/shared/ui/Fields';
import { Panel, PanelBody, PanelHead, Stack } from '@/shared/ui/Layout';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import { TopicsPanel } from './TopicsPanel';
import { TopupsPanel } from './TopupsPanel';

const PRICE_FIELDS: { key: PriceField; label: string }[] = [
  { key: 'inputMicroUsd', label: 'Entrada' },
  { key: 'cacheWriteMicroUsd', label: 'Escrita no cache' },
  { key: 'cacheReadMicroUsd', label: 'Leitura do cache' },
  { key: 'outputMicroUsd', label: 'Saída' },
];

/** Saves one patch with a toast; each section of the tab owns its own button. */
function useSave() {
  const toast = useToast();
  const update = useUpdateAiSettings();
  return {
    ...update,
    save: (patch: SettingsPatch, done: string) => update.mutate(patch, { onSuccess: () => toast(done) }),
  };
}

export default function AiSettingsTab() {
  const settings = useAiSettings();
  if (settings.isPending) return <LoadingBlock />;
  if (settings.isError) return <ErrorBlock error={settings.error} onRetry={() => settings.refetch()} />;
  const s = settings.data;
  return (
    <Stack>
      <ModelPanel settings={s} />
      <PricesPanel settings={s} />
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 3, alignItems: 'start' }}>
        <RatePanel settings={s} />
        <MinDocsPanel settings={s} />
        <ChatLimitPanel settings={s} />
      </Box>
      <TopupsPanel />
      <TopicsPanel />
    </Stack>
  );
}

function ModelPanel({ settings }: { settings: AiSettings }) {
  const { save, isPending, isError, error } = useSave();
  const [model, setModel] = useState(settings.model);
  return (
    <Panel>
      <PanelHead title="Modelo" subtitle="Vale para as análises que ainda não começaram." />
      <PanelBody>
        {isError && <Note tone="red" sx={{ mb: 2 }}>{errorMessage(error)}</Note>}
        <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <Box sx={{ width: 280, maxWidth: '100%' }}>
            <SelectInput label="Modelo da pré-revisão" value={model} onValueChange={setModel} options={settings.models.map((m) => ({ value: m.id, label: m.label }))} />
          </Box>
          <Button variant="cta" startIcon={isPending ? <CircularProgress size={14} color="inherit" /> : <Save />} disabled={isPending || model === settings.model} onClick={() => save({ model }, 'Modelo atualizado.')} sx={{ height: 40 }}>
            Salvar modelo
          </Button>
        </Box>
      </PanelBody>
    </Panel>
  );
}

type PriceDraft = Record<string, Record<PriceField, string>>;

const emptyRow = (): Record<PriceField, string> => ({ inputMicroUsd: '', cacheWriteMicroUsd: '', cacheReadMicroUsd: '', outputMicroUsd: '' });

function draftOf(settings: AiSettings): PriceDraft {
  const ids = [...new Set([...settings.models.map((m) => m.id), ...Object.keys(settings.prices)])];
  return Object.fromEntries(
    ids.map((id) => {
      const p: ModelPrice | undefined = settings.prices[id];
      const row = emptyRow();
      if (p) for (const f of PRICE_FIELDS) row[f.key] = pricePerMillion(p[f.key]);
      return [id, row];
    }),
  );
}

/** The API replaces the whole table, so every model that has prices is sent, not only the edited one. */
function PricesPanel({ settings }: { settings: AiSettings }) {
  const { save, isPending, isError, error } = useSave();
  const [draft, setDraft] = useState<PriceDraft>(() => draftOf(settings));
  const [problem, setProblem] = useState<string | null>(null);
  const labels = new Map(settings.models.map((m) => [m.id, m.label]));

  const set = (id: string, field: PriceField, value: string) => setDraft((d) => ({ ...d, [id]: { ...d[id], [field]: value } }));

  const submit = () => {
    const table: PriceTable = {};
    for (const [id, row] of Object.entries(draft)) {
      const texts = PRICE_FIELDS.map((f) => row[f.key].trim());
      if (texts.every((t) => !t)) continue; // no price for this model
      const parsed = PRICE_FIELDS.map((_, i) => parseUsd(texts[i], { price: true }));
      if (parsed.some((v) => v === null)) {
        setProblem(`Preencha os quatro preços de ${labels.get(id) ?? id} com valores maiores que zero.`);
        return;
      }
      const [inputMicroUsd, cacheWriteMicroUsd, cacheReadMicroUsd, outputMicroUsd] = parsed as number[];
      table[id] = { inputMicroUsd, cacheWriteMicroUsd, cacheReadMicroUsd, outputMicroUsd };
    }
    setProblem(null);
    save({ prices: table }, 'Preços atualizados.');
  };

  return (
    <Panel>
      <PanelHead title="Preços por modelo" subtitle="Em US$ por milhão de tokens, como na tabela da Anthropic. Valem para as próximas chamadas." />
      <PanelBody>
        <Stack gap={2.5}>
          {(problem || isError) && <Note tone="red">{problem ?? errorMessage(error)}</Note>}
          {Object.keys(draft).map((id) => (
            <Box key={id} component="fieldset" sx={{ border: 0, p: 0, m: 0, minWidth: 0 }}>
              <Box component="legend" sx={{ p: 0, mb: 1.25, fontSize: 14, fontWeight: 700, color: tokens.ink }}>
                {labels.get(id) ?? id} <Box component="span" sx={{ fontWeight: 400, color: tokens.muted, fontSize: 12 }}>· {id}</Box>
              </Box>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, minmax(0,1fr))' }, gap: 1.5 }}>
                {PRICE_FIELDS.map((f) => (
                  <TextInput
                    key={f.key}
                    label={f.label}
                    inputMode="decimal"
                    autoComplete="off"
                    value={draft[id][f.key]}
                    onValueChange={(v) => set(id, f.key, v)}
                    startAdornment={<Box component="span" sx={{ color: tokens.muted, fontSize: 13, pr: 0.75 }}>US$</Box>}
                  />
                ))}
              </Box>
            </Box>
          ))}
          <Box>
            <Button variant="cta" startIcon={isPending ? <CircularProgress size={14} color="inherit" /> : <Save />} disabled={isPending} onClick={submit}>
              Salvar preços
            </Button>
          </Box>
        </Stack>
      </PanelBody>
    </Panel>
  );
}

/** "5,47" → 5.47 (1 to 4 decimals, between 0.0001 and 99.9999) or null. */
function parseRate(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!/^\d{1,2}(\.\d{1,4})?$/.test(t)) return null;
  const n = Number(t);
  return n >= 0.0001 && n < 100 ? n : null;
}

function RatePanel({ settings }: { settings: AiSettings }) {
  const { save, isPending, isError, error } = useSave();
  const initial = settings.usdBrlRate === null ? '' : String(settings.usdBrlRate).replace('.', ',');
  const [text, setText] = useState(initial);
  const rate = parseRate(text);
  const invalid = text.trim() !== '' && rate === null;
  return (
    <Panel>
      <PanelHead title="Cotação do dólar" subtitle="Opcional. Mostra o saldo também em reais." />
      <PanelBody>
        <Stack gap={1.5}>
          {isError && <Note tone="red">{errorMessage(error)}</Note>}
          <TextInput label="R$ por US$ 1" inputMode="decimal" autoComplete="off" value={text} onValueChange={setText} error={invalid ? 'Use um valor como 5,47.' : null} help="Deixe vazio para não mostrar o valor em reais." />
          <Box>
            <Button variant="cta" startIcon={isPending ? <CircularProgress size={14} color="inherit" /> : <Save />} disabled={isPending || invalid || text.trim() === initial} onClick={() => save({ usdBrlRate: rate }, rate === null ? 'Cotação removida.' : 'Cotação atualizada.')}>
              Salvar cotação
            </Button>
          </Box>
        </Stack>
      </PanelBody>
    </Panel>
  );
}

function MinDocsPanel({ settings }: { settings: AiSettings }) {
  const { save, isPending, isError, error } = useSave();
  const [text, setText] = useState(String(settings.rankingMinDocs));
  const n = /^\d+$/.test(text.trim()) ? Number(text) : NaN;
  const invalid = !(n >= 1 && n <= 50);
  return (
    <Panel>
      <PanelHead title="Mínimo de documentos" subtitle="Quem tem menos documentos analisados que isso fica fora dos rankings de pessoas." />
      <PanelBody>
        <Stack gap={1.5}>
          {isError && <Note tone="red">{errorMessage(error)}</Note>}
          <TextInput label="Documentos" inputMode="numeric" autoComplete="off" value={text} onValueChange={setText} error={invalid ? 'Informe um número de 1 a 50.' : null} />
          <Box>
            <Button variant="cta" startIcon={isPending ? <CircularProgress size={14} color="inherit" /> : <Save />} disabled={isPending || invalid || n === settings.rankingMinDocs} onClick={() => save({ rankingMinDocs: n }, 'Mínimo atualizado.')}>
              Salvar mínimo
            </Button>
          </Box>
        </Stack>
      </PanelBody>
    </Panel>
  );
}

function ChatLimitPanel({ settings }: { settings: AiSettings }) {
  const { save, isPending, isError, error } = useSave();
  const [text, setText] = useState(String(settings.chatDailyLimit));
  const n = /^\d+$/.test(text.trim()) ? Number(text) : NaN;
  const invalid = !(n >= 1 && n <= 500);
  return (
    <Panel>
      <PanelHead title="Limite do Rollup Bot" subtitle="Perguntas por pessoa por dia (admins também). Tentar de novo uma pergunta que falhou não conta outra vez." />
      <PanelBody>
        <Stack gap={1.5}>
          {isError && <Note tone="red">{errorMessage(error)}</Note>}
          <TextInput
            label="Perguntas por dia"
            inputMode="numeric"
            autoComplete="off"
            value={text}
            onValueChange={setText}
            error={invalid ? 'Informe um número de 1 a 500.' : null}
          />
          <Box>
            <Button
              variant="cta"
              startIcon={isPending ? <CircularProgress size={14} color="inherit" /> : <Save />}
              disabled={isPending || invalid || n === settings.chatDailyLimit}
              onClick={() => save({ chatDailyLimit: n }, 'Limite do chat atualizado.')}
            >
              Salvar limite
            </Button>
          </Box>
        </Stack>
      </PanelBody>
    </Panel>
  );
}
