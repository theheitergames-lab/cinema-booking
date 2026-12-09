-- =====================================================================
-- Физическая модель данных: ИС онлайн-бронирования мест в кинотеатре
-- СУБД: PostgreSQL 13+
-- Запуск: createdb cinema && psql -d cinema -f cinema_schema.sql
-- =====================================================================

-- чтобы скрипт можно было запускать повторно
DROP TABLE IF EXISTS booking_seats, bookings, screenings, seats, halls, movies, users CASCADE;
DROP FUNCTION IF EXISTS check_seat_free() CASCADE;
DROP FUNCTION IF EXISTS check_booking_status() CASCADE;
DROP FUNCTION IF EXISTS set_booking_price() CASCADE;

-- ---------- Пользователи ----------
-- гость после регистрации становится viewer, admin заводится вручную
CREATE TABLE users (
    id            SERIAL PRIMARY KEY,
    name          VARCHAR(100) NOT NULL,
    email         VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role          VARCHAR(20)  NOT NULL DEFAULT 'viewer'
                  CHECK (role IN ('viewer', 'admin'))
);

-- уникальность email без учёта регистра
CREATE UNIQUE INDEX idx_users_email_lower ON users (lower(email));

-- ---------- Фильмы ----------
CREATE TABLE movies (
    id               SERIAL PRIMARY KEY,
    title            VARCHAR(255) NOT NULL,
    description      TEXT,
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
    age_rating       VARCHAR(5) CHECK (age_rating IN ('0+', '6+', '12+', '16+', '18+')),
    genre            VARCHAR(50),
    poster_path      VARCHAR(500)   -- путь к файлу в каталоге постеров на сервере
);

-- ---------- Залы ----------
CREATE TABLE halls (
    id   SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE
);

-- ---------- Места в зале ----------
CREATE TABLE seats (
    id          SERIAL PRIMARY KEY,
    hall_id     INTEGER NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
    row_number  INTEGER NOT NULL CHECK (row_number > 0),
    seat_number INTEGER NOT NULL CHECK (seat_number > 0),
    UNIQUE (hall_id, row_number, seat_number)
);

-- ---------- Сеансы ----------
CREATE TABLE screenings (
    id        SERIAL PRIMARY KEY,
    movie_id  INTEGER   NOT NULL REFERENCES movies(id),
    hall_id   INTEGER   NOT NULL REFERENCES halls(id),
    starts_at TIMESTAMP NOT NULL,
    end_at    TIMESTAMP NOT NULL,
    price     INTEGER   NOT NULL DEFAULT 350 CHECK (price >= 0),
    CHECK (end_at > starts_at)
);
-- пересечение сеансов в одном зале проверяет backend

-- ---------- Бронирования ----------
CREATE TABLE bookings (
    id           SERIAL PRIMARY KEY,
    user_id      INTEGER     NOT NULL REFERENCES users(id),
    screening_id INTEGER     NOT NULL REFERENCES screenings(id),
    created_at   TIMESTAMP   NOT NULL DEFAULT now(),
    ticket_code  UUID        NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    price_per_seat INTEGER   NOT NULL CHECK (price_per_seat >= 0),
    -- active — действует; cancel_requested — зритель запросил отмену, места
    -- заняты до решения администратора; cancelled, completed — итоговые статусы
    status       VARCHAR(20) NOT NULL DEFAULT 'active'
                 CONSTRAINT bookings_status_check
                 CHECK (status IN ('active', 'cancel_requested', 'cancelled', 'completed'))
);

-- ---------- Места в бронировании (многие-ко-многим) ----------
CREATE TABLE booking_seats (
    booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    seat_id    INTEGER NOT NULL REFERENCES seats(id),
    PRIMARY KEY (booking_id, seat_id)
);


-- ---------- Индексы под частые запросы ----------
CREATE INDEX idx_screenings_movie   ON screenings(movie_id);
CREATE INDEX idx_screenings_hall    ON screenings(hall_id, starts_at);
CREATE INDEX idx_bookings_user      ON bookings(user_id);
CREATE INDEX idx_bookings_screening ON bookings(screening_id);
CREATE INDEX idx_booking_seats_seat ON booking_seats(seat_id);


-- Цена билета фиксируется в момент бронирования.
CREATE FUNCTION set_booking_price() RETURNS trigger AS $$
BEGIN
    SELECT price INTO NEW.price_per_seat FROM screenings WHERE id = NEW.screening_id;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_set_booking_price
BEFORE INSERT ON bookings
FOR EACH ROW EXECUTE FUNCTION set_booking_price();

-- ---------- Защита от двойного бронирования ----------
-- нельзя добавить место, если оно уже в действующей брони на этот же сеанс
-- (active или cancel_requested — заявка на отмену места не освобождает),
-- и нельзя взять место из другого зала
CREATE FUNCTION check_seat_free() RETURNS trigger AS $$
DECLARE
    v_screening INTEGER;
    v_hall      INTEGER;
BEGIN
    SELECT b.screening_id, sc.hall_id INTO v_screening, v_hall
    FROM bookings b
    JOIN screenings sc ON sc.id = b.screening_id
    WHERE b.id = NEW.booking_id;

    -- блокируем сеанс, чтобы две одновременные брони не проскочили
    PERFORM 1 FROM screenings WHERE id = v_screening FOR NO KEY UPDATE;

    IF NOT EXISTS (SELECT 1 FROM seats WHERE id = NEW.seat_id AND hall_id = v_hall) THEN
        RAISE EXCEPTION 'Место % не из зала этого сеанса', NEW.seat_id;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM booking_seats bs
        JOIN bookings b ON b.id = bs.booking_id
        WHERE bs.seat_id = NEW.seat_id
          AND b.screening_id = v_screening
          AND b.status IN ('active', 'cancel_requested')
    ) THEN
        RAISE EXCEPTION 'Место % уже забронировано на этот сеанс', NEW.seat_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_check_seat_free
BEFORE INSERT ON booking_seats
FOR EACH ROW EXECUTE FUNCTION check_seat_free();

-- допустимые переходы статуса брони:
--   active           -> cancel_requested, cancelled, completed
--   cancel_requested -> cancelled, completed
--   cancelled, completed — итоговые, вернуть бронь в действующие нельзя:
--   места могли успеть занять, а проверка триггера выше этого не увидит
CREATE FUNCTION check_booking_status() RETURNS trigger AS $$
BEGIN
    IF NEW.status = OLD.status THEN
        RETURN NEW;
    END IF;
    IF (OLD.status = 'active'
            AND NEW.status IN ('cancel_requested', 'cancelled', 'completed'))
       OR (OLD.status = 'cancel_requested'
            AND NEW.status IN ('cancelled', 'completed')) THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Бронь %: переход статуса % -> % запрещён', OLD.id, OLD.status, NEW.status;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_check_booking_status
BEFORE UPDATE OF status ON bookings
FOR EACH ROW EXECUTE FUNCTION check_booking_status();

-- Тестовые данные вынесены в docs/seed.sql

-- =====================================================================
-- Примеры запросов для backend
-- =====================================================================
-- Свободные места на сеанс 1:
-- SELECT s.id, s.row_number, s.seat_number
-- FROM seats s
-- JOIN screenings sc ON sc.hall_id = s.hall_id
-- WHERE sc.id = 1
--   AND s.id NOT IN (SELECT bs.seat_id
--                    FROM booking_seats bs
--                    JOIN bookings b ON b.id = bs.booking_id
--                    WHERE b.screening_id = 1
--                      AND b.status IN ('active', 'cancel_requested'))
-- ORDER BY s.row_number, s.seat_number;
--
-- Мои бронирования (user_id = 2):
-- SELECT b.id, m.title, sc.starts_at, h.name AS hall, b.status
-- FROM bookings b
-- JOIN screenings sc ON sc.id = b.screening_id
-- JOIN movies m ON m.id = sc.movie_id
-- JOIN halls h ON h.id = sc.hall_id
-- WHERE b.user_id = 2
-- ORDER BY sc.starts_at DESC;
--
-- Заявка зрителя на отмену (места остаются занятыми):
-- UPDATE bookings SET status = 'cancel_requested' WHERE id = 1;
-- Подтверждение администратором (места освобождаются):
-- UPDATE bookings SET status = 'cancelled' WHERE id = 1;
