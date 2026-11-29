CREATE TABLE guests (
  id uuid PRIMARY KEY,
  nickname text NOT NULL CHECK (char_length(nickname) BETWEEN 1 AND 20),
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32)
);

CREATE TABLE rooms (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{6}$'),
  status text NOT NULL CHECK (status IN ('waiting', 'active', 'completed', 'closed')),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1)
);

CREATE TABLE room_seats (
  room_id uuid NOT NULL REFERENCES rooms (id),
  seat smallint NOT NULL CHECK (seat IN (1, 2)),
  guest_id uuid NOT NULL UNIQUE REFERENCES guests (id),
  ready boolean NOT NULL DEFAULT false,
  PRIMARY KEY (room_id, seat)
);

CREATE TABLE matches (
  id uuid PRIMARY KEY,
  room_id uuid NOT NULL UNIQUE REFERENCES rooms (id),
  target text NOT NULL,
  dictionary_version text NOT NULL,
  started_at timestamptz NOT NULL,
  deadline_at timestamptz NOT NULL CHECK (deadline_at > started_at),
  finished_at timestamptz,
  outcome text CHECK (outcome IN ('solved', 'exhausted', 'deadline')),
  winner_id uuid,
  CHECK ((finished_at IS NULL) = (outcome IS NULL))
);

CREATE TABLE match_participants (
  match_id uuid NOT NULL REFERENCES matches (id),
  guest_id uuid NOT NULL REFERENCES guests (id),
  seat smallint NOT NULL CHECK (seat IN (1, 2)),
  nickname text NOT NULL CHECK (char_length(nickname) BETWEEN 1 AND 20),
  PRIMARY KEY (match_id, guest_id),
  UNIQUE (match_id, seat)
);

ALTER TABLE matches ADD FOREIGN KEY (id, winner_id) REFERENCES match_participants (match_id, guest_id);

CREATE TABLE submissions (
  match_id uuid NOT NULL,
  guest_id uuid NOT NULL,
  submission_id uuid NOT NULL,
  word text NOT NULL,
  feedback jsonb NOT NULL,
  attempt integer NOT NULL CHECK (attempt > 0),
  accepted_at timestamptz NOT NULL,
  acknowledgement jsonb NOT NULL,
  PRIMARY KEY (guest_id, submission_id),
  UNIQUE (match_id, guest_id, attempt),
  FOREIGN KEY (match_id, guest_id) REFERENCES match_participants (match_id, guest_id)
);
