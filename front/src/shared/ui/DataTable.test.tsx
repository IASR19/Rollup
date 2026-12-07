import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DataTable } from './DataTable';

const rows = [{ id: 'v1', code: 'V-0001' }];
const columns = [{ key: 'code', header: 'Venda', render: (r: { code: string }) => r.code }];

describe('DataTable', () => {
  it('opens a clickable row with the keyboard (Tab + Enter/Space)', () => {
    const onRowClick = vi.fn();
    render(<DataTable columns={columns} rows={rows} rowKey={(r) => r.id} onRowClick={onRowClick} />);
    const row = screen.getByRole('button', { name: /V-0001/ });
    expect(row).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(row, { key: 'Enter' });
    fireEvent.keyDown(row, { key: ' ' });
    expect(onRowClick).toHaveBeenCalledTimes(2);
  });

  it('keeps plain rows out of the tab order', () => {
    render(<DataTable columns={columns} rows={rows} rowKey={(r) => r.id} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
