import { useEffect, useState } from 'react'

function MoviePoster({ movie }) {
  const [failed, setFailed] = useState(false)
  const path = movie.poster_path?.trim()

  return (
    <div className={`poster poster-${movie.id % 2 ? 'train' : 'thriller'}`}>
      {path && !failed ? (
        <img
          className="poster-image"
          src={path}
          alt={`Постер фильма «${movie.title}»`}
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <>
          <span className="poster-caption">{movie.description}</span>
          <strong className="poster-title">{movie.title}</strong>
          <span className="poster-label">КАДР / КИНО</span>
        </>
      )}

      {movie.age_rating && (
        <span className="age">{movie.age_rating}</span>
      )}
    </div>
  )
}

// Все фильтры афиши выполняет сервер: GET /movies?date=…&genre=…&search=…
async function loadMovies({ date, genre, search }, signal) {
  const params = new URLSearchParams({ date })
  if (genre !== 'Все жанры') params.set('genre', genre)
  if (search.trim()) params.set('search', search.trim())

  const response = await fetch(`/api/movies?${params}`, { signal })

  if (!response.ok) {
    throw new Error('Не удалось загрузить афишу.')
  }

  const data = await response.json()

  if (!Array.isArray(data)) {
    throw new Error('Сервер вернул некорректную афишу.')
  }

  return data
}

export default function Afisha({
  movies,
  moviesStatus,
  selectedDate,
  onDateChange,
  onSelectMovie,
}) {
  const [search, setSearch] = useState('')
  const [genre, setGenre] = useState('Все жанры')
  const [result, setResult] = useState(null)
  const [retry, setRetry] = useState(0)

  // Ключ запроса: если фильтры поменялись, старый ответ уже не подходит.
  const requestKey = JSON.stringify({ selectedDate, genre, search, retry })

  useEffect(() => {
    if (!selectedDate) return

    const controller = new AbortController()

    // Небольшая пауза, чтобы не отправлять запрос на каждую букву поиска.
    const timer = setTimeout(async () => {
      try {
        const data = await loadMovies(
          { date: selectedDate, genre, search },
          controller.signal
        )

        if (!controller.signal.aborted) {
          setResult({ key: requestKey, source: movies, data })
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setResult({ key: requestKey, source: movies, error: error.message })
        }
      }
    }, 300)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [requestKey, selectedDate, genre, search, movies])

  const current = result?.key === requestKey && result.source === movies ? result : null

  const ready = Boolean(selectedDate) && Boolean(current) && !current.error

  const filteredMovies = ready ? current.data : []
  const hasFilters = genre !== 'Все жанры' || search.trim() !== ''

  // Список жанров для выпадающего меню берём из общего списка фильмов.
  const genres = [
    ...new Set(movies.map((movie) => movie.genre).filter(Boolean)),
  ]

  return (
    <section className="container afisha" id="afisha">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Найди свою историю</p>
          <h2>Афиша</h2>
        </div>
        <p className="muted">Выбери дату своего киновечера</p>
      </div>

      <div className="filters">
        <label className="search-field">
          <span>Поиск фильма</span>
          <input
            type="search"
            placeholder="Название фильма"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>

        <label className="genre-field">
          <span>Жанр</span>
          <select
            value={genre}
            onChange={(event) => setGenre(event.target.value)}
          >
            <option value="Все жанры">Все жанры</option>
            {genres.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>

        <label className="date-field">
          <span>Дата сеанса</span>
          <input
            type="date"
            value={selectedDate}
            onChange={(event) => onDateChange(event.target.value)}
          />
        </label>
      </div>

      <div aria-live="polite">
        {moviesStatus === 'loading' && <p>Загружаем афишу…</p>}

        {moviesStatus === 'error' && (
          <p role="alert">
            Не удалось загрузить фильмы. Попробуй обновить страницу.
          </p>
        )}

        {moviesStatus !== 'loading' && !selectedDate && (
          <p>Выбери дату, чтобы посмотреть фильмы и сеансы.</p>
        )}

        {selectedDate && !current && <p>Загружаем расписание…</p>}

        {selectedDate && current?.error && (
          <div className="empty-state">
            <p role="alert">{current.error}</p>
            <button
              type="button"
              className="button button-outline"
              onClick={() => setRetry((value) => value + 1)}
            >
              Попробовать снова
            </button>
          </div>
        )}

        {ready && filteredMovies.length === 0 && !hasFilters && (
          <div className="empty-state">
            <h3>На эту дату доступных сеансов нет</h3>
            <p>Выбери другой день.</p>
          </div>
        )}

        {ready &&
          filteredMovies.length === 0 &&
          hasFilters && (
            <div className="empty-state">
              <h3>Фильмы не найдены</h3>
              <p>Попробуй другое название или выбери другой жанр.</p>
              <button
                type="button"
                className="button button-outline"
                onClick={() => {
                  setSearch('')
                  setGenre('Все жанры')
                }}
              >
                Сбросить поиск и жанр
              </button>
            </div>
          )}
      </div>

      {ready && filteredMovies.length > 0 && (
        <div className="movie-grid">
          {filteredMovies.map((movie) => (
            <article className="movie-card" key={movie.id}>
              <MoviePoster key={movie.poster_path} movie={movie} />

              <p className="movie-meta">
                {movie.genre} · {movie.duration_minutes} мин
              </p>

              <h3>{movie.title}</h3>

              <button
                type="button"
                className="button button-outline"
                onClick={() => onSelectMovie(movie)}
              >
                О фильме <span aria-hidden="true">↗</span>
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}