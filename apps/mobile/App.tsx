import { useEffect, useState } from 'react';
import {
  Alert,
  BackHandler,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { evaluateGuess, type Guess } from './game';
import { Board, Button, Header, Keypad } from './components';
import { colors as C } from './theme';
import { styles as s } from './styles';
import { demoAnswer, demoWords } from './prototypeData';

type Screen =
  | 'home'
  | 'nickname'
  | 'solo'
  | 'multiplayer'
  | 'lobby'
  | 'match'
  | 'result'
  | 'stats';
type Outcome = 'win' | 'loss' | 'draw';
type RecordItem = {
  mode: 'solo' | 'match';
  outcome: Outcome;
  attempts: number;
};

export default function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [nickname, setNickname] = useState('Player');
  const [nameInput, setNameInput] = useState('Player');
  const [mode, setMode] = useState<'solo' | 'match'>('solo');
  const [guesses, setGuesses] = useState<Guess[]>([]);
  const [current, setCurrent] = useState('');
  const [message, setMessage] = useState('');
  const [code, setCode] = useState('');
  const [roomCode, setRoomCode] = useState('PLAY42');
  const [opponent, setOpponent] = useState(false);
  const [ready, setReady] = useState(false);
  const [opponentReady, setOpponentReady] = useState(false);
  const [seconds, setSeconds] = useState(300);
  const [outcome, setOutcome] = useState<Outcome>('win');
  const [records, setRecords] = useState<RecordItem[]>([]);
  const [hasSolo, setHasSolo] = useState(false);
  const [soloSnapshot, setSoloSnapshot] = useState<{
    guesses: Guess[];
    current: string;
  }>({ guesses: [], current: '' });

  function goBack() {
    setMessage('');
    if (screen === 'solo') {
      setSoloSnapshot({ guesses, current });
      setHasSolo(true);
      setScreen('home');
    } else if (screen === 'match') {
      setScreen('home');
    } else if (screen === 'lobby') {
      setScreen('multiplayer');
    } else setScreen('home');
  }
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'home') return false;
      goBack();
      return true;
    });
    return () => listener.remove();
  });
  useEffect(() => {
    if (screen !== 'match') return;
    const timer = setInterval(
      () => setSeconds((value) => Math.max(value - 1, 0)),
      1000,
    );
    return () => clearInterval(timer);
  }, [screen]);
  useEffect(() => {
    if (screen === 'match' && seconds === 0) finish('draw', guesses.length);
  }, [seconds, screen]);

  function startGame(nextMode: 'solo' | 'match') {
    setMode(nextMode);
    setGuesses([]);
    setCurrent('');
    setMessage('');
    setSeconds(300);
    if (nextMode === 'solo') setHasSolo(true);
    setScreen(nextMode);
  }
  function finish(result: Outcome, attempts: number) {
    setOutcome(result);
    setRecords((previous) => [
      { mode, outcome: result, attempts },
      ...previous,
    ]);
    if (mode === 'solo') setHasSolo(false);
    setScreen('result');
  }
  function onKey(key: string) {
    setMessage('');
    if (guesses.length >= 6) {
      setMessage('No attempts left. Your opponent is still playing.');
      return;
    }
    if (key === 'DELETE') {
      setCurrent((value) => value.slice(0, -1));
      return;
    }
    if (key !== 'ENTER') {
      setCurrent((value) => (value.length < 5 ? value + key : value));
      return;
    }
    if (current.length !== 5) {
      setMessage('Enter all five letters first.');
      return;
    }
    if (!demoWords.has(current)) {
      setMessage('Not in the demo word list. Try CRANE or SLATE.');
      return;
    }
    const next = [
      ...guesses,
      { word: current, marks: evaluateGuess(current, demoAnswer) },
    ];
    setGuesses(next);
    setCurrent('');
    if (current === demoAnswer) finish('win', next.length);
    else if (next.length === 6 && mode === 'solo') finish('loss', next.length);
    else if (next.length === 6)
      setMessage('No attempts left. Your opponent is still playing.');
  }
  function createRoom() {
    setRoomCode('PLAY42');
    setOpponent(false);
    setOpponentReady(false);
    setReady(false);
    setMessage('');
    setScreen('lobby');
  }
  function joinRoom() {
    if (code.trim().toUpperCase() === 'FULL42') {
      setMessage('This room is full. Ask your friend for another code.');
      return;
    }
    if (code.trim().toUpperCase() !== 'PLAY42') {
      setMessage('Room not found. Try the demo code PLAY42.');
      return;
    }
    setRoomCode('PLAY42');
    setOpponent(true);
    setOpponentReady(false);
    setReady(false);
    setMessage('');
    setScreen('lobby');
  }
  function resetSolo() {
    if (!hasSolo) {
      startGame('solo');
      return;
    }
    if (Platform.OS === 'web') {
      if (
        globalThis.confirm(
          'Start a new game? Your current game will be replaced.',
        )
      )
        startGame('solo');
    } else
      Alert.alert('Start a new game?', 'Your current game will be replaced.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'New game', onPress: () => startGame('solo') },
      ]);
  }
  const opponentGuesses: Guess[] = guesses.length
    ? [
        {
          word: '',
          marks: ['absent', 'present', 'absent', 'correct', 'absent'],
        },
      ]
    : [];
  const isGame = screen === 'solo' || screen === 'match';

  return (
    <SafeAreaView style={s.safe}>
      <StatusBar style="dark" />
      <View style={s.flex}>
        <ScrollView
          contentContainerStyle={[s.page, isGame && s.gamePage]}
          keyboardShouldPersistTaps="handled"
        >
          {screen === 'home' && (
            <>
              <View style={s.homeTop}>
                <View accessibilityLabel="Worduel" style={s.brandMark}>
                  <View style={s.brandTile} />
                  <View style={s.brandTile} />
                  <View style={s.brandTile} />
                  <View style={s.brandTile} />
                  <View style={[s.brandTile, s.brandTileFilled]} />
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Edit nickname, ${nickname}`}
                  onPress={() => {
                    setNameInput(nickname);
                    setScreen('nickname');
                  }}
                  style={s.profile}
                >
                  <Text style={s.profileIcon}>
                    {nickname.charAt(0).toUpperCase()}
                  </Text>
                  <Text style={s.profileText}>{nickname}</Text>
                  <Text style={s.profileArrow}>⌄</Text>
                </Pressable>
              </View>
              <View style={s.homeMain}>
                <Text style={s.heroTitle}>
                  worduel<Text style={s.wordmarkDot}>.</Text>
                </Text>
                <Text style={s.homeSubtitle}>A word game for one or two.</Text>
                <View style={s.homeActions}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      hasSolo
                        ? (setGuesses(soloSnapshot.guesses),
                          setCurrent(soloSnapshot.current),
                          setMode('solo'),
                          setScreen('solo'))
                        : startGame('solo')
                    }
                    style={({ pressed }) => [
                      s.homePrimary,
                      pressed && s.pressed,
                    ]}
                  >
                    <Text style={s.homePrimaryText}>
                      {hasSolo ? 'Continue solo' : 'Play solo'}
                    </Text>
                    <Text style={s.homePrimaryDetail}>
                      Practice at your own pace
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setMessage('');
                      setScreen('multiplayer');
                    }}
                    style={({ pressed }) => [
                      s.homeSecondary,
                      pressed && s.pressed,
                    ]}
                  >
                    <Text style={s.homeSecondaryText}>Play with a friend</Text>
                    <Text style={s.homeSecondaryDetail}>
                      A five-minute duel
                    </Text>
                  </Pressable>
                </View>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => setScreen('stats')}
                style={s.homeFooter}
              >
                <Text style={s.homeFooterText}>Stats & history</Text>
                <Text style={s.homeFooterArrow}>→</Text>
              </Pressable>
            </>
          )}
          {screen === 'nickname' && (
            <>
              <Header title="Profile" onBack={goBack} />
              <View style={s.content}>
                <Text style={s.pageTitle}>Your nickname</Text>
                <Text style={s.body}>
                  Your friends will see this name in the lobby.
                </Text>
                <Text style={s.inputLabel}>NICKNAME</Text>
                <TextInput
                  accessibilityLabel="Nickname"
                  value={nameInput}
                  onChangeText={setNameInput}
                  maxLength={20}
                  style={s.input}
                  placeholder="Your nickname"
                  placeholderTextColor={C.muted}
                />
                <Button
                  label="Save nickname"
                  disabled={!nameInput.trim()}
                  onPress={() => {
                    setNickname(nameInput.trim());
                    setScreen('home');
                  }}
                />
              </View>
            </>
          )}
          {screen === 'multiplayer' && (
            <>
              <Header title="Play together" onBack={goBack} />
              <View style={s.content}>
                <Text style={s.pageTitle}>Play with a friend</Text>
                <Text style={s.body}>
                  Create a private room or join one with a code.
                </Text>
                <View style={s.callout}>
                  <Text style={s.calloutTitle}>Same word. Five minutes.</Text>
                  <Text style={s.calloutBody}>
                    Solve it first, or get the best guess before time runs out.
                  </Text>
                </View>
                <Button label="Create a room" onPress={createRoom} />
                <View style={s.divider}>
                  <View style={s.dividerLine} />
                  <Text style={s.dividerText}>OR JOIN A FRIEND</Text>
                  <View style={s.dividerLine} />
                </View>
                <Text style={s.inputLabel}>ROOM CODE</Text>
                <TextInput
                  accessibilityLabel="Room code"
                  value={code}
                  onChangeText={(value) => {
                    setCode(value.toUpperCase());
                    setMessage('');
                  }}
                  autoCapitalize="characters"
                  maxLength={6}
                  style={s.input}
                  placeholder="e.g. PLAY42"
                  placeholderTextColor={C.muted}
                />
                {!!message && (
                  <Text accessibilityLiveRegion="polite" style={s.error}>
                    {message}
                  </Text>
                )}
                <Button label="Join room" secondary onPress={joinRoom} />
                <Text style={s.hint}>Demo code: PLAY42</Text>
              </View>
            </>
          )}
          {screen === 'lobby' && (
            <>
              <Header title="Room" onBack={goBack} />
              <View style={s.content}>
                <Text style={s.pageTitle}>Waiting room</Text>
                <Text style={s.body}>Share the code with a friend.</Text>
                <View style={s.roomCode}>
                  <Text style={s.roomCodeLabel}>ROOM CODE</Text>
                  <Text
                    accessibilityLabel={`Room code ${roomCode.split('').join(' ')}`}
                    style={s.roomCodeText}
                  >
                    {roomCode}
                  </Text>
                </View>
                <Text style={s.sectionLabel}>
                  PLAYERS · {opponent ? '2' : '1'} / 2
                </Text>
                <View style={s.playerRow}>
                  <View style={s.avatar}>
                    <Text style={s.avatarText}>
                      {nickname.charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <View style={s.modeCopy}>
                    <Text style={s.playerName}>
                      {nickname} <Text style={s.you}>(you)</Text>
                    </Text>
                    <Text style={s.playerStatus}>● Connected</Text>
                  </View>
                  <Text style={[s.readyTag, ready && s.readyTagOn]}>
                    {ready ? 'READY' : 'NOT READY'}
                  </Text>
                </View>
                <View style={s.playerRow}>
                  <View style={[s.avatar, s.avatarOther]}>
                    <Text style={s.avatarText}>{opponent ? 'A' : '?'}</Text>
                  </View>
                  <View style={s.modeCopy}>
                    <Text style={s.playerName}>
                      {opponent ? 'Alex' : 'Waiting for a friend'}
                    </Text>
                    <Text style={s.playerStatus}>
                      {opponent ? '● Connected' : 'Share your room code'}
                    </Text>
                  </View>
                  {opponent && (
                    <Text style={[s.readyTag, opponentReady && s.readyTagOn]}>
                      {opponentReady ? 'READY' : 'NOT READY'}
                    </Text>
                  )}
                </View>
                <View style={s.lobbyActions}>
                  <Button
                    label={ready ? 'Cancel ready' : 'I’m ready'}
                    secondary={ready}
                    onPress={() => {
                      if (!ready && opponent && opponentReady)
                        startGame('match');
                      else setReady(!ready);
                    }}
                  />
                  {opponent && !opponentReady && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        if (ready) startGame('match');
                        else setOpponentReady(true);
                      }}
                      style={s.demoButton}
                    >
                      <Text style={s.demoButtonText}>
                        Simulate friend ready →
                      </Text>
                    </Pressable>
                  )}
                  {!opponent && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setOpponent(true)}
                      style={s.demoButton}
                    >
                      <Text style={s.demoButtonText}>
                        Simulate a friend joining →
                      </Text>
                    </Pressable>
                  )}
                  <Text style={s.hint}>
                    Opponent and room are simulated for this prototype.
                  </Text>
                </View>
              </View>
            </>
          )}
          {isGame && (
            <>
              <Header
                title={screen === 'solo' ? 'Solo practice' : 'The duel'}
                onBack={goBack}
              />
              {screen === 'match' ? (
                <View style={s.matchBar}>
                  <View>
                    <Text style={s.matchLabel}>TIME LEFT</Text>
                    <Text
                      style={s.timer}
                    >{`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}</Text>
                  </View>
                  <View style={s.opponent}>
                    <View>
                      <Text style={s.matchLabel}>OPPONENT</Text>
                      <Text style={s.opponentName}>
                        Alex <Text style={s.connected}>●</Text>
                      </Text>
                      <Text style={s.opponentHint}>Letters hidden</Text>
                    </View>
                    <Board guesses={opponentGuesses} compact />
                  </View>
                </View>
              ) : (
                <View style={s.gameIntro}>
                  <View />
                  <Pressable
                    accessibilityRole="button"
                    onPress={resetSolo}
                    style={s.newGame}
                  >
                    <Text style={s.newGameText}>New game</Text>
                  </Pressable>
                </View>
              )}
              <View style={s.boardWrap}>
                <Board guesses={guesses} current={current} />
              </View>
              <View style={s.messageBox}>
                <Text accessibilityLiveRegion="polite" style={s.error}>
                  {message || ' '}
                </Text>
              </View>
              <Keypad guesses={guesses} onKey={onKey} />
              {screen === 'match' && guesses.length === 6 && (
                <Button
                  secondary
                  label="Finish demo match"
                  onPress={() => finish('draw', guesses.length)}
                />
              )}
              <Text style={s.gameHint}>Demo words: CRANE, SLATE</Text>
            </>
          )}
          {screen === 'result' && (
            <>
              <Header title="Game complete" onBack={() => setScreen('home')} />
              <View style={s.resultContent}>
                <Text style={s.resultTitle}>
                  {outcome === 'win'
                    ? 'You won'
                    : outcome === 'draw'
                      ? 'Draw'
                      : 'Game over'}
                </Text>
                <Text style={s.resultSubtitle}>
                  {outcome === 'win'
                    ? `You found the word in ${guesses.length} ${guesses.length === 1 ? 'guess' : 'guesses'}.`
                    : outcome === 'draw'
                      ? 'This demo match ends in a draw.'
                      : 'Better luck next time.'}
                </Text>
                <View style={s.resultWord}>
                  <Text style={s.resultWordLabel}>THE WORD WAS</Text>
                  <Text style={s.resultWordText}>{demoAnswer}</Text>
                </View>
                <View style={s.resultActions}>
                  <Button
                    label={mode === 'solo' ? 'Play again' : 'Back to home'}
                    onPress={() =>
                      mode === 'solo' ? startGame('solo') : setScreen('home')
                    }
                  />
                  {mode === 'solo' && (
                    <Button
                      label="Back to home"
                      secondary
                      onPress={() => setScreen('home')}
                    />
                  )}
                </View>
              </View>
            </>
          )}
          {screen === 'stats' && (
            <>
              <Header title="Your stats" onBack={goBack} />
              <View style={s.content}>
                <Text style={s.pageTitle}>Stats & history</Text>
                <Text style={s.body}>Your completed games.</Text>
                <View style={s.statStrip}>
                  {[
                    { label: 'PLAYED', value: records.length },
                    {
                      label: 'WINS',
                      value: records.filter((r) => r.outcome === 'win').length,
                    },
                    {
                      label: 'LOSSES',
                      value: records.filter((r) => r.outcome === 'loss').length,
                    },
                  ].map((item) => (
                    <View key={item.label} style={s.stat}>
                      <Text style={s.statNumber}>{item.value}</Text>
                      <Text style={s.statLabel}>{item.label}</Text>
                    </View>
                  ))}
                </View>
                <Text style={s.sectionLabel}>RECENT GAMES</Text>
                {records.length ? (
                  records.map((record, index) => (
                    <View key={index} style={s.historyRow}>
                      <View
                        style={[
                          s.historyMark,
                          record.outcome === 'win' && s.historyWin,
                        ]}
                      >
                        <Text style={s.historyMarkText}>
                          {record.outcome === 'win'
                            ? 'W'
                            : record.outcome === 'draw'
                              ? 'D'
                              : 'L'}
                        </Text>
                      </View>
                      <View style={s.modeCopy}>
                        <Text style={s.playerName}>
                          {record.mode === 'solo'
                            ? 'Solo practice'
                            : 'The duel'}
                        </Text>
                        <Text style={s.playerStatus}>
                          {record.attempts}{' '}
                          {record.attempts === 1 ? 'guess' : 'guesses'}
                        </Text>
                      </View>
                      <Text style={s.historyOutcome}>
                        {record.outcome.toUpperCase()}
                      </Text>
                    </View>
                  ))
                ) : (
                  <View style={s.empty}>
                    <Text style={s.emptyTitle}>No games yet.</Text>
                    <Text style={s.emptyText}>
                      Completed games will appear here.
                    </Text>
                    <Button
                      label="Play solo"
                      secondary
                      onPress={() => startGame('solo')}
                    />
                  </View>
                )}
                <Text style={s.hint}>
                  Demo results last for this session only.
                </Text>
              </View>
            </>
          )}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}
