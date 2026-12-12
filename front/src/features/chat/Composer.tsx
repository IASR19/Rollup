import { Box, CircularProgress, IconButton, InputBase } from '@mui/material';
import { FileSpreadsheet, FileText, Paperclip, SendHorizontal, X } from 'lucide-react';
import { type ClipboardEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';

import { uploadFile } from '@/features/activities/upload';
import { errorMessage } from '@/shared/api/client';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import { attachmentProblem, CHAT_ACCEPT, CHAT_MAX_FILES, CHAT_TEXT_MAX, extensionOf, isImage, pastedFiles } from './format';

interface Pending {
  key: string;
  file: File;
  preview: string | null;
  progress: number;
  fileId: string | null;
  failed: boolean;
  abort: AbortController;
}

/**
 * The message field: text and up to 5 files, each uploaded as soon as it is picked (the send only
 * carries the ids). Enter sends; Shift+Enter breaks the line. `blocked` = a question is waiting.
 */
export function Composer({
  projectId,
  blocked,
  sending,
  onSend,
}: {
  projectId: string;
  blocked: boolean;
  sending: boolean;
  onSend: (text: string, fileIds: string[]) => Promise<boolean>;
}) {
  const notify = useToast();
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Pending[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  const filesRef = useRef(files);
  filesRef.current = files;

  // Leaving the page: stop the uploads still running and free the previews.
  useEffect(
    () => () => {
      for (const f of filesRef.current) {
        f.abort.abort();
        if (f.preview) URL.revokeObjectURL(f.preview);
      }
    },
    [],
  );

  const patch = (key: string, change: Partial<Pending>) => setFiles((list) => list.map((f) => (f.key === key ? { ...f, ...change } : f)));

  const add = (picked: ArrayLike<File> | null) => {
    if (!picked?.length) return;
    const room = CHAT_MAX_FILES - files.length;
    const chosen = Array.from(picked);
    if (chosen.length > room) notify(`Até ${CHAT_MAX_FILES} anexos por mensagem.`, 'warning');
    for (const file of chosen.slice(0, Math.max(room, 0))) {
      const problem = attachmentProblem(file);
      if (problem) {
        notify(problem, 'warning');
        continue;
      }
      const item: Pending = {
        key: `${file.name}-${file.size}-${file.lastModified}-${Math.random()}`,
        file,
        preview: isImage(file.name) ? URL.createObjectURL(file) : null,
        progress: 0,
        fileId: null,
        failed: false,
        abort: new AbortController(),
      };
      setFiles((list) => [...list, item]);
      uploadFile(file, { purpose: 'CHAT_ATTACHMENT', projectId }, { signal: item.abort.signal, onProgress: (p) => patch(item.key, { progress: p.total ? p.loaded / p.total : 0 }) })
        .then((stored) => patch(item.key, { fileId: stored.id, progress: 1 }))
        .catch((error: unknown) => {
          if ((error as Error).name === 'AbortError') return;
          patch(item.key, { failed: true });
          notify(`${file.name}: ${errorMessage(error)}`, 'error');
        });
    }
  };

  // An uploaded file taken out before sending stays stored, tied to no message and seen only by
  // its sender (executors cannot delete files; see I104).
  const remove = (item: Pending) => {
    item.abort.abort();
    if (item.preview) URL.revokeObjectURL(item.preview);
    setFiles((list) => list.filter((f) => f.key !== item.key));
  };

  const uploading = files.some((f) => !f.fileId && !f.failed);
  const ready = files.filter((f) => f.fileId);
  const canSend = !blocked && !sending && !uploading && !files.some((f) => f.failed) && (text.trim().length > 0 || ready.length > 0);

  const send = async () => {
    if (!canSend) return;
    const ok = await onSend(
      text.trim(),
      ready.map((f) => f.fileId!),
    );
    if (!ok) return;
    for (const f of files) if (f.preview) URL.revokeObjectURL(f.preview);
    setFiles([]);
    setText('');
  };

  // Ctrl+V with a print (or files copied from the explorer) attaches them; plain text pastes as usual.
  const onPaste = (e: ClipboardEvent) => {
    const pasted = e.clipboardData?.files;
    if (!pasted?.length) return;
    e.preventDefault();
    add(pastedFiles(pasted));
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <Box sx={{ borderTop: `1px solid ${tokens.line}`, background: tokens.soft, px: { xs: 1, sm: 2 }, py: 1.25 }}>
      {files.length > 0 && (
        <Box sx={{ display: 'flex', gap: 1, overflowX: 'auto', pb: 1, px: 0.5 }}>
          {files.map((f) => (
            <Box
              key={f.key}
              sx={{
                position: 'relative',
                flexShrink: 0,
                width: 76,
                height: 76,
                borderRadius: '8px',
                overflow: 'hidden',
                border: `1px solid ${f.failed ? tokens.danger : tokens.line}`,
                background: tokens.white,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 0.5,
              }}
              title={f.file.name}
            >
              {f.preview ? (
                <Box component="img" src={f.preview} alt={f.file.name} sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                <>
                  <Box sx={{ color: ['xlsx', 'xlsm'].includes(extensionOf(f.file.name)) ? tokens.green : tokens.danger, display: 'flex' }}>
                    {['xlsx', 'xlsm'].includes(extensionOf(f.file.name)) ? <FileSpreadsheet size={24} /> : <FileText size={24} />}
                  </Box>
                  <Box
                    sx={{ fontSize: 10.5, px: 0.75, width: '100%', textAlign: 'center', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: tokens.muted }}
                  >
                    {f.file.name}
                  </Box>
                </>
              )}
              {!f.fileId && !f.failed && (
                <Box sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(16,42,67,.35)' }}>
                  <CircularProgress size={26} variant={f.progress > 0 ? 'determinate' : 'indeterminate'} value={f.progress * 100} sx={{ color: '#FFFFFF' }} />
                </Box>
              )}
              <IconButton
                size="small"
                aria-label={`Tirar ${f.file.name}`}
                onClick={() => remove(f)}
                sx={{
                  position: 'absolute',
                  top: 2,
                  right: 2,
                  width: 22,
                  height: 22,
                  background: 'rgba(16,42,67,.7)',
                  color: '#FFFFFF',
                  '&:hover': { background: 'rgba(16,42,67,.9)' },
                }}
              >
                <X size={13} />
              </IconButton>
            </Box>
          ))}
        </Box>
      )}
      <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1 }}>
        <input
          ref={picker}
          type="file"
          hidden
          multiple
          accept={CHAT_ACCEPT}
          onChange={(e) => {
            add(e.target.files);
            e.target.value = '';
          }}
        />
        <IconButton
          aria-label="Anexar foto, PDF ou planilha"
          title="Anexar foto, PDF ou planilha (ou cole um print com Ctrl+V)"
          disabled={blocked || files.length >= CHAT_MAX_FILES}
          onClick={() => picker.current?.click()}
          sx={{ color: tokens.muted, mb: 0.25 }}
        >
          <Paperclip size={21} />
        </IconButton>
        <InputBase
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, CHAT_TEXT_MAX))}
          onKeyDown={onKey}
          onPaste={onPaste}
          placeholder={blocked ? 'Rollup Bot está respondendo…' : 'Escreva sua dúvida…'}
          disabled={blocked}
          multiline
          maxRows={6}
          inputProps={{ 'aria-label': 'Mensagem para o Rollup Bot' }}
          sx={{
            flex: 1,
            px: 2,
            py: 1.1,
            borderRadius: '22px',
            background: tokens.white,
            border: `1px solid ${tokens.inputBorder}`,
            fontSize: 15,
            color: tokens.inputText,
            '&.Mui-focused': { borderColor: tokens.primary },
          }}
        />
        <IconButton
          aria-label="Enviar"
          title="Enviar"
          disabled={!canSend}
          onClick={() => void send()}
          sx={{
            width: 46,
            height: 46,
            background: tokens.accent,
            color: tokens.accentInk,
            '&:hover': { background: tokens.accentBorder },
            '&.Mui-disabled': { background: tokens.surfaceMuted, color: tokens.subtle },
          }}
        >
          {sending ? <CircularProgress size={20} sx={{ color: 'inherit' }} /> : <SendHorizontal size={21} />}
        </IconButton>
      </Box>
    </Box>
  );
}
