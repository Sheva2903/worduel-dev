CREATE TABLE single_player_results (
  game_id uuid PRIMARY KEY,
  guest_id uuid NOT NULL REFERENCES guests (id),
  outcome text NOT NULL CHECK (outcome IN ('win', 'loss')),
  completed_at timestamptz NOT NULL
);

CREATE INDEX single_player_results_guest ON single_player_results (guest_id, completed_at DESC);
CREATE INDEX match_participants_guest ON match_participants (guest_id, match_id);
