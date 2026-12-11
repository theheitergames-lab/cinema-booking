import { useState } from 'react'
import ScreeningEditor from './ScreeningEditor'
import ScreeningPicker from './ScreeningPicker'

export default function MovieDialog({
  movie, date, hidden, onClose, onSelectScreening, user, authStatus, onScheduleChange,
}) {
  const [editing, setEditing] = useState(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [notice, setNotice] = useState('')
  const isAdmin = user?.role === 'admin'

  return (
    <>
    <div
      className="modal-backdrop"
      hidden={hidden || (isAdmin && editing !== null)}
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

        {notice && <p role="status">{notice}</p>}

        <ScreeningPicker
          key={`${movie.id}:${date}`}
          movieId={movie.id}
          initialDate={date}
          refreshKey={refreshKey}
          isAdmin={isAdmin}
          selectionDisabled={authStatus === 'loading' || authStatus === 'error'}
          onSelectScreening={(screening) => {
            setNotice('')
            if (isAdmin) setEditing(screening)
            else onSelectScreening(screening)
          }}
        />
      </section>
    </div>
    {isAdmin && editing && (
      <ScreeningEditor
        key={editing.id}
        movie={movie}
        screening={editing}
        onClose={() => {
          setEditing(null)
          setRefreshKey((value) => value + 1)
        }}
        onSaved={(saved) => {
          setEditing(null)
          setNotice(`Сеанс сохранён: ${new Date(saved.starts_at).toLocaleString('ru-RU')}.`)
          setRefreshKey((value) => value + 1)
          onScheduleChange()
        }}
      />
    )}
    </>
  )
}
