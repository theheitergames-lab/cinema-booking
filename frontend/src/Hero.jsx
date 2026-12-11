export default function Hero({ movie, image, onSelectMovie }) {
  return (
    <section
      className="hero"
      style={{
        backgroundImage: `linear-gradient(90deg, rgba(0, 0, 0, 0.45), transparent 75%), url("${image}")`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}
    >
      <div className="container hero-inner">
        <p className="eyebrow">
          Кинотеатр «КАДР»
        </p>

        <h1>
          Голодные игры
          <br />
          Рассвет жатвы
        </h1>

        <p className="hero-description">
          В кино с 26 ноября 2026
          <br />
          {movie
            ? [
                movie.genre,
                `${movie.duration_minutes} мин`,
                movie.age_rating,
              ]
                .filter(Boolean)
                .join(' · ')
            : 'История Хеймитча Эбернети на 50-х Голодных играх.'}
        </p>

        <button
          type="button"
          className="button button-primary"
          disabled={!movie}
          onClick={onSelectMovie}
        >
          Выбрать сеанс{' '}
          <span aria-hidden="true">↗</span>
        </button>

        <div className="hero-bottom">
          <span>
            Выбери фильм. Найди своё место.
          </span>
          <span>01 / КАДР</span>
        </div>
      </div>
    </section>
  )
}
