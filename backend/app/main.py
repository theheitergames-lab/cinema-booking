import datetime

from fastapi import Depends, FastAPI, HTTPException
from psycopg.errors import RaiseException, UniqueViolation

from app import admin_bookings, admin_catalog, admin_screenings
from app.auth import get_current_user
from app.booking_details import BOOKING_DETAILS
from app.db import get_connection
from app.schemas import (
    Booking,
    BookingListItem,
    BookingRequest,
    BookingStatus,
    BookingStatusResponse,
    LoginRequest,
    Movie,
    RegisterRequest,
    ScreeningListItem,
    Seat,
    Token,
    User,
)
from app.security import create_token, hash_password, verify_password

app = FastAPI(title="Cinema Booking API")
for router in (admin_bookings.router, admin_catalog.router, admin_screenings.router):
    app.include_router(router, responses={
        401: {"description": "Нужно войти"},
        403: {"description": "Нужны права администратора"},
        404: {"description": "Запись не найдена"},
        409: {"description": "Действие конфликтует с текущим состоянием"},
    })

@app.get("/health")
def health():
    return {"status": "ok"}

@app.get("/movies", response_model=list[Movie])
def list_movies(
    date: datetime.date | None = None,
    genre: str | None = None,
    search: str | None = None,
):
    # Пустая строка поиска (или одни пробелы) означает «без фильтра».
    search = (search or "").strip() or None
    with get_connection() as conn:
        movies = conn.execute(
            """
            SELECT id, title, description, duration_minutes,
                   age_rating, genre, poster_path
            FROM movies m
            WHERE (%(genre)s::text IS NULL OR lower(m.genre) = lower(%(genre)s))
              AND (%(search)s::text IS NULL
                   OR strpos(lower(m.title), lower(%(search)s)) > 0)
              AND (%(date)s::date IS NULL OR EXISTS (
                  SELECT 1 FROM screenings s
                  WHERE s.movie_id = m.id
                    AND s.starts_at::date = %(date)s
                    AND s.starts_at > localtimestamp
              ))
            ORDER BY title, id
            """,
            {"date": date, "genre": genre, "search": search},
        ).fetchall()
    return movies

@app.get("/movies/{movie_id}", response_model=Movie)
def get_movie(movie_id: int):
    with get_connection() as conn:
        movie = conn.execute(
            """
            SELECT id, title, description, duration_minutes,
                   age_rating, genre, poster_path
            FROM movies
            WHERE id = %s
            """,
            (movie_id,),
        ).fetchone()
        if movie is None:
            raise HTTPException(status_code=404, detail="Фильм не найден")
    return movie

@app.get("/screenings", response_model=list[ScreeningListItem])
def list_screenings(movie_id: int, date: datetime.date):
    with get_connection() as conn:
        screenings = conn.execute(
            """
            SELECT s.id, s.movie_id, s.hall_id, h.name AS hall_name,
                   s.starts_at, s.end_at, s.price,
                   (SELECT count(*) FROM seats WHERE hall_id = s.hall_id) AS total_seats,
                   (SELECT count(*)
                    FROM seats st
                    WHERE st.hall_id = s.hall_id
                      AND NOT EXISTS (
                          SELECT 1
                          FROM booking_seats bs
                          JOIN bookings b ON b.id = bs.booking_id
                          WHERE bs.seat_id = st.id
                            AND b.screening_id = s.id
                            AND b.status IN ('active', 'cancel_requested')
                      )
                   ) AS free_seats
            FROM screenings s
            JOIN halls h ON h.id = s.hall_id
            WHERE s.movie_id = %s
              AND s.starts_at::date = %s
              AND s.starts_at > localtimestamp
            ORDER BY s.starts_at
            """,
            (movie_id, date),
        ).fetchall()
    return screenings

@app.get("/screenings/{screening_id}/seats", response_model=list[Seat])
def list_seats(screening_id: int):
    with get_connection() as conn:
        screening = conn.execute(
            "SELECT id FROM screenings WHERE id = %s",
            (screening_id,),
        ).fetchone()
        if screening is None:
            raise HTTPException(status_code=404, detail="Сеанс не найден")

        seats = conn.execute(
            """
            SELECT st.id, st.row_number, st.seat_number,
                   EXISTS (
                       SELECT 1
                       FROM booking_seats bs
                       JOIN bookings b ON b.id = bs.booking_id
                       WHERE bs.seat_id = st.id
                         AND b.screening_id = sc.id
                         AND b.status IN ('active', 'cancel_requested')
                   ) AS is_occupied
            FROM screenings sc
            JOIN seats st ON st.hall_id = sc.hall_id
            WHERE sc.id = %s
            ORDER BY st.row_number, st.seat_number
            """,
            (screening_id,),
        ).fetchall()
    return seats

@app.post("/auth/register", response_model=User, status_code=201)
def register(data: RegisterRequest):
    if len(data.password.encode()) > 72:
        raise HTTPException(status_code=422, detail="Пароль слишком длинный")

    password_hash = hash_password(data.password)
    with get_connection() as conn:
        try:
            user = conn.execute(
                """
                INSERT INTO users (name, email, password_hash)
                VALUES (%s, %s, %s)
                RETURNING id, name, email, role
                """,
                (data.name, data.email, password_hash),
            ).fetchone()
        except UniqueViolation:
            raise HTTPException(status_code=409, detail="Пользователь с таким email уже существует")
    return user

@app.post("/auth/login", response_model=Token)
def login(data: LoginRequest):
    with get_connection() as conn:
        user = conn.execute(
            "SELECT id, password_hash FROM users WHERE lower(email) = lower(%s)",
            (data.email,),
        ).fetchone()

    if user is None or not verify_password(data.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Неверный email или пароль")

    return {"access_token": create_token(user["id"])}


@app.get("/auth/me", response_model=User)
def me(user: dict = Depends(get_current_user)):
    return user


@app.post(
    "/bookings", response_model=Booking, status_code=201,
    responses={
        401: {"description": "Нужно войти"},
        403: {"description": "Администратор не бронирует места"},
        404: {"description": "Сеанс не найден"},
        409: {"description": "Одно из выбранных мест уже занято"},
    },
)
def create_booking(data: BookingRequest, user: dict = Depends(get_current_user)):
    # Администратор управляет кинотеатром, а места бронируют только зрители.
    if user["role"] == "admin":
        raise HTTPException(status_code=403, detail="Администратор не может бронировать места")
    if len(data.seat_ids) != len(set(data.seat_ids)):
        raise HTTPException(status_code=422, detail="Места не должны повторяться")
    try:
        with get_connection() as conn:
            screening = conn.execute(
                """
                SELECT id, hall_id, starts_at > localtimestamp AS is_future
                FROM screenings
                WHERE id = %s
                FOR NO KEY UPDATE
                """,
                (data.screening_id,),
            ).fetchone()

            if screening is None:
                raise HTTPException(status_code=404, detail="Сеанс не найден")

            if not screening["is_future"]:
                raise HTTPException(status_code=422, detail="Сеанс уже начался")

            seats = conn.execute(
                """
                SELECT id
                FROM seats
                WHERE hall_id = %s AND id = ANY(%s)
                """,
                (screening["hall_id"], data.seat_ids),
            ).fetchall()

            if len(seats) != len(data.seat_ids):
                raise HTTPException(
                    status_code=422,
                    detail="Одно или несколько мест не найдены в зале этого сеанса",
                )
            booking = conn.execute(
                """
                INSERT INTO bookings (user_id, screening_id)
                VALUES (%s, %s)
                RETURNING id, user_id, screening_id, created_at, status, ticket_code, price_per_seat
                """,
                (user["id"], data.screening_id),
            ).fetchone()

            for seat_id in data.seat_ids:
                conn.execute(
                    """
                    INSERT INTO booking_seats (booking_id, seat_id)
                    VALUES (%s, %s)
                    """,
                    (booking["id"], seat_id),
                )
    except RaiseException:
        raise HTTPException(
            status_code=409,
            detail="Одно из выбранных мест уже занято",
        )

    booking["seat_ids"] = data.seat_ids
    return booking

@app.get("/bookings", response_model=list[BookingListItem])
def list_bookings(status: BookingStatus | None = None, user: dict = Depends(get_current_user)):
    with get_connection() as conn:
        bookings = conn.execute(
            BOOKING_DETAILS + """
            WHERE b.user_id = %s
              AND (%s::text IS NULL OR b.status = %s)
            ORDER BY sc.starts_at DESC, b.id DESC
            """,
            (user["id"], status, status),
        ).fetchall()

    return bookings

@app.patch(
    "/bookings/{booking_id}/cancel",
    response_model=BookingStatusResponse,
    responses={
        401: {"description": "Нужно войти"},
        404: {"description": "Бронь не найдена"},
        409: {"description": "Бронь уже закрыта или сеанс начался"},
    },
)
def cancel_booking(booking_id: int, user: dict = Depends(get_current_user)):
    # Зритель не отменяет бронь сам, а отправляет заявку. Места остаются занятыми,
    # пока администратор не подтвердит отмену (PATCH /admin/bookings/{id}/status).
    with get_connection() as conn:
        booking = conn.execute(
            """
            SELECT b.id, b.user_id, b.status, sc.starts_at > localtimestamp AS is_future
            FROM bookings b
            JOIN screenings sc ON sc.id = b.screening_id
            WHERE b.id = %s
            FOR UPDATE OF b
            """,
            (booking_id,),
        ).fetchone()

        # Чужая бронь для зрителя выглядит так же, как несуществующая.
        if booking is None or booking["user_id"] != user["id"]:
            raise HTTPException(status_code=404, detail="Бронь не найдена")

        if not booking["is_future"] and booking["status"] in ("active", "cancel_requested"):
            raise HTTPException(
                status_code=409,
                detail="Сеанс уже начался — запросить отмену нельзя",
            )

        # Повторное нажатие не меняет заявку и не считается ошибкой.
        if booking["status"] == "cancel_requested":
            return {"id": booking["id"], "status": booking["status"]}

        if booking["status"] != "active":
            raise HTTPException(
                status_code=409,
                detail="Бронь уже отменена или завершена",
            )

        return conn.execute(
            """
            UPDATE bookings SET status = 'cancel_requested'
            WHERE id = %s
            RETURNING id, status
            """,
            (booking_id,),
        ).fetchone()
