import { formatDateTime } from '@/lib/format';

import type { ExecutiveProject } from './types';

/** "Temos" / "Cobrar" and who marked it last. */
export function executiveProjectText(ep: ExecutiveProject) {
  return {
    label: ep.has ? 'Temos' : 'Cobrar',
    who: ep.at ? `${ep.has ? 'Marcado' : 'Desmarcado'}${ep.by ? ` por ${ep.by}` : ''} em ${formatDateTime(ep.at)}` : 'Ainda não marcado',
  };
}
