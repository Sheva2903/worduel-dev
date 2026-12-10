import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Guess, HistoryEntry, SoloResultInput, SoloResultReceipt, Statistics } from '@worduel/shared';
import type { Pool } from 'pg';
import { HttpError, readJson, requireGuest, sendHttpError, sendJson } from './guest.js';

const completedGames = `
  SELECT game_id AS id, 'solo' AS mode, outcome, completed_at
  FROM single_player_results WHERE guest_id = $1
  UNION ALL
  SELECT matches.id, 'duel', CASE
    WHEN matches.outcome = 'abandoned' THEN 'no_winner'
    WHEN winner_id IS NULL THEN 'draw'
    WHEN winner_id = $1 THEN 'win'
    ELSE 'loss'
  END, finished_at
  FROM matches JOIN match_participants ON match_participants.match_id = matches.id
  WHERE match_participants.guest_id = $1 AND finished_at IS NOT NULL`;

type HistoryRow = {
  id: string;
  mode: 'solo' | 'duel';
  outcome: HistoryEntry['outcome'];
  completedAt: Date;
  answer: string | null;
  guesses: Guess[] | null;
  winnerNickname: string | null;
  winnerGuesses: number | null;
  solved: boolean | null;
  opponentNickname: string | null;
};

function soloResult(input: unknown): SoloResultInput {
  if (input && typeof input === 'object' && 'outcome' in input && 'completedAt' in input &&
      (input.outcome === 'win' || input.outcome === 'loss') && typeof input.completedAt === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(input.completedAt)) {
    const date = new Date(input.completedAt);
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 19) === input.completedAt.slice(0, 19)) {
      return { outcome: input.outcome, completedAt: date.toISOString() };
    }
  }
  throw new HttpError(400, 'INVALID_INPUT', 'Send a win or loss with a valid UTC completion timestamp.');
}

async function upload(pool: Pool, request: IncomingMessage, response: ServerResponse, playerId: string, id: string) {
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) {
    throw new HttpError(400, 'INVALID_INPUT', 'Send a valid game ID.');
  }
  const gameId = id.toLowerCase();
  const { outcome, completedAt } = soloResult(await readJson(request));
  const inserted = await pool.query(`INSERT INTO single_player_results (game_id, guest_id, outcome, completed_at)
    VALUES ($1, $2, $3, $4) ON CONFLICT (game_id) DO NOTHING`, [gameId, playerId, outcome, completedAt]);
  if (!inserted.rowCount) {
    const { rows: [existing] } = await pool.query<{ guest_id: string; outcome: string; completed_at: Date }>(
      'SELECT guest_id, outcome, completed_at FROM single_player_results WHERE game_id = $1', [gameId]);
    if (existing.guest_id !== playerId) throw new HttpError(403, 'FORBIDDEN', 'This game belongs to another guest.');
    if (existing.outcome !== outcome || existing.completed_at.toISOString() !== completedAt) {
      throw new HttpError(409, 'ID_CONFLICT', 'This game ID was already used for a different result.');
    }
  }
  const receipt: SoloResultReceipt = { gameId, outcome };
  sendJson(response, inserted.rowCount ? 201 : 200, receipt);
}

export async function handleHistoryRequest(pool: Pool, request: IncomingMessage, response: ServerResponse): Promise<boolean> {
  const path = request.url?.split('?', 1)[0] ?? '';
  const uploadPath = request.method === 'PUT' ? /^\/single-player-results\/([^/]+)$/.exec(path) : null;
  if (!uploadPath && !(request.method === 'GET' && (path === '/history' || path === '/statistics'))) return false;

  try {
    const { playerId } = await requireGuest(pool, request);
    if (uploadPath) {
      await upload(pool, request, response, playerId, uploadPath[1]);
    } else if (path === '/history') {
      const { rows } = await pool.query<HistoryRow>(
        `SELECT id, mode, outcome, completed_at AS "completedAt",
          answer, guesses, "winnerNickname", "winnerGuesses", solved, "opponentNickname"
        FROM (
          SELECT game_id AS id, 'solo' AS mode, outcome, completed_at,
            NULL::text AS answer,
            NULL::json AS guesses,
            NULL::text AS "winnerNickname",
            NULL::int AS "winnerGuesses",
            NULL::boolean AS solved,
            NULL::text AS "opponentNickname"
          FROM single_player_results WHERE guest_id = $1
          UNION ALL
          SELECT matches.id, 'duel',
            CASE
              WHEN matches.outcome = 'abandoned' THEN 'no_winner'
              WHEN matches.winner_id IS NULL THEN 'draw'
              WHEN matches.winner_id = $1 THEN 'win'
              ELSE 'loss'
            END,
            matches.finished_at,
            matches.target AS answer,
            COALESCE(
              (SELECT json_agg(json_build_object('word', s.word, 'marks', s.feedback) ORDER BY s.attempt)
               FROM submissions s WHERE s.match_id = matches.id AND s.guest_id = $1),
              '[]'::json
            ) AS guesses,
            (SELECT mp.nickname FROM match_participants mp
             WHERE mp.match_id = matches.id AND mp.guest_id = matches.winner_id) AS "winnerNickname",
            CASE WHEN matches.winner_id IS NULL THEN NULL ELSE
              (SELECT count(*)::int FROM submissions s
               WHERE s.match_id = matches.id AND s.guest_id = matches.winner_id)
            END AS "winnerGuesses",
            (matches.outcome = 'solved') AS solved,
            (SELECT mp.nickname FROM match_participants mp
             WHERE mp.match_id = matches.id AND mp.guest_id <> $1 LIMIT 1) AS "opponentNickname"
          FROM matches JOIN match_participants ON match_participants.match_id = matches.id
          WHERE match_participants.guest_id = $1 AND matches.finished_at IS NOT NULL
        ) AS games
        ORDER BY completed_at DESC, id`, [playerId]);
      const history: HistoryEntry[] = rows.map((row) => {
        if (row.mode === 'solo') {
          return {
            id: row.id,
            mode: 'solo',
            outcome: row.outcome as 'win' | 'loss',
            completedAt: row.completedAt.toISOString(),
          };
        }
        return {
          id: row.id,
          mode: 'duel',
          outcome: row.outcome,
          completedAt: row.completedAt.toISOString(),
          ...(row.answer !== null ? { answer: row.answer } : {}),
          ...(row.guesses !== null ? { guesses: row.guesses } : {}),
          ...(row.winnerNickname !== null ? { winnerNickname: row.winnerNickname } : {}),
          ...(row.winnerGuesses !== null ? { winnerGuesses: row.winnerGuesses } : {}),
          ...(row.solved !== null ? { solved: row.solved } : {}),
          ...(row.opponentNickname !== null ? { opponentNickname: row.opponentNickname } : {}),
        };
      });
      sendJson(response, 200, history);
    } else {
      const { rows: [counts] } = await pool.query<Statistics>(`SELECT count(*)::int AS "gamesPlayed",
        (count(*) FILTER (WHERE outcome = 'win'))::int AS wins,
        (count(*) FILTER (WHERE outcome = 'loss'))::int AS losses
        FROM (${completedGames}) AS games`, [playerId]);
      sendJson(response, 200, counts);
    }
  } catch (error) {
    sendHttpError(request, response, error);
  }
  return true;
}
