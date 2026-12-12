import { useEffect, useRef, useState } from 'react'
import { AUTH_TOKEN_KEY, AUTH_CHANGED_EVENT } from './AuthDialog'
import './AccountPage.css'
import BookingCard from './BookingCard'
import { getBookingGroup } from './bookingStatus'

const PAGE_SIZE = 5

const FILTERS = [
  { id: 'upcoming', label: 'Предстоящие' },
  { id: 'ongoing', label: 'Идут сейчас' },
  { id: 'past', label: 'Прошедшие' },
  { id: 'cancelled', label: 'Отменённые' },
]

export default function AccountPage({
  user,
  onGoToAfisha,
}) {
  const [filter, setFilter] = useState('upcoming')
  const [search, setSearch] = useState('')
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [serverBookings, setServerBookings] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [retry, setRetry] = useState(0)
  const [now, setNow] = useState(Date.now)
  const pendingCancellations = useRef(new Set())
  const mutationVersion = useRef(0)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const controller = new AbortController()

    let inFlight = false
    async function loadBookings(silent = false) {
      await Promise.resolve()
      if (controller.signal.aborted || inFlight || pendingCancellations.current.size) return
      inFlight = true
      const version = mutationVersion.current
      if (!silent) setLoading(true)
      setLoadError('')
      try {
        const token = sessionStorage.getItem(AUTH_TOKEN_KEY)

        if (!token) {
          throw new Error('Войдите в аккаунт для просмотра бронирований.')
        }

        const response = await fetch('/api/bookings', {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          signal: controller.signal,
        })

        if (response.status === 401) {
          throw new Error('Время входа истекло. Выйдите и войдите снова.')
        }

        if (!response.ok) {
          throw new Error('Не удалось загрузить бронирования.')
        }

        const data = await response.json()

        if (
          !Array.isArray(data) ||
          !data.every((booking) =>
            booking.id != null &&
            typeof booking.movie_title === 'string' &&
            Number.isFinite(Date.parse(booking.starts_at)) &&
            Number.isFinite(Date.parse(booking.end_at)) &&
            Date.parse(booking.end_at) > Date.parse(booking.starts_at) &&
            Array.isArray(booking.seats)
          )
        ) {
          throw new Error('Не удалось прочитать список бронирований.')
        }

        const preparedBookings = data.map((booking) => ({
          id: booking.id,
          totalPrice: booking.total_price,
          movieTitle: booking.movie_title,
          startsAt: booking.starts_at,
          endsAt: booking.end_at,
          hallName: booking.hall_name,
          status: booking.status,
          ticketCode: booking.ticket_code,
          seats: booking.seats.map((seat) => ({
            row: seat.row_number,
            number: seat.seat_number,
          })),
        }))

        if (!controller.signal.aborted && version === mutationVersion.current) {
          setServerBookings(preparedBookings)
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setLoadError(
            error instanceof TypeError
              ? 'Не удалось связаться с сервером. Попробуйте ещё раз.'
              : error.message
          )
        }
      } finally {
        inFlight = false
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      }
    }

    loadBookings()

    const refresh = () => {
      if (document.visibilityState === 'visible') loadBookings(true)
    }
    const timer = window.setInterval(refresh, 10000)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [user.id, retry])

  async function requestCancellation(id) {
    if (pendingCancellations.current.has(id)) return
    pendingCancellations.current.add(id)
    mutationVersion.current += 1
    try {
      const token = sessionStorage.getItem(AUTH_TOKEN_KEY)
      if (!token) throw new Error('Войди в аккаунт заново.')
      const response = await fetch(`/api/bookings/${id}/cancel`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
      })
      const result = await response.json().catch(() => null)
      if (response.status === 401) {
        sessionStorage.removeItem(AUTH_TOKEN_KEY)
        window.dispatchEvent(new Event(AUTH_CHANGED_EVENT))
        throw new Error('Время входа истекло. Войди ещё раз.')
      }
      if (!response.ok) throw new Error(typeof result?.detail === 'string'
        ? result.detail : 'Не удалось отправить запрос на отмену.')
      if (result?.id !== id || result.status !== 'cancel_requested') {
        throw new Error('Неожиданный ответ сервера. Обнови список бронирований.')
      }
      setServerBookings((items) => items?.map((item) => item.id === id
        ? { ...item, status: result.status } : item))
    } catch (error) {
      throw new Error(error instanceof TypeError
        ? 'Связь прервалась. Обнови список и проверь статус заявки.' : error.message, { cause: error })
    } finally {
      pendingCancellations.current.delete(id)
    }
  }

  const bookingsAvailable = Array.isArray(serverBookings)
  const allBookings = bookingsAvailable ? serverBookings : []

  const query = search.trim().toLowerCase()

  const filteredBookings = allBookings
    .filter((booking) => {
      const matchesGroup = getBookingGroup(booking, now) === filter
      const matchesSearch =
        booking.movieTitle.toLowerCase().includes(query)

      return matchesGroup && matchesSearch
    })
    .sort((first, second) => {
      const difference =
        new Date(first.startsAt).getTime() -
        new Date(second.startsAt).getTime()

      return filter === 'past' || filter === 'cancelled'
        ? -difference
        : difference
    })

  const visibleBookings = filteredBookings.slice(0, visibleCount)

  function selectFilter(value) {
    setFilter(value)
    setVisibleCount(PAGE_SIZE)
  }

  function changeSearch(value) {
    setSearch(value)
    setVisibleCount(PAGE_SIZE)
  }

  return (
    <main className="account-page">
      <div className="container">
        <header className="account-heading">
          <p className="eyebrow">Кинотеатр «КАДР»</p>
          <h1>Личный кабинет</h1>
        </header>

        <section className="account-profile" aria-label="Данные профиля">
          <div>
            <p className="account-label">Имя</p>
            <strong>{user.name}</strong>
          </div>

          <div>
            <p className="account-label">Электронная почта</p>
            <span>{user.email}</span>
          </div>
        </section>

        <section
          className="account-bookings"
          aria-labelledby="account-bookings-title"
        >
          <h2 id="account-bookings-title">Мои бронирования</h2>

          {bookingsAvailable && loadError && <div role="status">
            <p>{loadError} Показаны последние загруженные данные.</p>
            <button type="button" className="button button-outline" disabled={loading}
              onClick={() => setRetry((value) => value + 1)}>Повторить</button>
          </div>}

          {!bookingsAvailable ? (
            <div className="account-empty">
              {loading ? (
                <p role="status">Загружаем бронирования…</p>
              ) : (
                <>
                  <p role="alert">
                    {loadError || 'Не удалось загрузить бронирования.'}
                  </p>

                  <button
                    type="button"
                    className="button button-outline"
                    onClick={() => setRetry((value) => value + 1)}
                  >
                    Повторить
                  </button>
                </>
              )}
            </div>
          ) : allBookings.length === 0 ? (
            <div className="account-empty">
              <h3>У тебя пока нет бронирований</h3>
              <p className="muted">Выбери фильм и сеанс в афише.</p>

              <a
                className="button button-primary"
                href="/#afisha"
                onClick={onGoToAfisha}
              >
                Смотреть афишу ↗
              </a>
            </div>
          ) : (
            <>
              <div className="account-toolbar">
                <div
                  className="account-filters"
                  role="group"
                  aria-label="Период и статус бронирований"
                >
                  {FILTERS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="account-filter"
                      aria-pressed={filter === item.id}
                      onClick={() => selectFilter(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <label className="account-search">
                  <span>Поиск бронирования</span>
                  <input
                    type="search"
                    placeholder="Название фильма"
                    value={search}
                    onChange={(event) => changeSearch(event.target.value)}
                  />
                </label>
              </div>

              <p className="account-results muted" role="status">
                Найдено: {filteredBookings.length}
              </p>

              {filteredBookings.length === 0 ? (
                <div className="account-empty">
                  <h3>
                    {query
                      ? 'По запросу ничего не найдено'
                      : 'В этом разделе пока нет бронирований'}
                  </h3>

                  <p className="muted">
                    {query
                      ? 'Попробуй другое название.'
                      : 'Выбери другой раздел или найди фильм в афише.'}
                  </p>

                  {query && (
                    <button
                      type="button"
                      className="button button-outline"
                      onClick={() => changeSearch('')}
                    >
                      Очистить поиск
                    </button>
                  )}
                </div>
              ) : (
                <div className="account-booking-list">
                  {visibleBookings.map((booking) => (
                    <BookingCard
                      key={booking.id}
                      booking={booking}
                      group={getBookingGroup(booking, now)}
                      onRequestCancellation={requestCancellation}
                    />
                  ))}
                </div>
              )}

              {visibleCount < filteredBookings.length && (
                <button
                  type="button"
                  className="button button-outline account-show-more"
                  onClick={() =>
                    setVisibleCount((count) => count + PAGE_SIZE)
                  }
                >
                  Показать ещё
                </button>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  )
}