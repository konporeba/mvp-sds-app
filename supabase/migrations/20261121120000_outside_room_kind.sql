-- A fourth kind of room: activities outside the facility (zajęcia poza ŚDS), e.g. a pool, a
-- cinema or a trip. Participants go there through moves, like to a specialist; the room has its
-- own attendance screen listing everyone moved there today, so the caregiver who goes along marks
-- them there. Their marks are still stored in their own rotation workshop (set_attendance), never
-- in this room.
--
-- Nothing else changes in the database. Such a room is not a workshop, so the existing checks keep
-- it out of the rotation plan and out of caregiver assignment (rotation_room_not_workshop,
-- profile_room_not_workshop), and participant_moves accepts any active room.
--
-- On its own in this file: a new enum value cannot be used in the transaction that adds it.

alter type public.room_kind add value if not exists 'outside';
