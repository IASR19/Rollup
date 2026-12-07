import { PageHeading, Panel } from '@/shared/ui/Layout';
import { EmptyState } from '@/shared/ui/States';

/** PMO home: read-only dashboards and weekly reports (phases 6 and 7). */
export default function PmoHomePage() {
  return (
    <>
      <PageHeading eyebrow="Acompanhamento" title="Painéis" subtitle="Andamento consolidado dos projetos e relatórios semanais, somente leitura." />
      <Panel>
        <EmptyState title="Ainda não há números para mostrar.">Os painéis e o status semanal aparecem aqui assim que os projetos estiverem em andamento.</EmptyState>
      </Panel>
    </>
  );
}
