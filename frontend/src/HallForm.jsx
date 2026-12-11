import { useState } from 'react'
import './HallForm.css'

export default function HallForm({ hall, hasScreenings, onSave, onClose, busy }) {
  const initialRows = hall?.row_count || 5
  const initialWidth = hall?.row_count ? hall.seat_count / hall.row_count : 8
  const [name, setName] = useState(hall?.name || '')
  const [rows, setRows] = useState(String(initialRows))
  const [width, setWidth] = useState(String(initialWidth))
  const [error, setError] = useState('')
  const rowCount = Number(rows)
  const seatCount = Number(width)
  const validGrid = [rowCount, seatCount].every((n) => Number.isInteger(n) && n >= 1 && n <= 100)
  const gridLocked = Boolean(hall && hasScreenings)
  const gridChanged = !hall || rowCount !== initialRows || seatCount !== initialWidth
  // API returns totals rather than individual seat coordinates. Preview is a proposed grid.
  const showPreview = validGrid && (!hall || gridChanged)

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setError('')
    if (!name.trim()) return setError('Укажи название зала.')
    if (!gridLocked && gridChanged && !validGrid) {
      return setError('Число рядов и мест в ряду — целое число от 1 до 100.')
    }
    try {
      const message = await onSave({
        id: hall?.id,
        name: name.trim(),
        rows: rowCount,
        seatsPerRow: seatCount,
        gridChanged: !gridLocked && gridChanged,
      })
      if (message) setError(message)
    } catch {
      setError('Не удалось сохранить зал. Проверь соединение и повтори попытку.')
    }
  }

  return (
    <form className="admin-form" onSubmit={submit}>
      <label>
        Название зала
        <input name="name" value={name} onChange={(e) => setName(e.target.value)}
          maxLength={100} required autoFocus disabled={busy} />
      </label>
      {gridLocked ? (
        <div className="hall-summary">
          <strong>Рядов: {hall.row_count} · Всего мест: {hall.seat_count}</strong>
          <p>У зала есть сеансы, в том числе могут быть прошедшие. Можно изменить название. Изменение схемы мест и удаление такого зала недоступны.</p>
        </div>
      ) : (
        <>
          <div className="admin-form-row">
            <label>Рядов
              <input name="rows" type="number" min="1" max="100" step="1" required
                value={rows} onChange={(e) => setRows(e.target.value)} disabled={busy} />
            </label>
            <label>Мест в ряду
              <input name="seatsPerRow" type="number" min="1" max="100" step="1" required
                value={width} onChange={(e) => setWidth(e.target.value)} disabled={busy} />
            </label>
          </div>
          {hall && <p className="muted admin-hint">Сохранено: {hall.row_count} рядов, {hall.seat_count} мест. При изменении размеров будет создана прямоугольная схема.</p>}
          {showPreview && (
            <section className="hall-preview" aria-label="Предпросмотр схемы зала">
              <div className="hall-preview-heading">
                <strong>Схема после сохранения</strong>
                <span aria-live="polite">Всего мест: {rowCount * seatCount}</span>
              </div>
              <div className="hall-preview-scroll" tabIndex={0} role="region" aria-label="Схема мест с прокруткой">
                <div className="hall-preview-grid" style={{ '--hall-columns': Math.min(seatCount, 20) }} aria-hidden="true">
                  <div className="hall-screen">ЭКРАН</div>
                  {Array.from({ length: Math.min(rowCount, 12) }, (_, row) => (
                    <div className="hall-preview-row" key={row}>
                      <span className="hall-row-number">{row + 1}</span>
                      {Array.from({ length: Math.min(seatCount, 20) }, (_, seat) => (
                        <span className="hall-preview-seat" key={seat}>{seat + 1}</span>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
              {(rowCount > 12 || seatCount > 20) && <p className="muted admin-hint">Показан фрагмент: до 12 рядов и 20 мест в ряду. Сохранится вся схема — {rowCount} × {seatCount}.</p>}
            </section>
          )}
        </>
      )}
      {error && <p className="admin-error" role="alert">{error}</p>}
      <div className="admin-actions">
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? 'Сохранение…' : hall ? 'Сохранить' : 'Добавить зал'}
        </button>
        <button type="button" className="button button-outline" onClick={onClose} disabled={busy}>Отмена</button>
      </div>
    </form>
  )
}
