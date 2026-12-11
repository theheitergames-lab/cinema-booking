import { useEffect, useRef, useState } from 'react'
import { AUTH_TOKEN_KEY, AUTH_CHANGED_EVENT } from './AuthDialog'
import './ScreeningEditor.css'

export default function ScreeningEditor({ movie, screening, onClose, onSaved }) {
  const dialogRef = useRef(null)
  const savingRef = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [halls, setHalls] = useState([])
  const [hallsError, setHallsError] = useState('')
  const [hallId, setHallId] = useState(String(screening.hall_id))

  useEffect(() => {
    const dialog = dialogRef.current
    dialog.showModal()
    return () => dialog.close()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    async function loadHalls() {
      try {
        const response = await fetch('/api/admin/halls', {
          headers: { Authorization: `Bearer ${sessionStorage.getItem(AUTH_TOKEN_KEY) || ''}` },
          signal: controller.signal,
        })
        if (!response.ok) throw new Error('Не удалось загрузить залы. Время и цену можно изменить; для смены зала открой форму повторно.')
        const data = await response.json()
        if (!Array.isArray(data)) throw new Error('Не удалось прочитать список залов.')
        if (!controller.signal.aborted) setHalls(data)
      } catch (error) {
        if (!controller.signal.aborted) setHallsError(error.message)
      }
    }
    loadHalls()
    return () => controller.abort()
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
    if (Number(hallId) !== screening.hall_id) body.hall_id = Number(hallId)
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
          <label>Зал
            <select name="hall" value={hallId} onChange={(event) => setHallId(event.target.value)} disabled={!halls.length}>
              {!halls.length && <option value={screening.hall_id}>{screening.hall_name}</option>}
              {halls.map((hall) => <option key={hall.id} value={hall.id}>{hall.name}</option>)}
            </select>
          </label>
          {hallsError && <p role="alert">{hallsError}</p>}
          <p className="muted">Зал можно сменить, если нет действующих бронирований и пересечения расписания.</p>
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
