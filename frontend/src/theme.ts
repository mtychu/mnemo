import { createTheme } from '@mui/material/styles'

export function createMnemoTheme(mode: 'light' | 'dark') {
  const light = mode === 'light'
  return createTheme({
    palette: {
      mode,
      primary: {
        main: light ? '#25735d' : '#82bd9e',
        contrastText: light ? '#ffffff' : '#13231b',
      },
      success: {
        main: light ? '#347d5d' : '#70b88f',
      },
      error: {
        main: light ? '#a63f35' : '#f08e7f',
      },
      background: {
        default: light ? '#e8eee6' : '#121a17',
        paper: light ? '#f1f5ec' : '#1d2924',
      },
      text: {
        primary: light ? '#173a35' : '#eff4eb',
        secondary: light ? '#65796f' : '#93a69b',
      },
      divider: light ? '#c9d6c9' : '#384b41',
    },
    shape: {
      borderRadius: 6,
    },
    typography: {
      fontFamily: 'system-ui, "Segoe UI", Roboto, sans-serif',
      button: {
        textTransform: 'none',
        fontWeight: 500,
        letterSpacing: 0,
      },
    },
    components: {
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: { minHeight: 36, borderRadius: 6 },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: { borderRadius: 6 },
        },
      },
      MuiTextField: {
        defaultProps: { size: 'small' },
      },
      MuiSelect: {
        styleOverrides: {
          root: { minHeight: 40 },
        },
      },
      MuiDialog: {
        styleOverrides: {
          paper: { borderRadius: 8 },
        },
      },
      MuiMenu: {
        styleOverrides: {
          paper: { border: `1px solid ${light ? '#c9d6c9' : '#384b41'}` },
        },
      },
    },
  })
}
