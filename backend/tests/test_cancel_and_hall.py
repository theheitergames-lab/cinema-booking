"""Заявка зрителя на отмену брони и перенос сеанса в другой зал."""
from psycopg.errors import RaiseException

from api_case import ApiCase


class CancelRequestTest(ApiCase):
    def setUp(self):
        self.maria = self.login("maria@example.com", "maria123")

    def new_screening(self, hour, rows=2, seats_per_row=3):
        movie = self.api("POST", "/admin/movies", {
            "title": f"{self._testMethodName} {hour}", "duration_minutes": 60,
        }, self.admin, 201)
        hall = self.api("POST", "/admin/halls", {
            "name": f"{self._testMethodName} {hour}", "rows": rows, "seats_per_row": seats_per_row,
        }, self.admin, 201)
        screening = self.api("POST", "/admin/screenings", {
            "movie_id": movie["id"], "hall_id": hall["id"],
            "starts_at": f"{self.tomorrow}T{hour:02d}:00:00",
        }, self.admin, 201)
        return movie, hall, screening

    def free_seats(self, screening):
        url = f"/screenings?movie_id={screening['movie_id']}&date={self.tomorrow}"
        return next(s for s in self.api("GET", url) if s["id"] == screening["id"])["free_seats"]

    def occupied(self, screening):
        seats = self.api("GET", f"/screenings/{screening['id']}/seats")
        return {s["id"] for s in seats if s["is_occupied"]}

    def own(self, booking_id, token):
        return next(b for b in self.api("GET", "/bookings", token=token) if b["id"] == booking_id)

    def test_request_holds_seats_until_admin_confirms(self):
        _, _, screening = self.new_screening(9)
        seat_ids = [s["id"] for s in self.api("GET", f"/screenings/{screening['id']}/seats")][:2]
        total = self.free_seats(screening)
        booking = self.api("POST", "/bookings", {
            "screening_id": screening["id"], "seat_ids": seat_ids,
        }, self.viewer, 201)
        cancel_url = f"/bookings/{booking['id']}/cancel"
        status_url = f"/admin/bookings/{booking['id']}/status"

        # 1. Зритель отправляет заявку; повторное нажатие ничего не меняет.
        for _ in range(2):
            answer = self.api("PATCH", cancel_url, token=self.viewer)
            self.assertEqual(answer, {"id": booking["id"], "status": "cancel_requested"})
        self.assertEqual(self.own(booking["id"], self.viewer)["status"], "cancel_requested")
        mine = self.api("GET", "/bookings?status=cancel_requested", token=self.viewer)
        self.assertEqual([b["id"] for b in mine if b["screening_id"] == screening["id"]], [booking["id"]])
        self.api("GET", "/bookings?status=pending", token=self.viewer, expected=422)

        # 2. Администратор видит заявку в списке и в фильтре по статусу.
        waiting = self.api("GET", "/admin/bookings?status=cancel_requested", token=self.admin)
        self.assertIn(booking["id"], [b["id"] for b in waiting])
        self.assertTrue(all(b["status"] == "cancel_requested" for b in waiting))
        active = self.api("GET", "/admin/bookings?status=active", token=self.admin)
        self.assertNotIn(booking["id"], [b["id"] for b in active])

        # 3. Пока заявка ждёт, места заняты: схема зала, счётчики, новая бронь.
        self.assertEqual(self.occupied(screening), set(seat_ids))
        self.assertEqual(self.free_seats(screening), total - 2)
        listed, = self.api("GET", f"/admin/screenings?hall_id={screening['hall_id']}", token=self.admin)
        self.assertEqual(listed["occupied_seats"], 2)
        retry = {"screening_id": screening["id"], "seat_ids": seat_ids[:1]}
        self.api("POST", "/bookings", retry, self.maria, 409)

        # 4. Чужой зритель не может ни отменить, ни подтвердить.
        self.api("PATCH", cancel_url, token=self.maria, expected=404)
        self.api("PATCH", status_url, {"status": "cancelled"}, self.maria, 403)
        self.api("PATCH", status_url, {"status": "cancelled"}, self.viewer, 403)
        self.api("PATCH", status_url, {"status": "cancel_requested"}, self.admin, 422)
        self.api("PATCH", status_url, {"status": "completed"}, self.admin, 409)
        self.assertEqual(self.own(booking["id"], self.viewer)["status"], "cancel_requested")

        # 5. Подтверждение администратора освобождает места.
        confirmed = self.api("PATCH", status_url, {"status": "cancelled"}, self.admin)
        self.assertEqual(confirmed, {"id": booking["id"], "status": "cancelled"})
        self.assertEqual(self.own(booking["id"], self.viewer)["status"], "cancelled")
        self.assertEqual(self.occupied(screening), set())
        self.assertEqual(self.free_seats(screening), total)

        # Повторы после итогового статуса — понятный 409, а не ошибка сервера.
        self.api("PATCH", status_url, {"status": "cancelled"}, self.admin, 409)
        self.api("PATCH", cancel_url, token=self.viewer, expected=409)
        self.api("POST", "/bookings", retry, self.maria, 201)

    def test_request_not_confirmed_before_start(self):
        # Правило: заявку подтверждают только до начала сеанса. Не успели —
        # бронь остаётся действующей, места заняты, после конца сеанса её завершают.
        _, _, screening = self.new_screening(11)
        seat = self.api("GET", f"/screenings/{screening['id']}/seats")[0]["id"]
        booking = self.api("POST", "/bookings", {
            "screening_id": screening["id"], "seat_ids": [seat],
        }, self.viewer, 201)
        self.api("PATCH", f"/bookings/{booking['id']}/cancel", token=self.viewer)
        status_url = f"/admin/bookings/{booking['id']}/status"

        def move(starts, ends):
            with self.db() as conn:
                conn.execute(
                    f"UPDATE screenings SET starts_at = localtimestamp + interval '{starts}', "
                    f"end_at = localtimestamp + interval '{ends}' WHERE id = %s",
                    (screening["id"],),
                )

        move("-30 minutes", "30 minutes")  # сеанс идёт
        self.api("PATCH", status_url, {"status": "cancelled"}, self.admin, 409)
        self.api("PATCH", status_url, {"status": "completed"}, self.admin, 409)
        self.api("PATCH", f"/bookings/{booking['id']}/cancel", token=self.viewer, expected=409)
        self.assertEqual(self.occupied(screening), {seat})

        move("-2 hours", "-1 hour")  # сеанс закончился
        self.api("PATCH", status_url, {"status": "cancelled"}, self.admin, 409)
        done = self.api("PATCH", status_url, {"status": "completed"}, self.admin)
        self.assertEqual(done["status"], "completed")

    def test_viewer_cannot_request_after_start(self):
        _, _, screening = self.new_screening(13)
        seat = self.api("GET", f"/screenings/{screening['id']}/seats")[0]["id"]
        booking = self.api("POST", "/bookings", {
            "screening_id": screening["id"], "seat_ids": [seat],
        }, self.viewer, 201)
        with self.db() as conn:
            conn.execute(
                "UPDATE screenings SET starts_at = localtimestamp - interval '1 minute' WHERE id = %s",
                (screening["id"],),
            )
        self.api("PATCH", f"/bookings/{booking['id']}/cancel", token=self.viewer, expected=409)
        self.assertEqual(self.own(booking["id"], self.viewer)["status"], "active")
        self.api("PATCH", "/bookings/999999/cancel", token=self.viewer, expected=404)

    def test_database_rejects_wrong_transitions(self):
        _, _, screening = self.new_screening(15)
        seat = self.api("GET", f"/screenings/{screening['id']}/seats")[0]["id"]
        booking = self.api("POST", "/bookings", {
            "screening_id": screening["id"], "seat_ids": [seat],
        }, self.viewer, 201)
        self.api("PATCH", f"/bookings/{booking['id']}/cancel", token=self.viewer)
        with self.db() as conn:
            with self.assertRaises(RaiseException):
                conn.execute("UPDATE bookings SET status = 'active' WHERE id = %s", (booking["id"],))
            conn.rollback()
        with self.db() as conn:
            # Место из заявки на отмену триггер тоже считает занятым.
            other = conn.execute(
                "INSERT INTO bookings (user_id, screening_id) VALUES (3, %s) RETURNING id",
                (screening["id"],),
            ).fetchone()["id"]
            with self.assertRaises(RaiseException):
                conn.execute("INSERT INTO booking_seats VALUES (%s, %s)", (other, seat))
            conn.rollback()
        self.assertEqual(self.own(booking["id"], self.viewer)["status"], "cancel_requested")


class HallChangeTest(ApiCase):
    def setUp(self):
        self.movie = self.api("POST", "/admin/movies", {
            "title": self._testMethodName, "duration_minutes": 60,
        }, self.admin, 201)

    def hall(self, name, rows=2, seats_per_row=3):
        return self.api("POST", "/admin/halls", {
            "name": f"{self._testMethodName} {name}", "rows": rows, "seats_per_row": seats_per_row,
        }, self.admin, 201)

    def at(self, hour, minute=0):
        return f"{self.tomorrow}T{hour:02d}:{minute:02d}:00"

    def screening(self, hall, hour):
        return self.api("POST", "/admin/screenings", {
            "movie_id": self.movie["id"], "hall_id": hall["id"], "starts_at": self.at(hour),
        }, self.admin, 201)

    def get(self, screening):
        listed = self.api("GET", f"/admin/screenings?movie_id={self.movie['id']}", token=self.admin)
        return next(s for s in listed if s["id"] == screening["id"])

    def test_change_hall_and_time(self):
        hall_a, hall_b = self.hall("A"), self.hall("B", rows=3, seats_per_row=4)
        blocker = self.screening(hall_b, 12)
        moved = self.screening(hall_a, 10)
        url = f"/admin/screenings/{moved['id']}"

        # Свободный слот в другом зале — зал меняется, время сохраняется.
        result = self.api("PATCH", url, {"hall_id": hall_b["id"]}, self.admin)
        self.assertEqual((result["hall_id"], result["hall_name"]), (hall_b["id"], hall_b["name"]))
        self.assertEqual((result["starts_at"], result["end_at"]), (moved["starts_at"], moved["end_at"]))
        self.assertEqual(result["total_seats"], 12)
        self.assertEqual(len(self.api("GET", f"/screenings/{moved['id']}/seats")), 12)

        # В зале B на 12:30 пересечение, в зале A — нет: проверяется новая пара.
        self.api("PATCH", url, {"starts_at": self.at(12, 30)}, self.admin, 409)
        self.assertEqual(self.get(moved), result)
        both = self.api("PATCH", url, {
            "hall_id": hall_a["id"], "starts_at": self.at(12, 30), "price": 999,
        }, self.admin)
        self.assertEqual((both["hall_id"], both["hall_name"], both["starts_at"], both["price"]),
                         (hall_a["id"], hall_a["name"], self.at(12, 30), 999))

        # Отказ не сохраняет ни цену, ни время, ни зал.
        self.api("PATCH", url, {"hall_id": hall_b["id"], "price": 111}, self.admin, 409)
        self.api("PATCH", url, {"hall_id": 999999999, "price": 111}, self.admin, 404)
        self.api("PATCH", url, {"hall_id": 0}, self.admin, 422)
        self.assertEqual(self.get(moved), both)
        self.assertEqual(self.get(blocker)["hall_id"], hall_b["id"])

    def test_bookings_block_hall_change(self):
        hall_a, hall_b = self.hall("A"), self.hall("B")
        screening = self.screening(hall_a, 10)
        url = f"/admin/screenings/{screening['id']}"
        seat = self.api("GET", f"/screenings/{screening['id']}/seats")[0]
        booking = self.api("POST", "/bookings", {
            "screening_id": screening["id"], "seat_ids": [seat["id"]],
        }, self.viewer, 201)
        change = {"hall_id": hall_b["id"], "starts_at": self.at(15), "price": 500}

        # active и cancel_requested удерживают места — зал менять нельзя, ничего не сохраняется.
        for _ in ("active", "cancel_requested"):
            status, body = self.request("PATCH", url, change, self.admin)
            self.assertEqual(status, 409)
            self.assertIn("бронирования", body["detail"])
            self.assertEqual(self.get(screening), screening | {"occupied_seats": 1})
            self.api("PATCH", f"/bookings/{booking['id']}/cancel", token=self.viewer)

        # Время и цену при бронированиях менять по-прежнему можно.
        same_hall = self.api("PATCH", url, {"starts_at": self.at(11), "price": 400}, self.admin)
        self.assertEqual((same_hall["hall_id"], same_hall["price"]), (hall_a["id"], 400))

        # После подтверждения отмены зал меняется; отменённая бронь хранит свои места и зал.
        self.api("PATCH", f"/admin/bookings/{booking['id']}/status", {"status": "cancelled"}, self.admin)
        moved = self.api("PATCH", url, change, self.admin)
        self.assertEqual((moved["hall_id"], moved["hall_name"], moved["starts_at"], moved["price"],
                          moved["occupied_seats"]),
                         (hall_b["id"], hall_b["name"], self.at(15), 500, 0))
        own = next(b for b in self.api("GET", "/bookings", token=self.viewer) if b["id"] == booking["id"])
        self.assertEqual((own["status"], own["hall_name"], own["seats"][0]["id"], own["price_per_seat"]),
                         ("cancelled", hall_a["name"], seat["id"], 350))
        ticket = self.api("GET", f"/admin/tickets/{booking['ticket_code']}", token=self.admin)
        self.assertEqual(ticket["hall_name"], hall_a["name"])
        self.assertFalse(any(s["is_occupied"] for s in self.api("GET", f"/screenings/{screening['id']}/seats")))

        # Старый зал без сеансов, но с историей броней: понятный 409 вместо ошибки сервера.
        self.api("PUT", f"/admin/halls/{hall_a['id']}", {
            "name": hall_a["name"], "rows": 1, "seats_per_row": 1,
        }, self.admin, 409)
        self.api("DELETE", f"/admin/halls/{hall_a['id']}", token=self.admin, expected=409)

    def test_completed_booking_and_started_screening(self):
        hall_a, hall_b = self.hall("A"), self.hall("B")
        screening = self.screening(hall_a, 10)
        url = f"/admin/screenings/{screening['id']}"
        seat = self.api("GET", f"/screenings/{screening['id']}/seats")[0]["id"]
        booking = self.api("POST", "/bookings", {
            "screening_id": screening["id"], "seat_ids": [seat],
        }, self.viewer, 201)
        with self.db() as conn:
            conn.execute("UPDATE bookings SET status = 'completed' WHERE id = %s", (booking["id"],))
        self.api("PATCH", url, {"hall_id": hall_b["id"]}, self.admin, 409)

        empty = self.screening(hall_a, 14)
        with self.db() as conn:
            conn.execute(
                "UPDATE screenings SET starts_at = localtimestamp - interval '5 minutes' WHERE id = %s",
                (empty["id"],),
            )
        self.api("PATCH", f"/admin/screenings/{empty['id']}", {"hall_id": hall_b["id"]}, self.admin, 409)
        self.assertEqual(self.get(empty)["hall_id"], hall_a["id"])
