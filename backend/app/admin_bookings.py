from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.auth import require_admin
from app.booking_details import BOOKING_DETAILS
from app.db import get_connection
from app.schemas import BookingListItem, BookingStatus, BookingStatusResponse


router = APIRouter(prefix="/admin", tags=["Администратор"], dependencies=[Depends(require_admin)])


class AdminBooking(BookingListItem):
    user_id: int
    user_name: str
    user_email: str


class BookingStatusUpdate(BaseModel):
    # cancelled — отменить бронь или подтвердить заявку зрителя на отмену;
    # completed — закрыть бронь после окончания сеанса.
    status: Literal["cancelled", "completed"]


@router.get("/bookings", response_model=list[AdminBooking])
def list_admin_bookings(status: BookingStatus | None = None):
    with get_connection() as conn:
        return conn.execute(
            BOOKING_DETAILS + """
            WHERE (%(status)s::text IS NULL OR b.status = %(status)s)
            ORDER BY sc.starts_at DESC, b.id DESC
            """,
            {"status": status},
        ).fetchall()


@router.patch("/bookings/{booking_id}/status", response_model=BookingStatusResponse)
def update_booking_status(booking_id: int, data: BookingStatusUpdate):
    # Переходы администратора:
    #   active / cancel_requested -> cancelled  только до начала сеанса;
    #   active / cancel_requested -> completed  только после окончания сеанса.
    # Заявку, которую не подтвердили до начала, больше нельзя подтвердить:
    # бронь считается действующей и после сеанса завершается как обычная.
    with get_connection() as conn:
        booking = conn.execute(
            """
            SELECT b.status,
                   sc.starts_at > localtimestamp AS is_future,
                   sc.end_at <= localtimestamp AS is_finished
            FROM bookings b
            JOIN screenings sc ON sc.id = b.screening_id
            WHERE b.id = %s
            FOR UPDATE OF b
            """,
            (booking_id,),
        ).fetchone()
        if booking is None:
            raise HTTPException(404, "Бронь не найдена")
        if booking["status"] not in ("active", "cancel_requested"):
            raise HTTPException(409, "Бронь уже отменена или завершена")
        if data.status == "cancelled" and not booking["is_future"]:
            raise HTTPException(409, "Сеанс уже начался — отменить бронь нельзя")
        if data.status == "completed" and not booking["is_finished"]:
            raise HTTPException(409, "Завершить бронь можно только после окончания сеанса")
        return conn.execute(
            "UPDATE bookings SET status = %s WHERE id = %s RETURNING id, status",
            (data.status, booking_id),
        ).fetchone()


@router.get("/tickets/{ticket_code}", response_model=AdminBooking)
def check_ticket(ticket_code: UUID):
    with get_connection() as conn:
        booking = conn.execute(
            BOOKING_DETAILS + " WHERE b.ticket_code = %s", (ticket_code,),
        ).fetchone()
    if booking is None:
        raise HTTPException(404, "Билет не найден")
    return booking
