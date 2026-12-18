'use client'
import { styled, alpha, Box, Typography } from '@mui/material'
import NextLink from 'next/link'
import Navbar from './components/Navbar'

const Main = styled(Box)({
  maxWidth: 960,
  margin: '0 auto',
  padding: '60px 24px 80px',
})

const Grid = styled(Box)({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
  gap: 24,
})

const Card = styled(NextLink)(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  padding: '36px 32px',
  background: theme.palette.background.paper,
  borderRadius: theme.shape.borderRadius,
  boxShadow: `0 4px 24px ${alpha(theme.palette.primary.main, 0.13)}`,
  border: '1.5px solid transparent',
  textDecoration: 'none',
  transition: 'border-color 0.2s, box-shadow 0.2s, transform 0.2s',
  '&:hover': {
    borderColor: theme.palette.primary.main,
    boxShadow: `0 8px 32px ${alpha(theme.palette.primary.main, 0.18)}`,
    transform: 'translateY(-3px)',
  },
}))

const tools = [
  {
    href: '/crop',
    icon: '✂️',
    title: 'Crop Image',
    description: 'Drag handles to resize the crop area visually or type exact pixel dimensions and position. Download instantly.',
  },
  {
    href: '/convert',
    icon: '🔄',
    title: 'Convert Images',
    description: 'Batch-convert multiple images to WebP, PNG, JPG, AVIF, BMP and more. Download all as a ZIP.',
  },
  {
    href: '/compress-image',
    icon: '🗜️',
    title: 'Compress Images',
    description: 'Reduce file size, resize by width, strip metadata, and export as WebP. Set a quality level or target a specific KB size.',
  },
  {
    href: '/edit-video',
    icon: '🎬',
    title: 'Edit Video',
    description: 'Trim, crop, compress, add overlays and captions, generate thumbnails, and export SEO metadata — all in the browser.',
  },
  {
    href: '/data-import',
    icon: '📥',
    title: 'Data Import',
    description: 'Import and manage entity data from spreadsheets or CSV files. Map columns, validate, and push records in bulk.',
  },
  {
    href: '/crawl-to-excel',
    icon: '🕷️',
    title: 'Crawl to Excel',
    description: 'Crawl a website (tables, text, links, images, JSON APIs) within robots.txt and site rules, preview the data, and export it to Excel.',
  },
]

export default function Home() {
  return (
    <>
      <Navbar />
      <Main>
        <Box sx={{ textAlign: 'center', mb: 7 }}>
          <Typography variant="h1" sx={{ fontSize: { xs: 36, md: 52 }, mb: 2 }}>
            Local Image Tools
          </Typography>
          <Typography sx={{ fontSize: 18, color: 'text.disabled', fontWeight: 400 }}>
            Fast, private, browser-based — no uploads to any server.
          </Typography>
        </Box>
        <Grid>
          {tools.map((t) => (
            <Card key={t.href} href={t.href}>
              <Box sx={{ fontSize: 40 }}>{t.icon}</Box>
              <Typography variant="h3" sx={{ fontSize: 22 }}>{t.title}</Typography>
              <Typography sx={{ fontSize: 14, color: 'text.disabled', lineHeight: 1.65, flex: 1 }}>
                {t.description}
              </Typography>
              <Typography sx={{ fontSize: 14, fontWeight: 600, color: 'primary.main', mt: 1 }}>
                Open tool →
              </Typography>
            </Card>
          ))}
        </Grid>
      </Main>
    </>
  )
}
