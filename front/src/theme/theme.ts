import { createTheme } from '@mui/material/styles';

import { tokens } from './tokens';

declare module '@mui/material/Button' {
  interface ButtonPropsVariantOverrides {
    /** Lime brand action (main action of the screen). Dark ink for contrast. */
    cta: true;
    /** White outlined secondary action. */
    outline: true;
    /** Destructive action: red text on white. */
    danger: true;
    /** Blue text-only action. */
    link: true;
  }
}

// Fonts (Manrope + Inter, variable) are bundled via @fontsource-variable imports in main.tsx.

const baseline = `
html { -webkit-text-size-adjust: 100%; }
body { background-color: ${tokens.canvas}; color: ${tokens.ink}; -webkit-font-smoothing: antialiased; }
a { color: inherit; text-decoration: none; }
a:focus-visible, button:focus-visible, [role="button"]:focus-visible { outline: 2px solid ${tokens.primary}; outline-offset: 3px; }
img { max-width: 100%; }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; } }
`;

/** Breakpoint "sm" = 700px, the mobile cut used by the design. */
export const theme = createTheme({
  breakpoints: { values: { xs: 0, sm: 700, md: 960, lg: 1200, xl: 1536 } },
  palette: {
    primary: {
      main: tokens.primary,
      dark: tokens.primaryDark,
      contrastText: '#FFFFFF',
    },
    secondary: { main: tokens.accent, contrastText: tokens.accentInk },
    error: { main: tokens.danger },
    success: { main: tokens.green },
    warning: { main: '#A07606' },
    text: { primary: tokens.ink, secondary: tokens.muted },
    background: { default: tokens.canvas, paper: '#FFFFFF' },
    divider: tokens.line,
  },
  shape: { borderRadius: tokens.radiusSm },
  typography: {
    fontFamily: tokens.fontText,
    fontSize: 13,
    htmlFontSize: 16,
    fontWeightRegular: 400,
    fontWeightMedium: 500,
    fontWeightBold: 600,
    h1: {
      fontFamily: tokens.fontDisplay,
      fontSize: 28,
      lineHeight: 1.2,
      fontWeight: 800,
      letterSpacing: '-0.025em',
    },
    h2: {
      fontFamily: tokens.fontDisplay,
      fontSize: 18,
      lineHeight: 1.35,
      fontWeight: 700,
      letterSpacing: '-0.015em',
    },
    h3: {
      fontFamily: tokens.fontDisplay,
      fontSize: 15,
      lineHeight: 1.4,
      fontWeight: 700,
    },
    h4: { fontFamily: tokens.fontDisplay, fontSize: 13, fontWeight: 700 },
    body1: { fontSize: 14, lineHeight: 1.55 },
    body2: { fontSize: 13, lineHeight: 1.6 },
    caption: { fontSize: 12, lineHeight: 1.5 },
    overline: {
      fontFamily: tokens.fontDisplay,
      fontSize: 11,
      fontWeight: 700,
      letterSpacing: '0.1em',
      lineHeight: 1.5,
      textTransform: 'uppercase',
    },
    button: {
      fontFamily: tokens.fontDisplay,
      textTransform: 'none',
      fontWeight: 700,
    },
  },
  components: {
    MuiCssBaseline: { styleOverrides: baseline },
    MuiButtonBase: { defaultProps: { disableRipple: true } },
    MuiButton: {
      defaultProps: { disableElevation: true, variant: 'outline' },
      styleOverrides: {
        root: ({ theme }) => ({
          height: 38,
          padding: '0 14px',
          gap: 8,
          borderRadius: tokens.radiusSm,
          fontSize: 13,
          lineHeight: 1,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          border: '1px solid transparent',
          minWidth: 0,
          '& .MuiButton-startIcon, & .MuiButton-endIcon': { margin: 0 },
          '& svg': { width: 16, height: 16, strokeWidth: 2.25 },
          [theme.breakpoints.down('sm')]: { height: 42, fontSize: 13 },
          '&.Mui-disabled': { opacity: 0.55 },
        }),
        sizeSmall: { height: 32, fontSize: 12, padding: '0 10px' },
      },
      variants: [
        {
          props: { variant: 'cta' },
          style: {
            background: tokens.accent,
            borderColor: tokens.accentBorder,
            color: tokens.accentInk,
            '&:hover': { background: '#A9D93A' },
            '&.Mui-disabled': {
              background: tokens.accent,
              color: tokens.accentInk,
            },
          },
        },
        {
          props: { variant: 'outline' },
          style: {
            background: '#FFFFFF',
            borderColor: '#D5DCE6',
            color: tokens.ink,
            '&:hover': { background: tokens.soft, borderColor: '#C9D1DD' },
          },
        },
        {
          props: { variant: 'danger' },
          style: {
            background: '#FFFFFF',
            borderColor: '#E9CAC9',
            color: '#B92C2B',
            '&:hover': { background: '#FFF6F6' },
          },
        },
        {
          props: { variant: 'link' },
          style: {
            background: 'transparent',
            color: tokens.primary,
            padding: '0 6px',
            '&:hover': { background: '#EEF2FF' },
          },
        },
      ],
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: ({ theme }) => ({
          background: '#FFFFFF',
          borderRadius: tokens.radiusSm,
          fontSize: 14,
          color: tokens.inputText,
          '& .MuiOutlinedInput-notchedOutline': {
            borderColor: tokens.inputBorder,
          },
          '&:hover .MuiOutlinedInput-notchedOutline': {
            borderColor: '#BFC8D6',
          },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
            borderColor: tokens.primary,
            borderWidth: 1,
          },
          '&.Mui-focused': { boxShadow: `0 0 0 3px rgba(41,91,255,.14)` },
          '&.Mui-error .MuiOutlinedInput-notchedOutline': {
            borderColor: tokens.danger,
          },
          '&.Mui-readOnly, &.Mui-disabled': {
            background: '#F7F8FA',
            color: '#667285',
          },
          [theme.breakpoints.down('sm')]: { fontSize: 16 },
        }),
        input: ({ theme }) => ({
          height: 40,
          boxSizing: 'border-box',
          padding: '10px 12px',
          [theme.breakpoints.down('sm')]: { height: 44 },
        }),
        multiline: { padding: '10px 12px', lineHeight: 1.7 },
        inputMultiline: { height: 'auto !important', padding: 0 },
      },
    },
    MuiSelect: {
      styleOverrides: {
        select: { display: 'flex', alignItems: 'center', minHeight: 'unset' },
      },
    },
    MuiFormHelperText: {
      styleOverrides: {
        root: {
          margin: '6px 0 0',
          fontSize: 12,
          color: '#8B93A0',
          '&.Mui-error': { color: '#B92C2B' },
        },
      },
    },
    MuiCheckbox: { defaultProps: { color: 'primary', size: 'small' } },
    MuiMenuItem: { styleOverrides: { root: { fontSize: 14, minHeight: 36 } } },
    MuiTableCell: {
      styleOverrides: {
        head: {
          background: '#F8FAFC',
          fontFamily: tokens.fontDisplay,
          fontSize: 11,
          fontWeight: 700,
          letterSpacing: '0.04em',
          textTransform: 'uppercase',
          color: tokens.tableHead,
          whiteSpace: 'nowrap',
          padding: '12px 16px',
          borderBottom: `1px solid ${tokens.line}`,
        },
        body: {
          padding: '12px 16px',
          fontSize: 13,
          color: tokens.tableText,
          borderBottom: `1px solid ${tokens.lineSoft}`,
          fontVariantNumeric: 'tabular-nums',
        },
      },
    },
    MuiTableRow: {
      styleOverrides: { root: { '&:last-child td': { borderBottom: 0 } } },
    },
    MuiDialog: {
      styleOverrides: {
        // The dialog container receives programmatic focus; inner controls keep their focus ring.
        container: { outline: 'none' },
        paper: {
          outline: 'none',
          borderRadius: tokens.radius,
          border: '1px solid #D9DEE7',
          boxShadow: '0 12px 50px rgba(20,33,54,.12)',
          margin: 16,
          width: 'calc(100% - 32px)',
        },
      },
    },
    MuiBackdrop: {
      styleOverrides: {
        root: {
          '&:not(.MuiBackdrop-invisible)': { background: 'rgba(23,32,48,.24)' },
        },
      },
    },
    MuiTabs: {
      styleOverrides: {
        root: { minHeight: 0, borderBottom: `1px solid ${tokens.line}` },
        indicator: { backgroundColor: tokens.primary, height: 2 },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          minHeight: 0,
          minWidth: 0,
          padding: '12px 0',
          marginRight: 24,
          fontFamily: tokens.fontDisplay,
          fontSize: 13,
          fontWeight: 600,
          color: tokens.muted,
          '&.Mui-selected': { color: tokens.primary },
        },
      },
    },
    MuiAlert: {
      styleOverrides: { root: { fontSize: 13, borderRadius: tokens.radiusSm } },
    },
    MuiSnackbar: {
      defaultProps: {
        anchorOrigin: { vertical: 'bottom', horizontal: 'center' },
      },
    },
    MuiLink: {
      defaultProps: { underline: 'hover' },
      styleOverrides: { root: { color: tokens.primary, fontWeight: 500 } },
    },
  },
});
