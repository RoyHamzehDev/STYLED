-- Relax "wornOn is not in the future" by one day.
-- CURRENT_DATE is the database's date in UTC. A user in UTC+2 who logs "today" between midnight
-- and 2 a.m. local time sends a date that is still "tomorrow" in UTC, which the old check rejected.
-- Allowing CURRENT_DATE + 1 covers every time zone ahead of UTC (at most +14 h, so at most one day).
--
-- A constraint cannot be edited in place, so it is dropped and re-added under the same name
-- (the API maps that name to "The wear date cannot be in the future"). Both statements run in the
-- migration's transaction, so there is no moment without the rule. Relaxing a rule cannot make
-- existing rows invalid.
ALTER TABLE "OutfitWear" DROP CONSTRAINT "OutfitWear_wornOn_not_future";
ALTER TABLE "OutfitWear" ADD CONSTRAINT "OutfitWear_wornOn_not_future" CHECK ("wornOn" <= CURRENT_DATE + 1);
