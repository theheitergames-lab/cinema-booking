import { useEffect, useRef, useState } from 'react'
import { AUTH_TOKEN_KEY, AUTH_CHANGED_EVENT } from './AuthDialog'
import './ScreeningEditor.css'

export default function ScreeningEditor({ movie, screening, onClose, onSaved }) {
  const dialogRef = useRef(null)
  const savingRef = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const dialog = dialogRef.current
    dialog.showModal()
    return () => dialog.close()
  }, [])

  function close() {
    if (!savingRef.current) onClose()
  }

  async function save(event) {
    event.preventDefault()
    if (savingRef.current) return
    setError('')

    const form = new FormData(event.currentTarget)
    const startsAt = `${form.get('date')}T${form.get('time')}`
    const rawPrice = String(form.get('price') ?? '').trim()
    const price = Number(rawPrice)
    if (!Number.isFinite(Date.parse(startsAt)) || Date.parse(startsAt) <= Date.now()) {
      setError('Начало сеанса должно быть в будущем.')
      return
    }
    if (!rawPrice || !Number.isInteger(price) || price < 0 || price > 2147483647) {
      setError('Укажите целую цену от 0 до 2147483647 рублей.')
      return
    }

    const body = {}
    if (startsAt !== screening.starts_at.slice(0, 16)) body.starts_at = startsAt
    if (price !== screening.price) body.price = price
    if (Object.keys(body).length === 0) {
      onClose()
      return
    }

    const token = sessionStorage.getItem(AUTH_TOKEN_KEY)
    if (!token) {
      setError('Войдите в аккаунт администратора заново.')
      return
    }

    savingRef.current = true
    setBusy(true)
    try {
      const response = await fetch(`/api/admin/screenings/${screening.id}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })
      if (response.status === 401) {
        if (sessionStorage.getItem(AUTH_TOKEN_KEY) === token) {
          sessionStorage.removeItem(AUTH_TOKEN_KEY)
          window.dispatchEvent(new Event(AUTH_CHANGED_EVENT))
        }
        throw new Error('Время входа истекло. Войдите ещё раз.')
      }
      const data = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(
          typeof data?.detail === 'string'
            ? data.detail
            : response.status === 403
              ? 'Редактирование доступно только администратору.'
              : 'Не удалось сохранить сеанс. Проверьте поля и попробуйте ещё раз.'
        )
      }
      if (data?.id !== screening.id || typeof data?.starts_at !== 'string') {
        throw new Error('Не удалось прочитать подтверждение. Закройте форму и проверьте расписание.')
      }
      onSaved(data)
    } catch (error) {
      setError(error instanceof TypeError
        ? 'Связь прервалась. Закройте форму и проверьте расписание перед повторным сохранением.'
        : error.message)
    } finally {
      savingRef.current = false
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="screening-editor"
      aria-labelledby="screening-editor-title"
      onCancel={(event) => { event.preventDefault(); close() }}
    >
      <h2 id="screening-editor-title">Редактирование сеанса</h2>
      <p><strong>{movie.title}</strong></p>
      <p className="muted">Зал: {screening.hall_name}</p>
      <form onSubmit={save}>
        <fieldset disabled={busy}>
          <label>
            Дата
            <input name="date" type="date" required autoFocus
              defaultValue={screening.starts_at.slice(0, 10)} />
          </label>
          <label>
            Время
            <input name="time" type="time" required
              defaultValue={screening.starts_at.slice(11, 16)} />
          </label>
          <label>
            Цена одного места, ₽
            <input name="price" type="number" min="0" max="2147483647" step="1"
              required defaultValue={screening.price} />
          </label>
        </fieldset>
        <p className="muted">Новая цена применяется к новым бронированиям.</p>
        {error && <p role="alert">{error}</p>}
        <div className="screening-editor__actions">
          <button type="submit" className="button button-primary" disabled={busy}>
            {busy ? 'Сохраняем…' : 'Сохранить'}
          </button>
          <button type="button" className="button button-outline" disabled={busy} onClick={close}>
            Отмена
          </button>
        </div>
      </form>
    </dialog>
  )
}
