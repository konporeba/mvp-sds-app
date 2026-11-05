-- A third kind of room: the general hall (sala ogólna), where the day starts with coffee and
-- breakfast. Its screen lists every active participant regardless of group so a caregiver can
-- check everyone's attendance in one place.
--
-- Nothing else changes in the database. A hall is not a workshop, so the existing checks keep it
-- out of the rotation plan and out of caregiver assignment (rotation_room_not_workshop,
-- profile_room_not_workshop), and set_attendance still stores every mark in the participant's
-- own rotation workshop: the hall screen sends that workshop, not the hall.

alter type public.room_kind add value if not exists 'general';
