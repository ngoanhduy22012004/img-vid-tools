'use client'
import React, { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import TextField from '@mui/material/TextField'
import Button from '@mui/material/Button'
import Alert from '@mui/material/Alert'
import Divider from '@mui/material/Divider'
import CircularProgress from '@mui/material/CircularProgress'
import { styled } from '@mui/material'

const TOKEN_KEY = 'import_bearer_token'

const SettingsSchema = z.object({
  baseUrl: z.string().url('Must be a valid URL, e.g. https://api.example.com'),
  token: z.string().min(1, 'Token is required'),
})
type SettingsForm = z.infer<typeof SettingsSchema>

const Card = styled(Box)(({ theme }) => ({
  background: theme.palette.background.paper,
  borderRadius: theme.shape.borderRadius,
  border: `1px solid ${theme.palette.divider}`,
  padding: 28,
  maxWidth: 560,
}))

export default function SettingsPage() {
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [saveError, setSaveError] = useState('')

  const { register, handleSubmit, reset, formState: { errors } } = useForm<SettingsForm>({
    resolver: zodResolver(SettingsSchema),
    defaultValues: { baseUrl: '', token: '' },
  })

  useEffect(() => {
    const token = localStorage.getItem(TOKEN_KEY) ?? ''
    fetch('/api/config')
      .then(r => r.json())
      .then(d => reset({ baseUrl: d.baseUrl ?? '', token }))
      .catch(() => reset({ baseUrl: '', token }))
  }, [reset])

  const onSubmit = async (data: SettingsForm) => {
    setSaveStatus('saving')
    setSaveError('')
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: data.baseUrl }),
      })
      if (!res.ok) throw new Error('Failed to save base URL')
      localStorage.setItem(TOKEN_KEY, data.token)
      setSaveStatus('saved')
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unexpected error')
      setSaveStatus('error')
    }
  }

  return (
    <Box>
      <Typography variant="h5" sx={{ fontWeight: 700, mb: 0.5 }}>Settings</Typography>
      <Typography sx={{ color: 'text.secondary', fontSize: 14, mb: 3 }}>
        Configure the backend connection. The token is stored only in your browser.
      </Typography>

      <Card>
        <Box component="form" onSubmit={handleSubmit(onSubmit)}>
          <Typography sx={{ fontWeight: 600, mb: 2 }}>Backend Connection</Typography>

          <TextField
            label="Backend Base URL"
            placeholder="https://api.example.com"
            fullWidth
            size="small"
            sx={{ mb: 2 }}
            error={!!errors.baseUrl}
            helperText={errors.baseUrl?.message}
            {...register('baseUrl')}
          />

          <Divider sx={{ my: 2 }} />

          <TextField
            label="Bearer Token"
            placeholder="Paste your token here"
            fullWidth
            size="small"
            type="password"
            sx={{ mb: 0.5 }}
            error={!!errors.token}
            helperText={errors.token?.message ?? 'Stored in localStorage — never sent to this server.'}
            {...register('token')}
          />

          <Box sx={{ mt: 3, display: 'flex', gap: 2, alignItems: 'center' }}>
            <Button
              type="submit"
              variant="contained"
              disableElevation
              disabled={saveStatus === 'saving'}
              startIcon={saveStatus === 'saving' ? <CircularProgress size={14} color="inherit" /> : undefined}
            >
              Save Settings
            </Button>
            {saveStatus === 'saved' && (
              <Alert severity="success" sx={{ py: 0, px: 1.5 }}>Saved successfully</Alert>
            )}
            {saveStatus === 'error' && (
              <Alert severity="error" sx={{ py: 0, px: 1.5 }}>{saveError}</Alert>
            )}
          </Box>
        </Box>
      </Card>
    </Box>
  )
}
