import { TextArea } from '@/shared/ui/Fields';

import { NOTE_MAX } from './types';

/** "Quer fazer alguma observação?": optional, asked when delivering (or asking for the pre-review that delivers). */
export function DeliveryNoteField({ value, onChange, help }: { value: string; onChange: (value: string) => void; help?: string }) {
  return (
    <TextArea
      label="Quer fazer alguma observação? (opcional)"
      value={value}
      onValueChange={onChange}
      rows={3}
      placeholder="Ex.: a planta foi ajustada conforme a vistoria"
      help={help ?? 'Vai junto com a entrega e fica nos comentários da tarefa.'}
      inputProps={{ maxLength: NOTE_MAX }}
    />
  );
}
