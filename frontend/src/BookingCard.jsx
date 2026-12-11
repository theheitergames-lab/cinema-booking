import { useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'

const STATUS_LABELS = {
  active: 'Бронь оформлена',
  cancel_requested: 'Ожидает отмены',
  cancelled: 'Бронь отменена',
  completed: 'Завершена',
}

function formatStart(value) {
  return new Date(value).toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export default function BookingCard({ booking, group, onRequestCancellation }) {
  const [showTicket, setShowTicket] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const canCancel =
    group === 'upcoming' &&
    booking.status === 'active' &&
    typeof onRequestCancellation === 'function'

  const isPastActive =
    group === 'past' && ['active', 'cancel_requested'].includes(booking.status)

  const displayStatus = isPastActive ? 'past' : booking.status

  const statusLabel = isPastActive
    ? 'Сеанс завершён'
    : STATUS_LABELS[booking.status] ||
      booking.statusLabel ||
      'Статус неизвестен'

  async function requestCancellation() {
    if (busy) return

    setBusy(true)
    setError('')

    try {
      await onRequestCancellation(booking.id)
      setConfirming(false)
    } catch (error) {
      setError(error.message || 'Не удалось отправить запрос на отмену. Попробуй ещё раз.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="account-booking">
      <div className="account-booking-top">
        <span className="account-label">Бронь №{booking.id}</span>

        <span
          className={`account-status account-status-${displayStatus}`}
        >
          {statusLabel}
        </span>
      </div>

      <h3>{booking.movieTitle}</h3>

      {Number.isFinite(booking.totalPrice) && (
        <p>
          Стоимость билетов:{' '}
          <strong>
            {booking.totalPrice.toLocaleString('ru-RU')} ₽
          </strong>
        </p>
      )}

      <p>
        <time dateTime={booking.startsAt}>
          {formatStart(booking.startsAt)}
        </time>
        {' · '}
        {booking.hallName}
      </p>

      <p className="muted">
        {booking.seats
          .map((seat) => `Ряд ${seat.row}, место ${seat.number}`)
          .join(' · ')}
      </p>

      {group !== 'cancelled' && (
        <p className="muted">
          {group === 'upcoming'
            ? 'Сеанс предстоит.'
            : group === 'ongoing'
              ? 'Сеанс идёт сейчас.'
              : 'Сеанс завершён.'}
        </p>
      )}

      {booking.status === 'cancel_requested' && (
        <p className="muted">
          {group === 'upcoming'
            ? 'Запрос на отмену отправлен администратору. До подтверждения отмены места остаются за тобой.'
            : 'Администратор не подтвердил отмену до начала сеанса. Бронь осталась действующей; после сеанса её завершит администратор.'}
        </p>
      )}

      {booking.ticketCode && (
        <div className="account-ticket">
          <button
            type="button"
            className="button button-outline"
            aria-expanded={showTicket}
            aria-controls={`ticket-${booking.id}`}
            onClick={() => setShowTicket((value) => !value)}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="6" height="6" />
              <rect x="15" y="3" width="6" height="6" />
              <rect x="3" y="15" width="6" height="6" />
              <path d="M15 15h3v3h3v3h-6v-3M21 12v3M12 3v9H3" />
            </svg>

            {showTicket ? 'Скрыть QR-код' : 'Показать QR-код'}
          </button>

          {showTicket && (
            <div
              id={`ticket-${booking.id}`}
              className="account-ticket-details"
            >
              <p>
                <strong>Код бронирования №{booking.id}</strong>
              </p>

              {booking.status === 'cancelled' ? (
                <p className="muted">
                  Бронь отменена. Код сохранён для истории.
                </p>
              ) : group === 'past' ? (
                <p className="muted">
                  Архивное бронирование.
                </p>
              ) : (
                <p className="muted">
                  Покажите код сотруднику кинотеатра.
                </p>
              )}

              <div className="account-ticket-qr">
                <QRCodeSVG
                  value={booking.ticketCode}
                  size={208}
                  level="M"
                  marginSize={4}
                  title={`Код бронирования №${booking.id}`}
                />
              </div>

              <code className="account-ticket-code">
                {booking.ticketCode}
              </code>
            </div>
          )}
        </div>
      )}

      {group === 'upcoming' &&
        booking.status === 'active' &&
        typeof onRequestCancellation !== 'function' && (
          <div className="account-cancel">
            <button
              type="button"
              className="button button-outline"
              disabled
              aria-describedby={`cancel-unavailable-${booking.id}`}
            >
              Запросить отмену
            </button>

            <p
              id={`cancel-unavailable-${booking.id}`}
              className="muted"
            >
              Запрос отмены временно недоступен.
            </p>
          </div>
        )}

      {canCancel && (
        confirming ? (
          <div className="account-cancel">
            <p>Отправить запрос на отмену брони №{booking.id}? Места освободятся только после подтверждения администратором.</p>

            <div className="account-actions">
              <button
                type="button"
                className="button button-outline"
                disabled={busy}
                onClick={() => {
                  setConfirming(false)
                  setError('')
                }}
              >
                Оставить бронь
              </button>

              <button
                type="button"
                className="button button-primary"
                disabled={busy}
                onClick={requestCancellation}
              >
                {busy ? 'Отправляем…' : 'Запросить отмену'}
              </button>
            </div>

            {error && <p role="alert">{error}</p>}
          </div>
        ) : (
          <button
            type="button"
            className="button button-outline account-cancel-button"
            onClick={() => setConfirming(true)}
          >
            Отменить бронь
          </button>
        )
      )}
    </article>
  )
}

