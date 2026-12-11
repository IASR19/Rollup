import { formatDateTime } from '@/lib/format';

import { EXECUTIVE_HELP, EXECUTIVE_LABEL, type ExecutiveProject } from './types';

/** "A conferir" / "Pendente" / "Temos", what it means and who marked it last. */
export function executiveProjectText(ep: ExecutiveProject) {
  return {
    label: EXECUTIVE_LABEL[ep.status],
    help: EXECUTIVE_HELP[ep.status],
    who: ep.at ? `Marcado${ep.by ? ` por ${ep.by}` : ''} em ${formatDateTime(ep.at)}` : 'Ainda não marcado',
  };
}
