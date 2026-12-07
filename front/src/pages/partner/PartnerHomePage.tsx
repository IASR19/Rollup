import { useAuth } from '@/context/AuthContext';
import { PageHeading, Panel } from '@/shared/ui/Layout';
import { EmptyState } from '@/shared/ui/States';

/** Partner home ("Minhas atividades"). The list and board arrive in phase 2. */
export default function PartnerHomePage() {
  const { user } = useAuth();
  return (
    <>
      <PageHeading
        eyebrow={user?.partner?.name}
        title="Minhas atividades"
        subtitle="Sites e documentos atribuídos à sua empresa, ordenados por prazo."
      />
      <Panel>
        <EmptyState title="Nenhuma atividade atribuída à sua empresa ainda.">
          Quando o administrador distribuir um site para vocês, ele aparece aqui com o pacote de entrada e o prazo.
        </EmptyState>
      </Panel>
    </>
  );
}
