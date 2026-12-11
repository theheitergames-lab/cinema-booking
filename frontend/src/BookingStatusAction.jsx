import { useRef, useState } from 'react'

export default function BookingStatusAction({ booking, newStatus, busy, onConfirm }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const pending = useRef(false)
  const cancel = newStatus === 'cancelled'
  const label = cancel
    ? (booking.status === 'cancel_requested' ? 'Подтвердить отмену' : 'Отменить бронь')
    : 'Завершить бронь'

  async function submit() {
    if (pending.current || busy) return
    pending.current = true
    setSending(true)
    setError('')
    try {
      const message = await onConfirm(booking, newStatus)
      if (message) setError(message)
      else setOpen(false)
    } catch {
      setError('Не удалось сохранить статус. Попробуйте ещё раз.')
    } finally {
      pending.current = false
      setSending(false)
    }
  }

  if (!open) return <button type="button" className="button button-outline"
    disabled={busy} onClick={() => setOpen(true)}>{label}</button>

  return <div className="booking-status-confirm" role="group" aria-label="Подтверждение изменения брони">
    <p>{label} №{booking.id}?{cancel ? ' Места освободятся.' : ''}</p>
    <div className="booking-status-confirm-actions">
      <button type="button" className="button button-outline" disabled={busy || sending}
        onClick={() => { setOpen(false); setError('') }}>Назад</button>
      <button type="button" className="button button-primary" disabled={busy || sending}
        onClick={submit}>{sending ? 'Сохранение…' : label}</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </div>
}
