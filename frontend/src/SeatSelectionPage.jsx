import SeatMap from './SeatMap'

export default function SeatSelectionPage({
  movie,
  screening,
  user,
  authStatus,
  onBack,
  onBookingDone,
}) {
  return (
    <section
      className="seat-page"
      aria-labelledby="seat-page-title"
    >
      <div className="seat-page-inner container">
        <button
          type="button"
          className="button button-outline"
          onClick={onBack}
        >
          ← К сеансам
        </button>

        <p className="eyebrow">Выбор мест</p>

        <h1 id="seat-page-title">
          {movie.title}
        </h1>

        <p className="muted">
          {new Date(
            screening.startsAt
          ).toLocaleDateString('ru-RU', {
            day: 'numeric',
            month: 'long',
          })}
          {' · '}
          {screening.startsAt.slice(11, 16)}
          {' · '}
          {screening.hall}
        </p>

        <SeatMap
          key={screening.id}
          screening={screening}
          movieTitle={movie.title}
          user={user}
          authStatus={authStatus}
          onBookingDone={onBookingDone}
        />
      </div>
    </section>
  )
}
