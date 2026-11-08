import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  BackHandler,
  Easing,
  Image,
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
import answers from './answers.json';
import words from './words.json';

const soloWords = new Set(words);
const soloDictionaryVersion = 'letterpress-f4976d6-cfreshman-c46f451-1';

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

// Animated navigation button with green wipe fill from left to right
function AnimatedNavButton({
  label,
  onPress,
  isFooter = false,
}: {
  label: string;
  onPress: () => void;
  isFooter?: boolean;
}) {
  const fillAnim = useRef(new Animated.Value(0)).current;

  function handleIn() {
    Animated.timing(fillAnim, {
      toValue: 1,
      duration: 260,
      easing: Easing.linear,
      useNativeDriver: false,
    }).start();
  }

  function handleOut() {
    Animated.timing(fillAnim, {
      toValue: 0,
      duration: 200,
      easing: Easing.linear,
      useNativeDriver: false,
    }).start();
  }

  const fillWidth = fillAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  const textColor = fillAnim.interpolate({
    inputRange: [0, 0.35, 1],
    outputRange: [C.ink, C.white, C.white],
  });

  const arrowColor = fillAnim.interpolate({
    inputRange: [0, 0.35, 1],
    outputRange: [C.accent, C.white, C.white],
  });

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      onPressIn={handleIn}
      onPressOut={handleOut}
      // @ts-ignore react-native-web supports onHoverIn & onHoverOut
      onHoverIn={handleIn}
      onHoverOut={handleOut}
      style={[
        isFooter ? s.homeFooter : s.homeMode,
        s.navButtonContainer,
      ]}
    >
      <Animated.View
        pointerEvents="none"
        style={[s.navFill, { width: fillWidth }]}
      />
      <Animated.Text
        style={[
          isFooter ? s.homeFooterText : s.homeModeText,
          { color: textColor, zIndex: 1 },
        ]}
      >
        {label}
      </Animated.Text>
      <Animated.Text
        style={[
          isFooter ? s.homeFooterArrow : s.homeActionArrow,
          { color: arrowColor, zIndex: 1 },
        ]}
      >
        →
      </Animated.Text>
    </Pressable>
  );
}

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
  const [lastSubmittedRow, setLastSubmittedRow] = useState<number | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [soloPuzzle, setSoloPuzzle] = useState<{
    answer: string;
    dictionaryVersion: string;
  } | null>(null);
  const finishing = useRef(false);
  const answer = mode === 'solo' ? (soloPuzzle?.answer ?? '') : demoAnswer;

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
    if (finishing.current) return;
    setMessage('');
    setCountdown(null);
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
    if (screen === 'match' && seconds === 0 && !finishing.current)
      finish('draw', guesses);
  }, [seconds, screen]);

  // Cancel countdown immediately if either player becomes not ready
  useEffect(() => {
    if (countdown !== null && (!ready || !opponentReady)) {
      setCountdown(null);
    }
  }, [ready, opponentReady, countdown]);

  // Match start 5-second countdown timer
  useEffect(() => {
    if (countdown === null) return;
    if (countdown === 0) {
      setCountdown(null);
      startGame('match');
      return;
    }
    const timer = setTimeout(() => {
      setCountdown((c) => (c !== null ? c - 1 : null));
    }, 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  function startGame(nextMode: 'solo' | 'match') {
    if (nextMode === 'solo') {
      setSoloPuzzle({
        answer: answers[Math.floor(Math.random() * answers.length)],
        dictionaryVersion: soloDictionaryVersion,
      });
    }
    setMode(nextMode);
    setGuesses([]);
    setCurrent('');
    setMessage('');
    setSeconds(300);
    setCountdown(null);
    setLastSubmittedRow(null);
    if (nextMode === 'solo') setHasSolo(true);
    setScreen(nextMode);
  }

  function finish(result: Outcome, completedGuesses: Guess[]) {
    finishing.current = false;
    setOutcome(result);
    setRecords((previous) => [
      {
        mode,
        outcome: result,
        guesses: completedGuesses,
        answer,
        date: new Date().toLocaleDateString(),
      },
      ...previous,
    ]);
    if (mode === 'solo') setHasSolo(false);
    setScreen('result');
  }

  function onKey(key: string) {
    if (finishing.current) return;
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
    if (!(mode === 'solo' ? soloWords : demoWords).has(current)) {
      setMessage('Word not found. Try another word.');
      return;
    }

    const nextIndex = guesses.length;
    const next = [
      ...guesses,
      { word: current, marks: evaluateGuess(current, answer) },
    ];
    setLastSubmittedRow(nextIndex);
    setGuesses(next);
    setCurrent('');

    if (current === answer) {
      finishing.current = true;
      setTimeout(() => finish('win', next), 1200);
    } else if (next.length === 6 && mode === 'solo') {
      finishing.current = true;
      setTimeout(() => finish('loss', next), 1200);
    } else if (next.length === 6) {
      setMessage('No attempts left. Your opponent is still playing.');
    }
  }

  // Physical keyboard support for web browser and desktop environments
  const onKeyRef = useRef(onKey);
  onKeyRef.current = onKey;

  useEffect(() => {
    if (
      Platform.OS !== 'web' ||
      typeof window === 'undefined' ||
      typeof window.addEventListener !== 'function'
    )
      return;

    function handleKeyDown(e: KeyboardEvent) {
      const activeTag = (document.activeElement?.tagName || '').toLowerCase();
      if (activeTag === 'input' || activeTag === 'textarea') return;

      if (screen !== 'solo' && screen !== 'match') return;

      if (e.key === 'Enter') {
        e.preventDefault();
        onKeyRef.current('ENTER');
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        onKeyRef.current('DELETE');
      } else if (/^[a-zA-Z]$/.test(e.key)) {
        e.preventDefault();
        onKeyRef.current(e.key.toUpperCase());
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [screen]);

  function createRoom() {
    setRoomCode('PLAY42');
    setOpponent(false);
    setOpponentReady(false);
    setReady(false);
    setCountdown(null);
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
    setCountdown(null);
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
  const tileSize =
    screen === 'match'
      ? Math.max(
          30,
          Math.min(
            (Math.min(width, 480) - 60) / 5,
            (height - 520) / 6,
            45,
          ),
        )
      : Math.max(
          36,
          Math.min(
            (Math.min(width, 480) - 60) / 5,
            (height - 300) / 6,
            62,
          ),
        );
  const wins = records.filter((record) => record.outcome === 'win').length;
  const losses = records.filter((record) => record.outcome === 'loss').length;

  return (
    <SafeAreaView style={s.safe}>
      <StatusBar style="dark" />
      <View style={s.flex}>
        <ScrollView
          contentContainerStyle={[
            s.page,
            isGame && s.gamePage,
            screen === 'match' && s.matchPage,
            screen === 'home' && s.homePage,
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {screen === 'home' && (
            <>
              <View style={s.homeHero}>
                <View style={s.homeTop}>
                  <View style={s.brandGroup}>
                    <Image
                      source={require('./assets/worduel_logo.png')}
                      style={s.homeLogo}
                      resizeMode="contain"
                      accessibilityLabel="Worduel logo"
                    />
                    <Text accessibilityRole="header" style={s.wordmark}>
                      worduel<Text style={s.wordmarkDot}>.</Text>
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Edit nickname, ${nickname}`}
                    onPress={() => {
                      setNameInput(nickname);
                      setScreen('nickname');
                    }}
                    style={({ pressed }) => [
                      s.profile,
                      pressed && s.profilePressed,
                    ]}
                  >
                    <Text style={s.profileText}>{nickname}</Text>
                  </Pressable>
                </View>
              </View>
              <View style={s.homeMain}>
                <View
                  style={s.homeMark}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                >
                  {'WORDS'.split('').map((letter) => (
                    <View key={letter} style={s.homeMarkTile}>
                      <Text style={s.homeMarkLetter}>{letter}</Text>
                    </View>
                  ))}
                </View>
                <View style={s.homeModes}>
                  <AnimatedNavButton
                    label={hasSolo ? 'Continue solo' : 'Play solo'}
                    onPress={() =>
                      hasSolo
                        ? (setGuesses(soloSnapshot.guesses),
                          setCurrent(soloSnapshot.current),
                          setMode('solo'),
                          setLastSubmittedRow(null),
                          setScreen('solo'))
                        : startGame('solo')
                    }
                  />
                  <AnimatedNavButton
                    label="Play with a friend"
                    onPress={() => {
                      setMessage('');
                      setScreen('multiplayer');
                    }}
                  />
                </View>
              </View>
              <View style={s.homeLinks}>
                <AnimatedNavButton
                  label="Your puzzle journal"
                  isFooter
                  onPress={() => setScreen('stats')}
                />
              </View>
            </>
          )}

          {screen === 'nickname' && (
            <>
              <Header title="Profile" onBack={goBack} />
              <View style={s.content}>
                <Text style={s.inputLabel}>NICKNAME</Text>
                <View style={s.inputWrap}>
                  <TextInput
                    accessibilityLabel="Nickname"
                    value={nameInput}
                    onChangeText={setNameInput}
                    maxLength={20}
                    style={[s.input, s.inputWithClear]}
                    placeholder="Your nickname"
                    placeholderTextColor={C.muted}
                  />
                  {nameInput.length > 0 && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Clear nickname"
                      onPress={() => setNameInput('')}
                      hitSlop={8}
                      style={({ pressed }) => [
                        s.inputClearButton,
                        pressed && s.inputClearButtonPressed,
                      ]}
                    >
                      <Text style={s.inputClearText}>✕</Text>
                    </Pressable>
                  )}
                </View>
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
                  Same target word · 5 minutes{'\n'}First to solve, or best
                  guess score wins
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
                      if (!ready) {
                        setReady(true);
                        if (opponent && opponentReady) {
                          setCountdown(5);
                        }
                      } else {
                        setReady(false);
                        setCountdown(null);
                      }
                    }}
                  />
                  {opponent && !opponentReady && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setOpponentReady(true);
                        if (ready) {
                          setCountdown(5);
                        }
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
                rightAction={
                  screen === 'solo' ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={resetSolo}
                      style={({ pressed }) => [
                        s.headerAction,
                        pressed && s.headerActionPressed,
                      ]}
                    >
                      <Text style={s.headerActionText}>New game</Text>
                    </Pressable>
                  ) : null
                }
              />
              {screen === 'match' && (
                <View style={s.matchBar}>
                  <View>
                    <Text style={s.matchLabel}>TIME LEFT</Text>
                    <Text style={s.timer}>{`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}</Text>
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
              )}
              <View style={s.gameBoardArea}>
                <View style={s.boardWrap}>
                  <Board
                    guesses={guesses}
                    current={current}
                    tileSize={tileSize}
                    lastSubmittedRow={lastSubmittedRow}
                  />
                </View>
                <View
                  style={[
                    s.messageBox,
                    screen === 'match' && s.matchMessageBox,
                  ]}
                >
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
                  disabled={finishing.current}
                  onPress={() => finish('draw', guesses)}
                />
              )}
            </>
          )}

          {screen === 'result' && (
            <>
              <Header title="Result" onBack={() => setScreen('home')} />
              <View style={s.resultContent}>
                <View style={s.resultBadge}>
                  <Text style={s.resultBadgeText}>
                    {outcome === 'win'
                      ? 'WIN'
                      : outcome === 'draw'
                        ? 'DRAW'
                        : 'NOT SOLVED'}
                  </Text>
                </View>
                <Text style={s.resultTitle}>
                  {outcome === 'win'
                    ? `Solved in ${guesses.length} ${guesses.length === 1 ? 'guess' : 'guesses'}`
                    : outcome === 'draw'
                      ? 'Evenly matched duel'
                      : 'Not solved'}
                </Text>
                <View style={s.resultWord}>
                  <Text style={s.resultWordLabel}>ANSWER</Text>
                  <Text style={s.resultWordText}>{answer}</Text>
                </View>
                <View style={s.resultGridPreview}>
                  <Board guesses={guesses} compact journal />
                </View>
                <View style={s.resultActions}>
                  <Button
                    label={mode === 'solo' ? 'Play new game' : 'Back to home'}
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
                        pressed && s.homeModePressed,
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
                  {selectedRecord.mode === 'solo'
                    ? 'Solo practice'
                    : 'The duel'}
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
        {countdown !== null && (
          <View style={s.countdownOverlay}>
            <Text style={s.countdownPhrase}>A match begins in ...</Text>
            <Text style={s.countdownNumber}>{countdown}</Text>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}
