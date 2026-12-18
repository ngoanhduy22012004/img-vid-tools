'use client'
import { styled, alpha, Box, Typography, Popper, Paper, MenuList, MenuItem } from '@mui/material'
import NextLink from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useState, useRef, useEffect } from 'react'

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

const Tabs = styled(Box)({ display: 'flex', gap: 4, alignItems: 'center' })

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

const DropdownButton = styled('button', {
  shouldForwardProp: (p) => p !== 'active',
})<{ active?: boolean }>(({ theme, active }) => ({
  padding: '8px 18px',
  borderRadius: theme.shape.borderRadius,
  fontSize: 14,
  fontWeight: active ? 600 : 500,
  color: active ? theme.palette.primary.main : theme.palette.text.secondary,
  background: active ? theme.palette.primary.light : 'transparent',
  border: 'none',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  transition: 'background 0.2s, color 0.2s',
  '&:hover': {
    background: theme.palette.primary.light,
    color: theme.palette.primary.main,
  },
}))

const toolItems = [
  { href: '/crop', label: 'Crop Image', icon: '✂️' },
  { href: '/convert', label: 'Convert Images', icon: '🔄' },
  { href: '/compress-image', label: 'Compress Images', icon: '🗜️' },
  { href: '/edit-video', label: 'Edit Video', icon: '🎬' },
  { href: '/data-import', label: 'Data Import', icon: '📥' },
  { href: '/crawl-to-excel', label: 'Crawl to Excel', icon: '🕷️' },
]

export default function Navbar() {
  const router = useRouter()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const anchorRef = useRef<HTMLButtonElement>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null)

  const toolActive = toolItems.some((t) => pathname.startsWith(t.href))

  const handleMouseEnter = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    setOpen(true)
  }

  const handleMouseLeave = () => {
    closeTimer.current = setTimeout(() => setOpen(false), 120)
  }

  useEffect(() => {
    setAnchorEl(anchorRef.current)
  }, [])

  return (
    <Nav>
      <Brand onClick={() => router.push('/')} sx={{ cursor: 'pointer' }}>
        <span style={{ fontSize: 22 }}>🖼</span>
        <Typography sx={{ fontWeight: 700, fontSize: 18, color: 'primary.main', letterSpacing: '-0.3px' }}>
          Image Tools
        </Typography>
      </Brand>
      <Tabs>
        <Tab href="/" active={pathname === '/'}>
          Home
        </Tab>

        <DropdownButton
          ref={anchorRef}
          active={toolActive}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
        >
          Tools
          <span style={{ fontSize: 10, marginTop: 1 }}>{open ? '▲' : '▼'}</span>
        </DropdownButton>

        <Popper open={open} anchorEl={anchorEl} placement="bottom-start" style={{ zIndex: 200 }}>
          <Paper
            elevation={4}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
            sx={{ mt: 0.5, minWidth: 200, borderRadius: 2, overflow: 'hidden' }}
          >
            <MenuList disablePadding>
              {toolItems.map((item) => (
                <MenuItem
                  key={item.href}
                  component={NextLink}
                  href={item.href}
                  selected={pathname === item.href || pathname.startsWith(item.href)}
                  onClick={() => setOpen(false)}
                  sx={{ gap: 1.5, fontSize: 14, py: 1.2 }}
                >
                  <span>{item.icon}</span>
                  {item.label}
                </MenuItem>
              ))}
            </MenuList>
          </Paper>
        </Popper>
      </Tabs>
    </Nav>
  )
}
