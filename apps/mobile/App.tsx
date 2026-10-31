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
  useWindowDimensions,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { evaluateGuess, type Guess } from './game';
import { Board, Button, GuessFeedback, Header, Keypad } from './components';
import { colors as C } from './theme';
import { styles as s } from './styles';
import { demoAnswer, demoWords, sampleGames } from './prototypeData';

type Screen =
  | 'home'
  | 'nickname'
  | 'solo'
  | 'multiplayer'
  | 'lobby'
  | 'match'
  | 'result'
  | 'stats'
  | 'journalEntry';
type Outcome = 'win' | 'loss' | 'draw';
type RecordItem = {
  mode: 'solo' | 'match';
  outcome: Outcome;
  guesses: Guess[];
  answer: string;
  date: string;
};

export default function App() {
  const { width, height } = useWindowDimensions();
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
  const [records, setRecords] = useState<RecordItem[]>(() =>
    process.env.EXPO_PUBLIC_EMPTY_JOURNAL === '1'
      ? []
      : sampleGames.map(({ mode: sampleMode, words }) => ({
          mode: sampleMode,
          outcome: 'win',
          guesses: words.map((word) => ({
            word,
            marks: evaluateGuess(word, demoAnswer),
          })),
          answer: demoAnswer,
          date: new Date().toLocaleDateString(),
        })),
  );
  const [selectedRecord, setSelectedRecord] = useState<RecordItem | null>(null);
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
    } else if (screen === 'journalEntry') {
      setScreen('stats');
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
    if (screen === 'match' && seconds === 0) finish('draw', guesses);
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
  function finish(result: Outcome, completedGuesses: Guess[]) {
    setOutcome(result);
    setRecords((previous) => [
      {
        mode,
        outcome: result,
        guesses: completedGuesses,
        answer: demoAnswer,
        date: new Date().toLocaleDateString(),
      },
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
      setMessage('Word not found. Try another word.');
      return;
    }
    const next = [
      ...guesses,
      { word: current, marks: evaluateGuess(current, demoAnswer) },
    ];
    setGuesses(next);
    setCurrent('');
    if (current === demoAnswer) finish('win', next);
    else if (next.length === 6 && mode === 'solo') finish('loss', next);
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
      setMessage('Room not found. Check the code and try again.');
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
  const tileSize = Math.max(36, Math.min((Math.min(width, 480) - 60) / 5, (height - (screen === 'match' ? 380 : 310)) / 6, 64));
  const wins = records.filter((record) => record.outcome === 'win').length;
  const losses = records.filter((record) => record.outcome === 'loss').length;

  return (
    <SafeAreaView style={s.safe}>
      <StatusBar style="dark" />
      <View style={s.flex}>
        <ScrollView
          contentContainerStyle={[s.page, isGame && s.gamePage, screen === 'home' && s.homePage]}
          keyboardShouldPersistTaps="handled"
        >
          {screen === 'home' && (
            <>
              <View style={s.homeHero}>
                <View style={s.homeTop}>
                  <Text accessibilityRole="header" style={s.wordmark}>
                    worduel<Text style={s.wordmarkDot}>.</Text>
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Edit nickname, ${nickname}`}
                    onPress={() => {
                      setNameInput(nickname);
                      setScreen('nickname');
                    }}
                    style={s.profile}
                  >
                    <Text style={s.profileText}>{nickname}</Text>
                  </Pressable>
                </View>
              </View>
              <View style={s.homeMain}>
                <View style={s.homeMark} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  {'WORDS'.split('').map((letter) => (
                    <View key={letter} style={s.homeMarkTile}>
                      <Text style={s.homeMarkLetter}>{letter}</Text>
                    </View>
                  ))}
                </View>
                <View style={s.homeModes}>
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
                      s.homeMode,
                      pressed && s.pressed,
                    ]}
                  >
                    <View style={s.modeCopy}>
                      <Text style={s.homeModeText}>
                        {hasSolo ? 'Continue solo' : 'Play solo'}
                      </Text>
                      <Text style={s.homeModeDetail}>1 player</Text>
                    </View>
                    <Text style={s.homeActionArrow}>→</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setMessage('');
                      setScreen('multiplayer');
                    }}
                    style={({ pressed }) => [
                      s.homeMode,
                      pressed && s.pressed,
                    ]}
                  >
                    <View style={s.modeCopy}>
                      <Text style={s.homeModeText}>Play with a friend</Text>
                      <Text style={s.homeModeDetail}>2 players · 5 minutes</Text>
                    </View>
                    <Text style={s.homeActionArrow}>→</Text>
                  </Pressable>
                </View>
              </View>
              <View style={s.homeLinks}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setScreen('stats')}
                style={s.homeFooter}
              >
                <Text style={s.homeFooterText}>Your puzzle journal</Text>
                <Text style={s.homeFooterArrow}>→</Text>
              </Pressable>
              </View>
            </>
          )}
          {screen === 'nickname' && (
            <>
              <Header title="Profile" onBack={goBack} />
              <View style={s.content}>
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
                <Text style={s.duelDetails}>
                  Same word · 5 minutes{'\n'}First to solve, or best guess wins
                </Text>
                <Button label="Create a room" onPress={createRoom} />
                <View style={s.divider}>
                  <View style={s.dividerLine} />
                  <Text style={s.dividerText}>OR</Text>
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
                  placeholder="Enter room code"
                  placeholderTextColor={C.muted}
                />
                {!!message && (
                  <Text accessibilityLiveRegion="polite" style={s.error}>
                    {message}
                  </Text>
                )}
                <Button label="Join room" secondary onPress={joinRoom} />
              </View>
            </>
          )}
          {screen === 'lobby' && (
            <>
              <Header title="Room" onBack={goBack} />
              <View style={s.content}>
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
              <View style={s.gameBoardArea}>
                <View style={s.boardWrap}>
                  <Board guesses={guesses} current={current} tileSize={tileSize} />
                </View>
                <View style={s.messageBox}>
                  <Text accessibilityLiveRegion="polite" style={s.error}>
                    {message || ' '}
                  </Text>
                </View>
              </View>
              <Keypad guesses={guesses} onKey={onKey} />
              <GuessFeedback guesses={guesses} />
              {screen === 'match' && guesses.length === 6 && (
                <Button
                  secondary
                  label="Finish match"
                  onPress={() => finish('draw', guesses)}
                />
              )}
            </>
          )}
          {screen === 'result' && (
            <>
              <Header title="Result" onBack={() => setScreen('home')} />
              <View style={s.resultContent}>
                <Text style={s.resultTitle}>
                  {outcome === 'win'
                    ? 'Won'
                    : outcome === 'draw'
                      ? 'Draw'
                      : 'Not solved'}
                </Text>
                <View style={s.resultWord}>
                  <Text style={s.resultWordLabel}>ANSWER</Text>
                  <Text style={s.resultWordText}>{demoAnswer}</Text>
                </View>
                <Text style={s.resultSubtitle}>
                  {guesses.length} {guesses.length === 1 ? 'guess' : 'guesses'}
                </Text>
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
                  <Button
                    label="View your journal"
                    secondary
                    onPress={() => setScreen('stats')}
                  />
                </View>
              </View>
            </>
          )}
          {screen === 'stats' && (
            <>
              <Header title="Journal" onBack={goBack} />
              <View style={s.content}>
                <Text style={s.journalSummary}>
                  {records.length} {records.length === 1 ? 'game' : 'games'} ·{' '}
                  {wins} {wins === 1 ? 'win' : 'wins'} ·{' '}
                  {losses} {losses === 1 ? 'loss' : 'losses'}
                </Text>
                {records.length ? (
                  records.map((record, index) => (
                    <Pressable
                      key={index}
                      accessibilityRole="button"
                      accessibilityLabel={`${record.mode === 'solo' ? 'Solo practice' : 'The duel'}, ${record.outcome}, ${record.guesses.length} ${record.guesses.length === 1 ? 'guess' : 'guesses'}, ${record.date}. View game.`}
                      onPress={() => {
                        setSelectedRecord(record);
                        setScreen('journalEntry');
                      }}
                      style={({ pressed }) => [
                        s.historyRow,
                        pressed && s.pressed,
                      ]}
                    >
                      <View style={s.journalBoard}>
                        <Board guesses={record.guesses} compact journal />
                      </View>
                      <View style={s.modeCopy}>
                        <Text style={s.journalAnswer}>{record.answer}</Text>
                        <Text style={s.journalMode}>
                          {record.mode === 'solo'
                            ? 'Solo practice'
                            : 'The duel'}
                        </Text>
                        <Text style={s.journalMeta}>
                          {record.outcome} · {record.guesses.length}{' '}
                          {record.guesses.length === 1 ? 'guess' : 'guesses'}
                        </Text>
                        <Text style={s.journalMeta}>{record.date}</Text>
                      </View>
                    </Pressable>
                  ))
                ) : (
                  <View style={s.empty}>
                    <Text style={s.emptyTitle}>No games yet.</Text>
                    <Button
                      label="Play solo"
                      onPress={() => startGame('solo')}
                    />
                  </View>
                )}
              </View>
            </>
          )}
          {screen === 'journalEntry' && selectedRecord && (
            <>
              <Header title="Journal entry" onBack={goBack} />
              <View style={s.content}>
                <Text style={s.pageTitle}>
                  {selectedRecord.mode === 'solo' ? 'Solo practice' : 'The duel'}
                </Text>
                <Text style={s.body}>
                  {selectedRecord.date} · {selectedRecord.outcome} ·{' '}
                  {selectedRecord.guesses.length}{' '}
                  {selectedRecord.guesses.length === 1 ? 'guess' : 'guesses'}
                </Text>
                <View style={s.boardWrap}>
                  <Board guesses={selectedRecord.guesses} />
                </View>
                <GuessFeedback guesses={selectedRecord.guesses} />
                <View style={s.resultWord}>
                  <Text style={s.resultWordLabel}>ANSWER</Text>
                  <Text style={s.resultWordText}>{selectedRecord.answer}</Text>
                </View>
              </View>
            </>
          )}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}
