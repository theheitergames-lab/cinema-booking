import { useEffect, useRef, useState } from 'react'
import './App.css'
import Afisha from './Afisha'
import Hero from './Hero'
import MovieDialog from './MovieDialog'
import SeatSelectionPage from './SeatSelectionPage'
import AccountPage from './AccountPage'
import AdminPage from './AdminPage'
import AuthDialog, {
  AUTH_TOKEN_KEY,
  AUTH_CHANGED_EVENT,
} from './AuthDialog'

const FEATURED_TITLE = 'Голодные игры: Рассвет жатвы'
const FEATURED_IMAGE = '/images/hunger-games-hero.png'
const FEATURED_RELEASE_DATE = '2026-11-26'

function getToday() {
  const today = new Date()
  const year = today.getFullYear()
  const month = String(today.getMonth() + 1).padStart(2, '0')
  const day = String(today.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

function App() {
  const [movies, setMovies] = useState([])
  const [scheduleVersion, setScheduleVersion] = useState(0)
  const [moviesStatus, setMoviesStatus] = useState('loading')
  const [selectedDate, setSelectedDate] = useState(getToday)
  const [selectedMovie, setSelectedMovie] = useState(null)
  const [activeScreening, setActiveScreening] = useState(null)
  const [showLogin, setShowLogin] = useState(false)
  const [user, setUser] = useState(null)
  const [authStatus, setAuthStatus] = useState('loading')
  const [authRetry, setAuthRetry] = useState(0)
  const [page, setPage] = useState('home')
  const [scrollTarget, setScrollTarget] = useState(null)
  const lastScrollTarget = useRef(null)

  useEffect(() => {
    let controller

    async function loadUser() {
      controller?.abort()
      controller = new AbortController()
      const currentController = controller

      const token = sessionStorage.getItem(AUTH_TOKEN_KEY)

      setUser(null)
      setActiveScreening(null)
      setPage('home')

      if (!token) {
        setAuthStatus('guest')
        return
      }

      setAuthStatus('loading')

      try {
        const response = await fetch('/api/auth/me', {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          signal: currentController.signal,
        })

        if (currentController.signal.aborted) return

        if (response.status === 401) {
          sessionStorage.removeItem(AUTH_TOKEN_KEY)
          setAuthStatus('guest')
          return
        }

        if (!response.ok) {
          throw new Error('Не удалось проверить вход')
        }

        const data = await response.json()

        if (currentController.signal.aborted) return

        if (!data.id || typeof data.role !== 'string') {
          throw new Error('Некорректные данные пользователя')
        }

        setUser(data)
        setAuthStatus('ready')
      } catch (error) {
        if (
          error.name !== 'AbortError' &&
          !currentController.signal.aborted
        ) {
          setAuthStatus('error')
        }
      }
    }

    loadUser()
    window.addEventListener(AUTH_CHANGED_EVENT, loadUser)

    return () => {
      controller?.abort()
      window.removeEventListener(AUTH_CHANGED_EVENT, loadUser)
    }
  }, [authRetry])

  useEffect(() => {
    if (page !== 'home') return

    const controller = new AbortController()

    async function loadMovies() {
      await Promise.resolve()
      if (controller.signal.aborted) return
      setMoviesStatus('loading')
      try {
        const response = await fetch('/api/movies', {
          signal: controller.signal,
        })

        if (!response.ok) {
          throw new Error('Не удалось загрузить афишу')
        }

        const data = await response.json()

        if (!Array.isArray(data)) {
          throw new Error('Ожидался список фильмов')
        }

        if (controller.signal.aborted) return

        setMovies(data)
        setMoviesStatus('ready')
      } catch (error) {
        if (error.name !== 'AbortError') {
          setMoviesStatus('error')
        }
      }
    }

    loadMovies()

    return () => controller.abort()
  }, [page, scheduleVersion])

  useEffect(() => {
    if (page !== 'home' || !scrollTarget || lastScrollTarget.current === scrollTarget) return
    lastScrollTarget.current = scrollTarget

    if (scrollTarget.id === 'top') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } else {
      document.getElementById(scrollTarget.id)?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      })
    }

  }, [page, scrollTarget])

  function goToHome(event, sectionId = 'top') {
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return
    }

    event.preventDefault()
    setSelectedMovie(null)
    setActiveScreening(null)
    setShowLogin(false)
    setPage('home')
    setScrollTarget({ id: sectionId })

    const url = new URL(window.location.href)
    url.hash = sectionId === 'top' ? '' : sectionId
    window.history.replaceState(null, '', url)
  }

  function openPersonalPage() {
    if (authStatus === 'error') {
      setAuthRetry((value) => value + 1)
      return
    }

    if (!user) {
      setShowLogin(true)
      return
    }

    setSelectedMovie(null)
    setActiveScreening(null)
    setScrollTarget(null)
    setPage(user.role === 'admin' ? 'admin' : 'account')
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  function logout() {
    sessionStorage.removeItem(AUTH_TOKEN_KEY)
    setUser(null)
    setPage('home')
    setSelectedMovie(null)
    setActiveScreening(null)
    setShowLogin(false)
    setScrollTarget({ id: 'top' })
    setAuthStatus('guest')
    window.dispatchEvent(new Event(AUTH_CHANGED_EVENT))
  }

  const featuredMovie = movies.find(
    (movie) =>
      movie.title.trim().toLowerCase() ===
      FEATURED_TITLE.toLowerCase()
  )

  const isAccountPage = Boolean(user && page === 'account')
  const isAdminPage = user?.role === 'admin' && page === 'admin'
  const isPersonalPage = isAccountPage || isAdminPage

  const loginLabel =
    authStatus === 'loading'
      ? 'Проверяем вход…'
      : authStatus === 'error'
        ? 'Повторить проверку входа'
        : user
          ? user.role === 'admin'
            ? 'Панель управления'
            : 'Личный кабинет'
          : 'Войти'

  return (
    <>
      <header className="header">
        <div className="container header-inner">
          <a
            className="logo"
            href="/"
            aria-label="КАДР — главная"
            onClick={(event) => goToHome(event)}
          >
            <span>/</span>КАДР
          </a>

          <nav
            className="navigation"
            aria-label="Основная навигация"
          >
            <a
              href="/#afisha"
              onClick={(event) => goToHome(event, 'afisha')}
            >
              Афиша
            </a>

            <a
              href="/#about"
              onClick={(event) => goToHome(event, 'about')}
            >
              О кинотеатре
            </a>
          </nav>

          <button
            type="button"
            className="button button-outline header-login"
            disabled={
              !isPersonalPage && authStatus === 'loading'
            }
            onClick={
              isPersonalPage ? logout : openPersonalPage
            }
          >
            {isPersonalPage ? 'Выйти' : loginLabel}
          </button>
        </div>
      </header>

      {showLogin && (
        <AuthDialog onClose={() => setShowLogin(false)} />
      )}

      {isAccountPage ? (
        <AccountPage
          user={user}
          onGoToAfisha={(event) =>
            goToHome(event, 'afisha')
          }
        />
      ) : isAdminPage ? (
        <AdminPage />
      ) : (
        <>
          <main>
            <Hero
              movie={featuredMovie}
              image={FEATURED_IMAGE}
              onSelectMovie={() => {
                setSelectedDate((date) =>
                  [date || getToday(), getToday(), FEATURED_RELEASE_DATE]
                    .sort()
                    .at(-1)
                )
                setSelectedMovie(featuredMovie)
              }}
            />

            <Afisha
              movies={movies}
              moviesStatus={moviesStatus}
              selectedDate={selectedDate}
              onDateChange={setSelectedDate}
              onSelectMovie={setSelectedMovie}
            />

            <section className="about" id="about">
              <div className="container about-inner">
                <p className="eyebrow">О кинотеатре</p>
                <h2>Больше, чем просто просмотр.</h2>
                <p className="muted">
                  Большой экран, любимые истории и время
                  для себя. «КАДР» — место для твоего
                  следующего киновечера.
                </p>
              </div>
            </section>
          </main>

          <footer className="container footer">
            <a
              className="logo"
              href="/"
              onClick={(event) => goToHome(event)}
            >
              <span>/</span>КАДР
            </a>

            <p>
              Учебный проект · Онлайн-бронирование мест
            </p>

            <a
              href="/#afisha"
              onClick={(event) => goToHome(event, 'afisha')}
            >
              К афише ↑
            </a>
          </footer>

          {selectedMovie && (
            <MovieDialog
              user={user}
              authStatus={authStatus}
              onScheduleChange={() => setScheduleVersion((value) => value + 1)}
              movie={selectedMovie}
              date={selectedDate || getToday()}
              hidden={activeScreening !== null}
              onClose={() => setSelectedMovie(null)}
              onSelectScreening={setActiveScreening}
            />
          )}

          {activeScreening && selectedMovie && user?.role !== 'admin' && (
            <SeatSelectionPage
              movie={selectedMovie}
              screening={activeScreening}
              user={user}
              authStatus={authStatus}
              onBack={() => setActiveScreening(null)}
              onBookingDone={() => {
                setActiveScreening(null)
                setSelectedMovie(null)
                setPage('home')
                setScrollTarget({ id: 'top' })
              }}
            />
          )}
        </>
      )}
    </>
  )
}

export default App