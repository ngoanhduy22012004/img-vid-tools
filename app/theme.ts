import { createTheme } from '@mui/material'

const theme = createTheme({
  palette: {
    primary: {
      main: '#5B5CD6',
      light: '#F8F6FF',
      dark: '#4a4bb5',
      contrastText: '#ffffff',
    },
    background: {
      default: '#F5F7F9',
      paper: '#ffffff',
    },
    text: {
      primary: '#1D1D1F',
      secondary: '#313131',
      disabled: '#9E9E9E',
    },
    error: { main: '#FF4C51' },
    success: { main: '#56CA00' },
    warning: { main: '#FFB400' },
    divider: '#E0E0E0',
  },
  typography: {
    fontFamily: "'Inter', 'Open Sans', 'Roboto', sans-serif",
    h1: { fontWeight: 700, letterSpacing: '-1px' },
    h2: { fontWeight: 700, letterSpacing: '-0.5px' },
    h3: { fontWeight: 700, letterSpacing: '-0.3px' },
    button: { textTransform: 'none', fontWeight: 600 },
  },
  shape: { borderRadius: 10 },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { textTransform: 'none', fontWeight: 600 },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#5B5CD6' },
        },
      },
    },
  },
})

export default theme
