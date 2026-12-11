import { useEffect, useState } from 'react'
import './ScreeningPicker.css'

export default function ScreeningPicker({
  movieId,
  initialDate,
  onSelectScreening,
  refreshKey = 0,
  isAdmin = false,
  selectionDisabled = false,
}) {
  const [selectedDay, setSelectedDay] = useState(initialDate)
  const [result, setResult] = useState(null)

  const query = new URLSearchParams({
    movie_id: String(movieId),
    date: selectedDay || '',
  }).toString()

  useEffect(() => {
    if (!selectedDay) return

    const controller = new AbortController()

    async function loadScreenings() {
      try {
        const response = await fetch(`/api/screenings?${query}`, {
          signal: controller.signal,
        })

        if (!response.ok) {
          throw new Error(
            `Не удалось загрузить сеансы (${response.status}).`
          )
        }

        const data = await response.json()

        if (
          !Array.isArray(data) ||
          !data.every(
            (item) =>
              item != null &&
              item.id != null &&
              typeof item.starts_at === 'string' &&
              typeof item.hall_name === 'string' &&
              Number.isInteger(item.free_seats) && item.free_seats >= 0 &&
              Number.isInteger(item.total_seats) && item.total_seats >= item.free_seats
          )
        ) {
          throw new Error('Формат сеансов отличается от ожидаемого.')
        }

        if (!controller.signal.aborted) {
          setResult({ query, refreshKey, data })
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setResult({ query, refreshKey, error: error.message })
        }
      }
    }

    loadScreenings()

    return () => controller.abort()
  }, [query, selectedDay, refreshKey])

  const current = result?.query === query && result.refreshKey === refreshKey ? result : null

  return (
    <section className="demo-note movie-schedule">
      <label htmlFor="screening-date">Дата сеанса</label>

      <input
        id="screening-date"
        type="date"
        value={selectedDay || ''}
        onChange={(event) => setSelectedDay(event.target.value)}
      />

      <h3>Сеансы</h3>
      {isAdmin && <p className="muted">Выберите сеанс для редактирования.</p>}

      {!selectedDay ? (
        <p>Выбери дату.</p>
      ) : !current ? (
        <p>Загружаем расписание…</p>
      ) : current.error ? (
        <p role="alert">{current.error}</p>
      ) : current.data.length === 0 ? (
        <p>На этот день доступных сеансов нет.</p>
      ) : (
        <div className="screening-list">
          {current.data.map((item) => (
            <ScreeningButton
              key={`${query}:${refreshKey}:${item.id}`}
              screening={item}
              isAdmin={isAdmin}
              selectionDisabled={selectionDisabled}
              onSelect={onSelectScreening}
            />
          ))}
        </div>
      )}
    </section>
  )
}

function ScreeningButton({ screening, onSelect, isAdmin, selectionDisabled }) {
  const soldOut = screening.free_seats === 0
  const price = screening.price
  const priceLabel = Number.isFinite(price) && price >= 0
    ? `${price.toLocaleString('ru-RU')} ₽`
    : 'Цена не указана'
  const availabilityLabel = soldOut
    ? 'Мест нет'
    : `Свободно: ${screening.free_seats} из ${screening.total_seats}`

  return (
    <button
      type="button"
      className="screening-button screening-option"
      disabled={selectionDisabled || (soldOut && !isAdmin)}
      onClick={() => onSelect({
        ...screening,
        startsAt: screening.starts_at,
        hall: screening.hall_name,
      })}
    >
      <span className="screening-option__details">
        <strong>{screening.starts_at.slice(11, 16)}</strong>
        <span>{screening.hall_name}</span>
      </span>
      <span className="screening-option__details screening-option__summary">
        <strong>{priceLabel}</strong>
        <span aria-live="polite">{availabilityLabel}</span>
      </span>
    </button>
  )
}
