import { Box, Switch } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { api, errorMessage } from '@/shared/api/client';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import type { AdminNotifications, UserRow } from './types';

/** "Todas", "Desligadas" or the ones that are on. */
export function notificationSummary(n: AdminNotifications): string {
  const on = [n.deliveries && 'Entregas', n.dailyReport && 'Diário', n.weeklyReport && 'Semanal'].filter(Boolean);
  return on.length === 3 ? 'Todas' : on.length ? on.join(', ') : 'Desligadas';
}

/** Turns every notification of an admin on or off at once; one by one is in the edit form. */
export function NotificationSwitch({ user, disabled }: { user: UserRow; disabled?: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    mutationFn: (on: boolean) => api.patch<UserRow>(`/users/${user.id}`, { notifyDeliveries: on, notifyDailyReport: on, notifyWeeklyReport: on }),
    onSuccess: async (_, on) => {
      await qc.invalidateQueries({ queryKey: ['users'] });
      toast(`Notificações de ${user.name} ${on ? 'ligadas' : 'desligadas'}.`);
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  if (!user.notifications) return null;
  const summary = notificationSummary(user.notifications);
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      <Switch
        size="small"
        checked={summary !== 'Desligadas'}
        disabled={disabled || save.isPending}
        onChange={(e) => save.mutate(e.target.checked)}
        slotProps={{ input: { 'aria-label': `Notificações de ${user.name}` } }}
      />
      <Box component="span" sx={{ fontSize: 12, color: tokens.muted }}>
        {summary}
      </Box>
    </Box>
  );
}
