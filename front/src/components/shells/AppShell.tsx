import { Box, Drawer, IconButton, useMediaQuery, useTheme } from '@mui/material';
import {
  Bot,
  Building2,
  ChartColumnBig,
  Columns3,
  Cpu,
  Mail,
  FolderKanban,
  FolderOpen,
  Gauge,
  GraduationCap,
  KeyRound,
  LayoutGrid,
  ListChecks,
  LogOut,
  Menu,
  Moon,
  SlidersHorizontal,
  Sun,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { type ReactNode, Suspense, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';

import { EzTechCredit } from '@/components/brand/EzTechCredit';
import { RollupLogo } from '@/components/brand/Logo';
import { useAuth } from '@/context/AuthContext';
import { useThemeMode } from '@/context/ThemeModeContext';
import { MyPasswordDialog } from '@/features/account/MyPasswordDialog';
import { useChatUnread } from '@/features/chat/queries';
import { navTarget, TOUR_BUTTON } from '@/features/tour/tour';
import { TourProvider, useTour } from '@/features/tour/TourContext';
import { ROLE_LABEL } from '@/lib/roles';
import type { Role } from '@/shared/api/client';
import { LoadingBlock } from '@/shared/ui/States';
import { tokens } from '@/theme/tokens';

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
}

const iconProps = { size: 18, strokeWidth: 2 } as const;

const NAV: Record<Role, { title: string; items: NavItem[] }[]> = {
  ADMIN: [
    {
      title: 'Operação',
      items: [
        {
          to: '/admin',
          label: 'Visão geral',
          icon: <LayoutGrid {...iconProps} />,
          end: true,
        },
        {
          to: '/admin/quadro',
          label: 'Quadro',
          icon: <Columns3 {...iconProps} />,
        },
        {
          to: '/admin/projetos',
          label: 'Projetos e sites',
          icon: <FolderKanban {...iconProps} />,
        },
        {
          to: '/admin/pmo',
          label: 'Painel PMO',
          icon: <ChartColumnBig {...iconProps} />,
        },
        {
          to: '/admin/docs',
          label: 'Docs auxiliares',
          icon: <FolderOpen {...iconProps} />,
        },
        {
          to: '/admin/chat',
          label: 'Chat com IA',
          icon: <Bot {...iconProps} />,
        },
      ],
    },
    {
      title: 'Administração',
      items: [
        {
          to: '/admin/usuarios',
          label: 'Usuários',
          icon: <Users {...iconProps} />,
        },
        {
          to: '/admin/parceiros',
          label: 'Executores',
          icon: <Building2 {...iconProps} />,
        },
        {
          to: '/admin/financeiro',
          label: 'Financeiro',
          icon: <Wallet {...iconProps} />,
        },
        {
          to: '/admin/ia',
          label: 'Gestão de IA',
          icon: <Cpu {...iconProps} />,
        },
        {
          to: '/admin/email',
          label: 'Controle de e-mail',
          icon: <Mail {...iconProps} />,
        },
        {
          to: '/admin/cadastros',
          label: 'Cadastros',
          icon: <SlidersHorizontal {...iconProps} />,
        },
      ],
    },
  ],
  PARTNER: [
    {
      title: 'Trabalho',
      items: [
        {
          to: '/parceiro',
          label: 'Minhas atividades',
          icon: <ListChecks {...iconProps} />,
          end: true,
        },
        {
          to: '/parceiro/painel',
          label: 'Meu painel',
          icon: <Gauge {...iconProps} />,
        },
        {
          to: '/parceiro/docs',
          label: 'Docs auxiliares',
          icon: <FolderOpen {...iconProps} />,
        },
        {
          to: '/parceiro/chat',
          label: 'Chat com IA',
          icon: <Bot {...iconProps} />,
        },
      ],
    },
  ],
  PMO: [],
};
// The PMO reads the admin pages under /pmo, all but Financeiro and Gestão de IA (no money for the
// PMO) and the Rollup Bot (admins and executors only).
const NOT_FOR_PMO = ['/admin/financeiro', '/admin/ia', '/admin/email', '/admin/chat'];
NAV.PMO = NAV.ADMIN.map((group) => ({
  title: group.title === 'Administração' ? 'Consulta' : group.title,
  items: group.items.filter((item) => !NOT_FOR_PMO.includes(item.to)).map((item) => ({ ...item, to: item.to.replace(/^\/admin/, '/pmo') })),
}));

const SUPER_ADMIN_ONLY = ['/admin/ia', '/admin/email'];

const isChat = (to: string) => to.endsWith('/chat');

export function SideNav({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const tour = useTour();
  // A new answer not seen yet: a mark on "Chat com IA" (checked every minute).
  const unread = useChatUnread(user?.role === 'ADMIN' || user?.role === 'PARTNER');
  const unseen = unread.data?.count ?? 0;
  // The chat leaves the menu of whoever Gestão de IA left without it (never the superadmin). Shown only
  // after the first answer, so it never blinks in and out.
  const chatOn = user?.superAdmin || (!unread.isPending && unread.data?.enabled !== false);
  if (!user) return null;
  // Gestão de IA and Controle de e-mail are the superadmin's alone.
  const visible = (to: string) => (user.superAdmin || !SUPER_ADMIN_ONLY.includes(to)) && (chatOn || !isChat(to));
  const groups = NAV[user.role].map((g) => ({ ...g, items: g.items.filter((item) => visible(item.to)) }));

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        background: tokens.navy,
        color: tokens.navText,
      }}
    >
      <Box sx={{ px: 2.75, pt: 3, pb: 3.5 }}>
        <RollupLogo size={26} />
      </Box>
      <Box component="nav" aria-label="Navegação principal" data-tour="nav-menu" sx={{ flex: 1, overflowY: 'auto', px: 1.5 }}>
        {groups.map((group) => (
          <Box key={group.title} sx={{ mb: 2.5 }}>
            <Box
              sx={{
                px: 1.5,
                mb: 0.75,
                fontFamily: tokens.fontDisplay,
                fontSize: 10.5,
                fontWeight: 700,
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                color: '#6F87A3',
              }}
            >
              {group.title}
            </Box>
            {group.items.map((item) => (
              <Box key={item.to} component={NavLink} to={item.to} end={item.end} onClick={onNavigate} data-tour={navTarget(item.to)} sx={NAV_ITEM}>
                {item.icon}
                {item.label}
                {isChat(item.to) && unseen > 0 && (
                  <Box
                    component="span"
                    aria-label={unseen === 1 ? '1 conversa com resposta nova' : `${unseen} conversas com resposta nova`}
                    sx={{
                      ml: 'auto',
                      minWidth: 20,
                      height: 20,
                      px: 0.75,
                      borderRadius: '10px',
                      background: tokens.accent,
                      color: tokens.accentInk,
                      fontSize: 11.5,
                      fontWeight: 800,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {unseen}
                  </Box>
                )}
              </Box>
            ))}
          </Box>
        ))}
      </Box>
      {/* Always at hand: runs the guided tour again. */}
      <Box sx={{ px: 1.5, pb: 1.5 }}>
        <Box
          component="button"
          type="button"
          data-tour={TOUR_BUTTON}
          onClick={() => {
            onNavigate?.();
            tour?.openReplay();
          }}
          sx={{ ...NAV_ITEM, width: '100%', border: 0, background: 'none', cursor: 'pointer', textAlign: 'left' }}
        >
          <GraduationCap {...iconProps} />
          Ver tutorial
        </Box>
      </Box>
      <Box
        sx={{
          borderTop: `1px solid ${tokens.navyLine}`,
          p: 2,
          display: 'flex',
          alignItems: 'center',
          gap: 1.25,
        }}
      >
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Box
            sx={{
              color: '#FFFFFF',
              fontSize: 13,
              fontWeight: 600,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {user.name}
          </Box>
          <Box
            sx={{
              fontSize: 12,
              color: '#8FA3BA',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {user.partner ? user.partner.name : user.superAdmin ? 'Superadmin' : ROLE_LABEL[user.role]}
          </Box>
        </Box>
        <ThemeToggle />
        <IconButton aria-label="Minha senha" title="Minha senha" onClick={() => setPasswordOpen(true)} sx={FOOTER_BUTTON}>
          <KeyRound size={18} />
        </IconButton>
        <IconButton
          aria-label="Sair"
          title="Sair"
          onClick={async () => {
            await logout();
            navigate('/entrar', { replace: true });
          }}
          sx={{
            color: '#8FA3BA',
            '&:hover': {
              color: '#FFFFFF',
              background: 'rgba(255,255,255,.06)',
            },
          }}
        >
          <LogOut size={18} />
        </IconButton>
      </Box>
      <EzTechCredit logoHeight={36} sx={{ justifyContent: 'center', borderTop: `1px solid ${tokens.navyLine}`, px: 2, py: 1.5 }} />
      <MyPasswordDialog open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </Box>
  );
}

/** A menu item (also the "Ver tutorial" button). */
const NAV_ITEM = {
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  gap: 1.5,
  height: 40,
  px: 1.5,
  borderRadius: `${tokens.radiusSm}px`,
  fontFamily: tokens.fontDisplay,
  fontSize: 14,
  fontWeight: 600,
  color: tokens.navText,
  transition: 'background-color .15s, color .15s',
  '&:hover': {
    background: 'rgba(255,255,255,.05)',
    color: '#FFFFFF',
  },
  '&.active': {
    background: tokens.navActiveBg,
    color: '#FFFFFF',
  },
  // Active marker: a slanted lime bar, echoing the bars of the symbol.
  '&.active::before': {
    content: '""',
    position: 'absolute',
    left: -6,
    top: 10,
    bottom: 10,
    width: 4,
    borderRadius: 1,
    background: tokens.accent,
    transform: 'skewX(-14deg)',
  },
  '&.active svg': { color: tokens.accent },
  '&:focus-visible': {
    outline: `2px solid ${tokens.accent}`,
    outlineOffset: 2,
  },
} as const;

const FOOTER_BUTTON = { color: '#8FA3BA', '&:hover': { color: '#FFFFFF', background: 'rgba(255,255,255,.06)' } };

/** Light/dark switch (kept per browser). The sidebar is navy in both themes. */
function ThemeToggle() {
  const { mode, toggle } = useThemeMode();
  const label = mode === 'dark' ? 'Usar tema claro' : 'Usar tema escuro';
  return (
    <IconButton aria-label={label} title={label} onClick={toggle} sx={{ color: '#8FA3BA', '&:hover': { color: '#FFFFFF', background: 'rgba(255,255,255,.06)' } }}>
      {mode === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
    </IconButton>
  );
}

/** Authenticated layout: navy sidebar on desktop, top bar + drawer on phones. */
export default function AppShell() {
  return (
    <TourProvider>
      <Shell />
    </TourProvider>
  );
}

/** On phones the menu is hidden in the drawer: "Ver tutorial" also sits in the top bar. */
function TourIconButton() {
  const tour = useTour();
  return (
    <IconButton aria-label="Ver tutorial" title="Ver tutorial" data-tour={TOUR_BUTTON} onClick={() => tour?.openReplay()} sx={{ color: '#FFFFFF' }}>
      <GraduationCap size={21} />
    </IconButton>
  );
}

function Shell() {
  const theme = useTheme();
  const mobile = useMediaQuery(theme.breakpoints.down('md'));
  const [open, setOpen] = useState(false);
  const { pathname, search } = useLocation();
  // The Kanban board and the PMO sheet's Painel (as wide as in Excel) use the whole width.
  const page = pathname.replace(/^\/(admin|pmo)(?=\/)/, '');
  const wide = page === '/quadro' || (page === '/pmo' && new URLSearchParams(search).get('aba') === 'excel');

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', background: tokens.canvas }}>
      {mobile ? (
        <>
          <Box
            component="header"
            sx={{
              position: 'fixed',
              inset: '0 0 auto 0',
              height: tokens.headerHeight,
              zIndex: 10,
              background: tokens.navy,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              px: 2,
            }}
          >
            <RollupLogo size={22} />
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <TourIconButton />
              <IconButton aria-label="Abrir menu" onClick={() => setOpen(true)} sx={{ color: '#FFFFFF' }}>
                <Menu size={22} />
              </IconButton>
            </Box>
          </Box>
          <Drawer
            open={open}
            onClose={() => setOpen(false)}
            PaperProps={{
              sx: { width: 272, background: tokens.navy, border: 0 },
            }}
          >
            <Box sx={{ position: 'relative', height: '100%' }}>
              <IconButton
                aria-label="Fechar menu"
                onClick={() => setOpen(false)}
                sx={{
                  position: 'absolute',
                  top: 18,
                  right: 10,
                  color: '#8FA3BA',
                  zIndex: 1,
                }}
              >
                <X size={20} />
              </IconButton>
              <SideNav onNavigate={() => setOpen(false)} />
            </Box>
          </Drawer>
        </>
      ) : (
        <Box
          component="aside"
          sx={{
            width: tokens.sidebarWidth,
            flexShrink: 0,
            position: 'sticky',
            top: 0,
            height: '100vh',
          }}
        >
          <SideNav />
        </Box>
      )}
      <Box
        component="main"
        sx={{
          flex: 1,
          minWidth: 0,
          px: { xs: 2, sm: 3, lg: 5 },
          pt: { xs: `${tokens.headerHeight + 20}px`, md: 4.5 },
          pb: 6,
        }}
      >
        {/* Wide pages use the whole width; the others keep a readable measure. */}
        <Box sx={{ maxWidth: wide ? 'none' : 1320, mx: 'auto' }}>
          <Suspense fallback={<LoadingBlock />}>
            <Outlet />
          </Suspense>
        </Box>
      </Box>
    </Box>
  );
}
