'use client'
import React from 'react'
import NextLink from 'next/link'
import { usePathname } from 'next/navigation'
import { styled, alpha } from '@mui/material'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import Navbar from '@/app/components/Navbar'

const SubNav = styled(Box)(({ theme }) => ({
  background: theme.palette.background.paper,
  borderBottom: `1px solid ${theme.palette.divider}`,
  display: 'flex',
  gap: 4,
  padding: '0 40px',
}))

const SubTab = styled(NextLink, {
  shouldForwardProp: (p) => p !== 'active',
})<{ active?: boolean }>(({ theme, active }) => ({
  padding: '10px 16px',
  fontSize: 13,
  fontWeight: active ? 600 : 500,
  color: active ? theme.palette.primary.main : theme.palette.text.secondary,
  borderBottom: `2px solid ${active ? theme.palette.primary.main : 'transparent'}`,
  textDecoration: 'none',
  transition: 'color 0.15s, border-color 0.15s',
  '&:hover': { color: theme.palette.primary.main },
}))

const subTabs = [
  { href: '/data-import/import',    label: 'Import' },
  { href: '/data-import/history',   label: 'History' },
  { href: '/data-import/entities',  label: 'Entities' },
  { href: '/data-import/settings',  label: 'Settings' },
]

export default function DataImportLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
      <Navbar />
      <SubNav>
        <Box sx={{ display: 'flex', alignItems: 'center', mr: 2, pr: 2, borderRight: '1px solid', borderColor: 'divider' }}>
          <Typography sx={{ fontSize: 13, fontWeight: 700, color: 'primary.main' }}>
            Data Import
          </Typography>
        </Box>
        {subTabs.map((t) => (
          <SubTab key={t.href} href={t.href} active={pathname === t.href || (pathname === '/data-import' && t.href === '/data-import/import')}>
            {t.label}
          </SubTab>
        ))}
      </SubNav>
      <Box sx={{ maxWidth: 1280, mx: 'auto', p: '32px 24px 60px' }}>
        {children}
      </Box>
    </Box>
  )
}
