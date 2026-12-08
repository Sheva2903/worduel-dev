ALTER TABLE rooms ADD COLUMN empty_since timestamptz;
ALTER TABLE match_participants ADD COLUMN result_left_at timestamptz;

UPDATE rooms SET empty_since = CURRENT_TIMESTAMP
WHERE status = 'waiting' AND NOT EXISTS (SELECT 1 FROM room_seats WHERE room_id = rooms.id);

CREATE INDEX rooms_recovery_idx ON rooms (id) WHERE status <> 'closed';
