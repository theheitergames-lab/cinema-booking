import ScreeningPicker from './ScreeningPicker'

export default function MovieDialog({ movie, date, hidden, onClose, onSelectScreening }) {
  return (
    <div
      className="modal-backdrop"
      hidden={hidden}
    >
      <section
        className="movie-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="movie-title"
      >
        <button
          type="button"
          className="close-button"
          aria-label="Закрыть описание фильма"
          autoFocus
          onClick={onClose}
        >
          Закрыть ✕
        </button>

        <p className="eyebrow">
          {movie.genre}
        </p>

        <h2 id="movie-title">
          {movie.title}
        </h2>

        <p>{movie.description}</p>

        <p className="muted">
          {[
            movie.age_rating,
            `${movie.duration_minutes} мин`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>

        <ScreeningPicker
          key={`${movie.id}:${date}`}
          movieId={movie.id}
          initialDate={date}
          onSelectScreening={onSelectScreening}
        />
      </section>
    </div>
  )
}
