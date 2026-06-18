'use client'
import NextLink from 'next/link'
import { usePathname } from 'next/navigation'
import { styled, alpha } from '@mui/material'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'

const Nav = styled(Box)(({ theme }) => ({
  position: 'sticky',
  top: 0,
  zIndex: 100,
  display: 'flex',
  alignItems: 'center',
  gap: 32,
  padding: '0 40px',
  height: 64,
  background: theme.palette.background.paper,
  boxShadow: `0 1px 0 ${theme.palette.divider}, 0 2px 12px ${alpha(theme.palette.primary.main, 0.08)}`,
}))

const Brand = styled(Box)({
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  marginRight: 16,
})

const Tabs = styled(Box)({ display: 'flex', gap: 4 })

const Tab = styled(NextLink, {
  shouldForwardProp: (p) => p !== 'active',
})<{ active?: boolean }>(({ theme, active }) => ({
  padding: '8px 18px',
  borderRadius: theme.shape.borderRadius,
  fontSize: 14,
  fontWeight: active ? 600 : 500,
  color: active ? theme.palette.primary.main : theme.palette.text.secondary,
  background: active ? theme.palette.primary.light : 'transparent',
  textDecoration: 'none',
  transition: 'background 0.2s, color 0.2s',
  '&:hover': {
    background: theme.palette.primary.light,
    color: theme.palette.primary.main,
  },
}))

const tabs = [
  { href: '/', label: 'Home' },
  { href: '/crop', label: 'Crop Image' },
  { href: '/convert', label: 'Convert Images' },
  { href: '/compress-image', label: 'Compress Images' },
  { href: '/edit-video', label: 'Edit Video' },
  { href: '/data-import', label: 'Data Import' },
]

export default function Navbar() {
  const pathname = usePathname()
  return (
    <Nav>
      <Brand>
        <span style={{ fontSize: 22 }}>🖼</span>
        <Typography sx={{ fontWeight: 700, fontSize: 18, color: 'primary.main', letterSpacing: '-0.3px' }}>
          Image Tools
        </Typography>
      </Brand>
      <Tabs>
        {tabs.map((t) => (
          <Tab key={t.href} href={t.href} active={pathname === t.href || (t.href !== '/' && pathname.startsWith(t.href))}>
            {t.label}
          </Tab>
        ))}
      </Tabs>
    </Nav>
  )
}
