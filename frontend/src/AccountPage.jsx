import { useEffect, useState } from 'react'
import { AUTH_TOKEN_KEY } from './AuthDialog'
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
  onRequestCancellation,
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

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const controller = new AbortController()

    setLoading(true)
    setLoadError('')
    setServerBookings(null)

    async function loadBookings() {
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

        if (!controller.signal.aborted) {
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
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      }
    }

    loadBookings()

    return () => controller.abort()
  }, [user.id, retry])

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
                      onRequestCancellation={onRequestCancellation}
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