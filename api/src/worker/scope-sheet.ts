/** What the worker knows about the site, from `sites` (+ the scope's name). */
export interface ScopeSheetSite {
  siteCode: string;
  clientCode: string;
  name: string | null;
  uf: string;
  city: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  towerOwner: string | null;
  /** `scopes.name`: Site novo, Expansão, Capacidade, Swap, Modernização… */
  scopeName: string | null;
  /** "Rótulo: valor" items from the PMO sheet (I67/I68), joined by "; " or by line breaks. */
  scopeDetail: string | null;
}

const MISSING = 'não informado';

/**
 * Starts of a new "Rótulo: valor" item inside the scope detail: a line break, or a "; " followed by
 * a short label and ": ". A "; " inside a value ("RRU 850; RRU 700") is not a split point.
 */
const ITEM_SPLIT = /\r?\n|;\s+(?=[^;:\r\n]{1,60}:\s)/;

function value(v: string | null | undefined, missing = MISSING): string {
  const t = v?.trim();
  return t ? t : missing;
}

/**
 * The site sheet sent to the AI with the document (§6.5) and frozen in `ai_reviews.scope_snapshot`.
 * One "Rótulo: valor" per line. `partial` when the site has no scope detail (site registered by
 * hand): layer 1 then compares only the identification and the scope type, and the review says so.
 */
export function buildScopeSheet(site: ScopeSheetSite): { text: string; partial: boolean } {
  const detail = (site.scopeDetail ?? '')
    .split(ITEM_SPLIT)
    .map((l) => l.trim())
    .filter(Boolean);
  const partial = detail.length === 0;

  const coords =
    site.latitude !== null && site.longitude !== null
      ? `${site.latitude}, ${site.longitude}`
      : 'não informadas';

  const lines = [
    `Sigla: ${value(site.siteCode)}`,
    `Código do cliente (PMTS): ${value(site.clientCode)}`,
    `Nome do site: ${value(site.name)}`,
    `UF: ${value(site.uf)}`,
    `Município: ${value(site.city)}`,
    `Endereço: ${value(site.address)}`,
    `Coordenadas: ${coords}`,
    `Detentora: ${value(site.towerOwner)}`,
    `Tipo de escopo: ${value(site.scopeName)}`,
  ];
  if (partial) {
    lines.push(
      'Detalhe do escopo: não detalhado no Rollup. Conferência de escopo parcial: compare a ' +
        'identificação e o tipo de escopo; o detalhe do escopo (tecnologias existentes, a ' +
        'instalar, a retirar e finais) não existe no Rollup.',
    );
  } else {
    lines.push('Detalhe do escopo (planilha do PMO):', ...detail);
  }
  return { text: lines.join('\n'), partial };
}
