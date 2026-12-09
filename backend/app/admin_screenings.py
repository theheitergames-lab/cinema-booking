import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, NaiveDatetime

from app.auth import require_admin
from app.db import get_connection
from app.schemas import Screening


router = APIRouter(
    prefix="/admin/screenings",
    tags=["Администратор"],
    dependencies=[Depends(require_admin)],
)


class ScreeningCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    movie_id: int = Field(gt=0)
    hall_id: int = Field(gt=0)
    starts_at: NaiveDatetime
    price: int = Field(default=350, ge=0, le=2147483647)


class ScreeningUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    hall_id: int | None = Field(default=None, gt=0, le=2147483647)
    starts_at: NaiveDatetime | None = None
    price: int | None = Field(default=None, ge=0, le=2147483647)


class AdminScreening(Screening):
    movie_title: str
    occupied_seats: int
    total_seats: int


SCREENING_DETAILS = """
    SELECT s.id, s.movie_id, m.title AS movie_title, s.hall_id,
           h.name AS hall_name, s.starts_at, s.end_at, s.price,
           (SELECT count(*) FROM seats WHERE hall_id = s.hall_id) AS total_seats,
           (SELECT count(DISTINCT bs.seat_id)
            FROM bookings b
            JOIN booking_seats bs ON bs.booking_id = b.id
            WHERE b.screening_id = s.id
              AND b.status IN ('active', 'cancel_requested', 'completed')
           ) AS occupied_seats
    FROM screenings s
    JOIN movies m ON m.id = s.movie_id
    JOIN halls h ON h.id = s.hall_id
"""


def get_future_screening(conn, screening_id):
    screening = conn.execute(
        """
        SELECT movie_id, hall_id, starts_at,
               starts_at > statement_timestamp()::timestamp AS is_future
        FROM screenings WHERE id = %s FOR UPDATE
        """,
        (screening_id,),
    ).fetchone()
    if screening is None:
        raise HTTPException(404, "Сеанс не найден")
    if not screening["is_future"]:
        raise HTTPException(409, "Начавшийся сеанс нельзя изменить или удалить")
    return screening


def check_screening_time(conn, movie_id, hall_id, starts_at, screening_id=None):
    movie = conn.execute(
        """
        SELECT duration_minutes, statement_timestamp()::timestamp AS now
        FROM movies WHERE id = %s FOR KEY SHARE
        """,
        (movie_id,),
    ).fetchone()
    if movie is None:
        raise HTTPException(404, "Фильм не найден")
    if starts_at <= movie["now"]:
        raise HTTPException(422, "Начало сеанса должно быть в будущем")

    try:
        end_at = starts_at + datetime.timedelta(minutes=movie["duration_minutes"])
    except OverflowError:
        raise HTTPException(422, "Дата окончания сеанса слишком велика")

    overlap = conn.execute(
        """
        SELECT id FROM screenings
        WHERE hall_id = %s AND id IS DISTINCT FROM %s
          AND starts_at < %s AND end_at > %s
        LIMIT 1
        """,
        (hall_id, screening_id, end_at, starts_at),
    ).fetchone()
    if overlap:
        raise HTTPException(409, f"В этом зале уже запланирован сеанс №{overlap['id']}")
    return end_at


@router.get("", response_model=list[AdminScreening])
def list_admin_screenings(
    date: datetime.date | None = None,
    movie_id: int | None = Query(default=None, gt=0, le=2147483647),
    hall_id: int | None = Query(default=None, gt=0, le=2147483647),
):
    with get_connection() as conn:
        return conn.execute(
            SCREENING_DETAILS + """
            WHERE (%s::date IS NULL OR s.starts_at::date = %s)
              AND (%s::int IS NULL OR s.movie_id = %s)
              AND (%s::int IS NULL OR s.hall_id = %s)
            ORDER BY s.starts_at, s.id
            """,
            (date, date, movie_id, movie_id, hall_id, hall_id),
        ).fetchall()


@router.post("", response_model=AdminScreening, status_code=201)
def create_screening(data: ScreeningCreate):
    with get_connection() as conn:
        # Все изменения расписания по очереди проверяют пересечения и записывают результат.
        conn.execute("LOCK TABLE screenings IN SHARE ROW EXCLUSIVE MODE")
        hall = conn.execute(
            "SELECT id FROM halls WHERE id = %s FOR KEY SHARE", (data.hall_id,)
        ).fetchone()
        if hall is None:
            raise HTTPException(404, "Зал не найден")
        end_at = check_screening_time(conn, data.movie_id, data.hall_id, data.starts_at)
        screening = conn.execute(
            """
            INSERT INTO screenings (movie_id, hall_id, starts_at, end_at, price)
            VALUES (%s, %s, %s, %s, %s)
            RETURNING id
            """,
            (data.movie_id, data.hall_id, data.starts_at, end_at, data.price),
        ).fetchone()
        return conn.execute(
            SCREENING_DETAILS + " WHERE s.id = %s", (screening["id"],)
        ).fetchone()


@router.patch("/{screening_id}", response_model=AdminScreening)
def update_screening(screening_id: int, data: ScreeningUpdate):
    if data.hall_id is None and data.starts_at is None and data.price is None:
        raise HTTPException(422, "Укажите новый зал, время начала или цену")
    # Все проверки идут до единственного UPDATE в одной транзакции:
    # при любой ошибке не сохраняется ни время, ни цена, ни зал.
    with get_connection() as conn:
        conn.execute("LOCK TABLE screenings IN SHARE ROW EXCLUSIVE MODE")
        screening = get_future_screening(conn, screening_id)
        hall_id = data.hall_id if data.hall_id is not None else screening["hall_id"]
        starts_at = data.starts_at if data.starts_at is not None else screening["starts_at"]
        end_at = None

        if hall_id != screening["hall_id"]:
            hall = conn.execute(
                "SELECT id FROM halls WHERE id = %s FOR KEY SHARE", (hall_id,)
            ).fetchone()
            if hall is None:
                raise HTTPException(404, "Зал не найден")
            # Места брони принадлежат старому залу. Отменённые брони не мешают:
            # их места и история остаются как есть.
            held = conn.execute(
                """
                SELECT count(*) AS n FROM bookings
                WHERE screening_id = %s
                  AND status IN ('active', 'cancel_requested', 'completed')
                """,
                (screening_id,),
            ).fetchone()["n"]
            if held:
                raise HTTPException(409, (
                    f"Нельзя перенести сеанс в другой зал: на него есть бронирования ({held}). "
                    "Можно изменить время и цену"
                ))

        if data.starts_at is not None or hall_id != screening["hall_id"]:
            # Проверяется новая пара «зал + время» целиком.
            end_at = check_screening_time(
                conn, screening["movie_id"], hall_id, starts_at, screening_id
            )

        conn.execute(
            """
            UPDATE screenings
            SET hall_id = %s,
                starts_at = %s,
                end_at = COALESCE(%s, end_at),
                price = COALESCE(%s, price)
            WHERE id = %s
            """,
            (hall_id, starts_at, end_at, data.price, screening_id),
        )
        return conn.execute(
            SCREENING_DETAILS + " WHERE s.id = %s", (screening_id,)
        ).fetchone()


@router.delete("/{screening_id}", status_code=204)
def delete_screening(screening_id: int):
    with get_connection() as conn:
        conn.execute("LOCK TABLE screenings IN SHARE ROW EXCLUSIVE MODE")
        get_future_screening(conn, screening_id)
        booking = conn.execute(
            "SELECT id FROM bookings WHERE screening_id = %s LIMIT 1", (screening_id,)
        ).fetchone()
        if booking:
            raise HTTPException(409, "У сеанса есть бронирования")
        conn.execute("DELETE FROM screenings WHERE id = %s", (screening_id,))
    return Response(status_code=204)
