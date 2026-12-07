import { describe, expect, it } from 'vitest';

import { clickSlicer, single, slicerLabel } from './slicers';

const values = ['CE', 'MG', 'PE', 'RN'];

describe('PMO slicers (as in Excel)', () => {
  it('a click shows only the item; clicking every item is no filter', () => {
    expect(clickSlicer({ selected: [], values, value: 'PE' })).toEqual(['PE']);
    expect(clickSlicer({ selected: ['CE', 'MG'], values, value: 'RN' })).toEqual(['RN']);
    expect(clickSlicer({ selected: [], values: ['CE'], value: 'CE' })).toEqual([]);
  });

  it('Ctrl+click (or multiple selection) adds or takes out an item, never the last one', () => {
    // Nothing chosen means all on: Ctrl+click takes the item out.
    expect(clickSlicer({ selected: [], values, value: 'MG', toggle: true })).toEqual(['CE', 'PE', 'RN']);
    expect(clickSlicer({ selected: ['CE'], values, value: 'PE', toggle: true })).toEqual(['CE', 'PE']);
    expect(clickSlicer({ selected: ['CE', 'PE'], values, value: 'CE', toggle: true })).toEqual(['PE']);
    expect(clickSlicer({ selected: ['PE'], values, value: 'PE', toggle: true })).toEqual(['PE']);
    expect(clickSlicer({ selected: ['CE', 'MG', 'PE'], values, value: 'RN', toggle: true })).toEqual([]);
  });

  it('Shift+click takes the items between the last click and this one', () => {
    expect(clickSlicer({ selected: ['MG'], values, value: 'RN', range: true, anchor: 'MG' })).toEqual(['MG', 'PE', 'RN']);
    expect(clickSlicer({ selected: ['PE'], values, value: 'CE', range: true, anchor: 'PE' })).toEqual(['CE', 'MG', 'PE']);
    expect(clickSlicer({ selected: [], values, value: 'MG', range: true, anchor: null })).toEqual(['MG']);
  });

  it('a single-value chart shows nothing chosen when several items are', () => {
    expect(single(undefined)).toBe('');
    expect(single(['2026-12'])).toBe('2026-12');
    expect(single(['2026-12', '2027-01'])).not.toMatch(/^(|2026-12|2027-01|none)$/);
  });

  it('shows months and the empty cell as the sheet does', () => {
    expect(slicerLabel('metaMonth', '2026-12')).toBe('dez/26');
    expect(slicerLabel('uf', 'none')).toBe('(vazio)');
    expect(slicerLabel('ovbk', 'ORCAMENTO')).toBe('ORCAMENTO');
  });
});
