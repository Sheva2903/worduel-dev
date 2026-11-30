ALTER TABLE room_seats ADD COLUMN disconnected_at timestamptz;

ALTER TABLE matches DROP CONSTRAINT matches_outcome_check;
ALTER TABLE matches ADD CHECK (outcome IN ('solved', 'exhausted', 'deadline', 'forfeit', 'abandoned'));
