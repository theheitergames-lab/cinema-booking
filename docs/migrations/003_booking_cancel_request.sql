-- Заявка зрителя на отмену брони с подтверждением администратора.
-- Добавляет статус cancel_requested: места такой брони остаются занятыми,
-- пока администратор не переведёт её в cancelled.
-- Данные не удаляются и не меняются. Скрипт можно запустить повторно.
-- Запуск: pgAdmin → база Cinema → Query Tool → открыть файл → Execute (F5).
BEGIN;

ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_status_check;
ALTER TABLE bookings ADD CONSTRAINT bookings_status_check
    CHECK (status IN ('active', 'cancel_requested', 'cancelled', 'completed'));

-- Место занято, если оно в брони active или cancel_requested на этот сеанс.
CREATE OR REPLACE FUNCTION check_seat_free() RETURNS trigger AS $$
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

-- Допустимые переходы: active -> cancel_requested / cancelled / completed,
-- cancel_requested -> cancelled / completed. Итоговые статусы не меняются.
CREATE OR REPLACE FUNCTION check_booking_status() RETURNS trigger AS $$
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

COMMIT;
