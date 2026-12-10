import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import type { ActiveMatch, MatchResult } from '@worduel/shared';
import { getWordDefinition } from '@worduel/shared/dictionary';
import { Board, Button, GuessFeedback, Header, Keypad } from './components';
import { deleteAt, isCompleteDraft, moveCursor, toSlots, typeLetterAt } from './draft';
import { hapticError, hapticSubmit } from './haptics';
import { styles as s } from './styles';

type Props = {
  state: ActiveMatch | MatchResult;
  deadline: number;
  tileSize: number;
  pending: boolean;
  restoring: boolean;
  pendingMessage: string;
  error: string;
  clearError: () => void;
  onSubmit: (matchId: string, id: string, word: string) => Promise<'accepted' | 'rejected' | 'unknown'>;
  onRefresh: (matchId: string) => Promise<boolean>;
  onDone: () => void;
  onViewJournal?: () => void;
};

const resultBadges = {
  win: 'WIN',
  loss: 'LOSS',
  draw: 'DRAW',
  no_winner: 'NO WINNER',
};

const resultTitles = {
  win: 'You won',
  loss: 'Your opponent won',
  draw: 'The duel ended in a draw',
  no_winner: 'Duel ended without a winner',
};

const resultReasons = {
  solved: 'The winning word was found.',
  exhausted: 'Both players used all six attempts. The server compared the best guesses.',
  deadline: 'Time expired. The server compared the best guesses.',
  forfeit: 'A player’s reconnect window expired.',
  abandoned: 'Both players disconnected.',
};

export function LiveDuel({ state, deadline, tileSize, pending, restoring, pendingMessage, error, clearError, onSubmit, onRefresh, onDone, onViewJournal }: Props) {
  const [now, setNow] = useState(Date.now);
  const [draft, setDraft] = useState('');
  const [cursor, setCursor] = useState(0);
  const [message, setMessage] = useState('');
  const retry = useRef<{ id: string; word: string; attempt: number } | null>(null);
  const submitting = useRef(false);
  const requestedDeadline = useRef<number | null>(null);
  const remaining = Math.max(0, Math.ceil((deadline - now) / 1000));
  const active = state.phase === 'active';
  const settleAtZero = useEffectEvent(() => { void onRefresh(state.matchId); });

  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, [active]);

  useEffect(() => {
    if (!active || pending || restoring || remaining !== 0 || requestedDeadline.current === deadline) return;
    requestedDeadline.current = deadline;
    settleAtZero();
  }, [active, deadline, pending, restoring, remaining]);

  if (state.phase === 'completed') {
    const answerDefinition = getWordDefinition(state.answer);
    const title = state.reason === 'solved' && state.winner
      ? state.outcome === 'win'
        ? `Solved in ${state.winner.guessesCount} ${state.winner.guessesCount === 1 ? 'guess' : 'guesses'}`
        : `${state.winner.nickname} solved in ${state.winner.guessesCount} ${state.winner.guessesCount === 1 ? 'guess' : 'guesses'}`
      : resultTitles[state.outcome];
    const ownCount = state.guesses.length;
    const oppCount = state.opponent.guessesCount;
    const guessSummary = `You: ${ownCount} ${ownCount === 1 ? 'guess' : 'guesses'} · ${state.opponent.nickname}: ${oppCount} ${oppCount === 1 ? 'guess' : 'guesses'}`;

    return (
      <>
        <Header title="Result" onBack={onDone} />
        <View style={s.resultContent}>
          <View style={s.resultBadge}>
            <Text style={s.resultBadgeText}>{resultBadges[state.outcome]}</Text>
          </View>
          <Text style={s.resultTitle}>{title}</Text>
          <Text style={[s.body, { marginBottom: 0 }]}>
            {`${resultReasons[state.reason]}\n${guessSummary}`}
          </Text>
          <View style={s.resultWord}>
            <Text style={s.resultWordLabel}>ANSWER</Text>
            <Text style={s.resultWordText}>{state.answer}</Text>
            {!!answerDefinition && (
              <Text style={s.wordDefinition}>{answerDefinition}</Text>
            )}
          </View>
          <View style={s.resultGridPreview}>
            <Board guesses={state.guesses} compact journal />
            {state.guesses.length > 0 && <GuessFeedback guesses={state.guesses} inline />}
          </View>
          <View style={s.resultActions}>
            <Button label="Back to home" onPress={onDone} />
            {onViewJournal && (
              <Button label="View your journal" secondary onPress={onViewJournal} />
            )}
          </View>
        </View>
      </>
    );
  }

  const attempt = state.guesses.length;
  const outOfAttempts = attempt >= 6;
  const editingLocked = pending || restoring || outOfAttempts || remaining === 0;
  const acceptedByPush = retry.current !== null && attempt > retry.current.attempt;

  async function onKey(key: string) {
    if (editingLocked || submitting.current || Date.now() >= deadline) return;
    setMessage('');
    clearError();
    if (acceptedByPush) {
      retry.current = null;
      setDraft('');
      setCursor(0);
    }
    if (key !== 'ENTER') {
      if (retry.current) {
        hapticError();
        setMessage('Press ENTER to retry your last guess.');
        return;
      }
      if (key === 'DELETE') {
        const { nextCurrent, nextCursor } = deleteAt(draft, cursor);
        setDraft(nextCurrent);
        setCursor(nextCursor);
      } else {
        const { nextCurrent, nextCursor } = typeLetterAt(draft, cursor, key);
        setDraft(nextCurrent);
        setCursor(nextCursor);
      }
      return;
    }
    if (acceptedByPush || !isCompleteDraft(draft)) {
      hapticError();
      setMessage('Enter all five letters first.');
      return;
    }
    const word = toSlots(draft);
    const submission = retry.current ?? { id: randomUUID(), word, attempt };
    retry.current = submission;
    submitting.current = true;
    try {
      const result = await onSubmit(state.matchId, submission.id, submission.word);
      if (result !== 'unknown') retry.current = null;
      if (result === 'accepted') {
        hapticSubmit();
        setDraft('');
        setCursor(0);
      } else if (result === 'rejected') {
        hapticError();
      }
    } finally {
      submitting.current = false;
    }
  }

  const opponentGuesses = state.opponent.feedback.map((marks) => ({ word: '', marks }));
  const status = error || (restoring ? 'Restoring the duel…' : '') || pendingMessage || message ||
    (remaining === 0 ? 'Waiting for the result.' : outOfAttempts ? 'Your opponent can still play.' : '');

  return (
    <>
      <Header title="The duel" />
      <View style={s.matchBar}>
        <View>
          <Text style={s.matchLabel}>TIME LEFT</Text>
          <Text style={s.timer}>{Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}</Text>
        </View>
        <View style={s.opponent}>
          <View>
            <Text style={s.matchLabel}>OPPONENT</Text>
            <Text style={s.opponentName}>{state.opponent.nickname}</Text>
            <Text style={s.opponentHint}>{state.opponent.connected ? 'Letters hidden' : 'Reconnecting…'}</Text>
          </View>
          <Board guesses={opponentGuesses} compact />
        </View>
      </View>
      <View style={s.gameBoardArea}>
        <View style={s.boardWrap}>
          <Board
            guesses={state.guesses}
            current={outOfAttempts || acceptedByPush ? '' : draft}
            cursor={outOfAttempts || acceptedByPush || editingLocked ? undefined : cursor}
            onSelectTile={editingLocked ? undefined : (col) => setCursor(col)}
            tileSize={tileSize}
          />
        </View>
        <View style={[s.messageBox, s.matchMessageBox]}>
          <Text accessibilityLiveRegion="polite" style={error ? s.error : s.body}>{status || ' '}</Text>
        </View>
      </View>
      {!outOfAttempts && remaining > 0 ? (
        <Keypad
          guesses={state.guesses}
          cursor={cursor}
          onMoveCursor={(delta) => setCursor((c) => moveCursor(c, delta))}
          feedback={<GuessFeedback guesses={state.guesses} />}
          onKey={(key) => { void onKey(key); }}
        />
      ) : (
        <GuessFeedback guesses={state.guesses} inline />
      )}
      {remaining === 0 && error && (
        <Button label="Check result" disabled={pending || restoring} onPress={() => { void onRefresh(state.matchId); }} />
      )}
    </>
  );
}
