import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import {
  Alert,
  Animated,
  BackHandler,
  Easing,
  Image,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { randomUUID } from 'expo-crypto';
import { evaluateGuess, type Guess } from './game';
import { Board, Button, GuessFeedback, Header, Keypad } from './components';
import { deleteAt, initialCursor, isCompleteDraft, moveCursor, toSlots, typeLetterAt } from './draft';
import { hapticError, hapticKeyTap, hapticSubmit, hapticSuccess } from './haptics';
import { colors as C } from './theme';
import { styles as s } from './styles';
import { demoAnswer, demoWords } from './prototypeData';
import { openStorage } from './persistence';
import { emptyData, loadData, saveData, type SoloRecord, type SavedData, type Storage } from './storage';
import { guestSessionStore } from './guestSessionStorage';
import { useJournal } from './journalClient';
import { displayDate, duelSummaryLabel, mergeJournal, outcomeLabel, type JournalRecord } from './journal';
import { useLobby } from './useLobby';
import { LiveDuel } from './LiveDuel';
import {
  answers,
  dictionaryVersion as soloDictionaryVersion,
  getWordDefinition,
  validWords as soloWords,
} from '@worduel/shared/dictionary';

type Screen =
  | 'home'
  | 'nickname'
  | 'solo'
  | 'multiplayer'
  | 'lobby'
  | 'match'
  | 'liveDuel'
  | 'result'
  | 'stats'
  | 'journalEntry';
type Outcome = 'win' | 'loss' | 'draw';

// Uniform green fill navigation button with a smooth pre-navigation pause
function AnimatedNavButton({
  label,
  onPress,
  navLocked,
  isFooter = false,
}: {
  label: string;
  onPress: () => void;
  navLocked: MutableRefObject<boolean>;
  isFooter?: boolean;
}) {
  const fillAnim = useRef(new Animated.Value(0)).current;
  const navTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (navTimer.current) clearTimeout(navTimer.current);
    };
  }, []);

  function animateTo(target: number, duration: number) {
    Animated.timing(fillAnim, {
      toValue: target,
      duration,
      easing: Easing.out(Easing.quad),
      useNativeDriver: false,
    }).start();
  }

  function handleIn() {
    if (navLocked.current) return;
    animateTo(1, 180);
  }

  function handleOut() {
    if (navLocked.current) return;
    animateTo(0, 160);
  }

  function handlePress() {
    if (navLocked.current) return;
    navLocked.current = true;
    hapticKeyTap();
    animateTo(1, 180);
    navTimer.current = setTimeout(() => {
      navTimer.current = null;
      navLocked.current = false;
      fillAnim.setValue(0);
      onPress();
    }, 100);
  }

  const backgroundColor = fillAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [isFooter ? C.white : C.bg, C.green],
  });

  const borderColor = fillAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [C.line, C.green],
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
      onPress={handlePress}
      onPressIn={handleIn}
      onPressOut={handleOut}
      // @ts-ignore react-native-web supports onHoverIn & onHoverOut
      onHoverIn={handleIn}
      onHoverOut={handleOut}
    >
      <Animated.View
        style={[
          isFooter ? s.homeFooter : s.homeMode,
          { backgroundColor, borderColor },
        ]}
      >
        <Animated.Text
          style={[
            isFooter ? s.homeFooterText : s.homeModeText,
            { color: textColor },
          ]}
        >
          {label}
        </Animated.Text>
        <Animated.Text
          style={[
            isFooter ? s.homeFooterArrow : s.homeActionArrow,
            { color: arrowColor },
          ]}
        >
          →
        </Animated.Text>
      </Animated.View>
    </Pressable>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <WorduelApp />
    </SafeAreaProvider>
  );
}

function WorduelApp() {
  const { width, height } = useWindowDimensions();
  const [screen, setScreen] = useState<Screen>('home');
  const [nickname, setNickname] = useState('Player');
  const [nameInput, setNameInput] = useState('Player');
  const [mode, setMode] = useState<'solo' | 'match'>('solo');
  const [guesses, setGuesses] = useState<Guess[]>([]);
  const [current, setCurrent] = useState('');
  const [cursor, setCursor] = useState(0);
  const [message, setMessage] = useState('');
  const [code, setCode] = useState('');
  const lobby = useLobby();
  const [seconds, setSeconds] = useState(300);
  const [outcome, setOutcome] = useState<Outcome>('win');
  const [soloPuzzle, setSoloPuzzle] = useState<{
    answer: string;
    dictionaryVersion: string;
  } | null>(null);
  const finishing = useRef(false);
  const navLocked = useRef(false);
  const answer = mode === 'solo' ? (soloPuzzle?.answer ?? '') : demoAnswer;

  const [soloRecords, setSoloRecords] = useState<SoloRecord[]>([]);
  const [previewRecords, setPreviewRecords] = useState<JournalRecord[]>([]);
  const storage = useRef<Storage | null>(null);
  const savedData = useRef<SavedData | null>(null);
  const [storageReady, setStorageReady] = useState(false);
  const [storageError, setStorageError] = useState('');
  const [selectedRecord, setSelectedRecord] = useState<JournalRecord | null>(null);
  const [hasSolo, setHasSolo] = useState(false);
  const [soloSnapshot, setSoloSnapshot] = useState<{
    guesses: Guess[];
    current: string;
  }>({ guesses: [], current: '' });

  const journal = useJournal(lobby.serverUrl, nickname, soloRecords, storageReady,
    screen === 'stats' || screen === 'journalEntry', (ids, scope) => {
      const data = savedData.current;
      if (!data) return false;
      const records = data.records.map((record) => ids.has(record.id) ? { ...record, syncedTo: scope } : record);
      if (!persist({ ...data, records })) return false;
      setSoloRecords(records);
      return true;
    });

  function loadStorage() {
    try {
      const nextStorage = openStorage();
      const data = loadData(nextStorage, randomUUID);
      storage.current = nextStorage;
      savedData.current = data;
      setNickname(data.nickname);
      setSoloRecords(data.records);
      setSoloPuzzle(data.activeSolo);
      setHasSolo(data.activeSolo !== null);
      if (data.activeSolo) {
        setSoloSnapshot({ guesses: data.activeSolo.guesses, current: data.activeSolo.current });
        setCursor(initialCursor(data.activeSolo.current));
      }
      setStorageError('');
      setStorageReady(true);
    } catch {
      setStorageError('Could not load saved games. Check device storage and try again.');
    }
  }

  useEffect(() => {
    loadStorage();
  }, []);

  function persist(data: SavedData): boolean {
    try {
      if (!storage.current) throw new Error('Storage unavailable');
      saveData(storage.current, data);
      savedData.current = data;
      setStorageError('');
      return true;
    } catch {
      setStorageError('Could not save. Check device storage and try again.');
      return false;
    }
  }

  function saveSoloProgress(nextGuesses: Guess[], nextCurrent: string): boolean {
    const data = savedData.current;
    if (!data?.activeSolo) return false;
    return persist({
      ...data,
      activeSolo: { ...data.activeSolo, guesses: nextGuesses, current: nextCurrent },
    });
  }

  function goBack() {
    if (screen === 'liveDuel') {
      if (lobby.duel?.phase === 'completed') {
        lobby.dismissDuel();
        setScreen('home');
      }
      return;
    }
    if (lobby.pending || finishing.current) return;
    setMessage('');
    if (screen === 'lobby' && lobby.live && lobby.room) {
      lobby.leave();
      return;
    }
    if (screen === 'multiplayer' || screen === 'lobby') lobby.leave();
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

  useEffect(() => {
    if (lobby.duel && (screen === 'lobby' || screen === 'multiplayer')) setScreen('liveDuel');
    else if (lobby.room && screen === 'multiplayer') setScreen('lobby');
    else if (!lobby.room && screen === 'lobby') setScreen('multiplayer');
    else if (!lobby.duel && screen === 'liveDuel') setScreen('multiplayer');
  }, [lobby.duel, lobby.room, screen]);

  function startGame(nextMode: 'solo' | 'match') {
    if (nextMode === 'solo') {
      const data = savedData.current;
      if (!data) return;
      const puzzle = {
        answer: answers[Math.floor(Math.random() * answers.length)],
        dictionaryVersion: soloDictionaryVersion,
        guesses: [],
        current: '',
      };
      if (!persist({ ...data, activeSolo: puzzle })) return;
      setSoloPuzzle(puzzle);
      setSoloSnapshot({ guesses: [], current: '' });
    }
    setMode(nextMode);
    setGuesses([]);
    setCurrent('');
    setCursor(0);
    setMessage('');
    setSeconds(300);
    if (nextMode === 'solo') setHasSolo(true);
    setScreen(nextMode);
  }

  function finish(result: Outcome, completedGuesses: Guess[]): boolean {
    const details = { id: randomUUID(), completedAt: new Date().toISOString(), guesses: completedGuesses, answer };
    if (mode === 'solo') {
      const data = savedData.current;
      if (!data || result === 'draw') return false;
      const record: SoloRecord = { ...details, mode: 'solo', outcome: result };
      const records = [record, ...data.records];
      if (!persist({ ...data, activeSolo: null, records })) return false;
      setSoloRecords(records);
      setHasSolo(false);
    } else {
      setPreviewRecords((previous) => [{ ...details, mode: 'duel', outcome: result }, ...previous]);
    }
    setOutcome(result);
    if (mode === 'solo') {
      finishing.current = true;
      setTimeout(() => {
        finishing.current = false;
        setScreen('result');
      }, 1200);
    } else {
      finishing.current = false;
      setScreen('result');
    }
    return true;
  }

  function onKey(key: string) {
    if (finishing.current) return;
    setMessage('');
    const solo = mode === 'solo' ? savedData.current?.activeSolo : null;
    const activeGuesses = solo?.guesses ?? guesses;
    const activeCurrent = solo?.current ?? current;
    if (activeGuesses.length >= 6) {
      hapticError();
      setMessage('No attempts left. Your opponent is still playing.');
      return;
    }
    if (key !== 'ENTER') {
      const { nextCurrent, nextCursor } =
        key === 'DELETE'
          ? deleteAt(activeCurrent, cursor)
          : typeLetterAt(activeCurrent, cursor, key);
      if (mode === 'solo' && nextCurrent !== activeCurrent && !saveSoloProgress(activeGuesses, nextCurrent)) return;
      setCurrent(nextCurrent);
      setCursor(nextCursor);
      return;
    }
    if (!isCompleteDraft(activeCurrent)) {
      hapticError();
      setMessage('Enter all five letters first.');
      return;
    }
    const word = toSlots(activeCurrent);
    if (!(mode === 'solo' ? soloWords : demoWords).has(word)) {
      hapticError();
      setMessage('Word not found. Try another word.');
      return;
    }

    if (word === answer) hapticSuccess();
    else hapticSubmit();

    const next = [
      ...activeGuesses,
      { word, marks: evaluateGuess(word, answer) },
    ];
    if (mode === 'solo') {
      if (word === answer || next.length === 6) {
        if (!finish(word === answer ? 'win' : 'loss', next)) return;
      } else if (!saveSoloProgress(next, '')) return;
    }
    setGuesses(next);
    setCurrent('');
    setCursor(0);

    if (mode === 'match' && word === answer) {
      finishing.current = true;
      setTimeout(() => finish('win', next), 1200);
    } else if (mode === 'match' && next.length === 6) {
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
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCursor((c) => moveCursor(c, -1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCursor((c) => moveCursor(c, 1));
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

  function continueSolo() {
    if (!hasSolo) {
      startGame('solo');
      return;
    }
    setGuesses(soloSnapshot.guesses);
    setCurrent(soloSnapshot.current);
    setCursor(initialCursor(soloSnapshot.current));
    setMode('solo');
    setScreen('solo');
  }

  function resetLocalData() {
    const runReset = async () => {
      const fresh = emptyData();
      if (!persist(fresh)) return;
      if (Platform.OS !== 'web') {
        await guestSessionStore.remove().catch(() => {});
      }
      setNickname(fresh.nickname);
      setNameInput(fresh.nickname);
      setSoloRecords([]);
      setPreviewRecords([]);
      setSoloPuzzle(null);
      setHasSolo(false);
      setSoloSnapshot({ guesses: [], current: '' });
      setGuesses([]);
      setCurrent('');
      setCursor(0);
      setSelectedRecord(null);
      setMessage('');
      setScreen('home');
    };
    if (Platform.OS === 'web') {
      if (globalThis.confirm('Reset local data? This clears your nickname, solo progress, local journal, and guest session.')) {
        void runReset();
      }
    } else {
      Alert.alert(
        'Reset local data?',
        'This clears your nickname, saved solo progress, local journal, and guest session on this device.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Reset', style: 'destructive', onPress: () => { void runReset(); } },
        ],
      );
    }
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
    screen === 'match' || screen === 'liveDuel'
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
            (height - 320) / 6,
            62,
          ),
        );
  const records = mergeJournal(soloRecords, journal.rows, previewRecords);
  const wins = records.filter((record) => record.outcome === 'win').length;
  const losses = records.filter((record) => record.outcome === 'loss').length;
  const ownPlayer = lobby.room?.players.find((player) => player.id === lobby.playerId);
  const otherPlayer = lobby.room?.players.find((player) => player.id !== lobby.playerId);

  if (!storageReady) {
    return (
      <SafeAreaView style={s.safe}>
        <View style={s.content}>
          <Text accessibilityLiveRegion="polite" style={s.body}>
            {storageError || 'Loading saved games…'}
          </Text>
          {!!storageError && <Button label="Try again" onPress={loadStorage} />}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.safe}>
      <StatusBar style="dark" />
      <View style={s.flex}>
        <ScrollView
          contentContainerStyle={[
            s.page,
            (isGame || lobby.duel?.phase === 'active') && s.gamePage,
            (screen === 'match' || (screen === 'liveDuel' && lobby.duel?.phase === 'active')) && s.matchPage,
            screen === 'home' && s.homePage,
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {!!storageError && (
            <Text accessibilityLiveRegion="polite" style={s.error}>{storageError}</Text>
          )}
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
                    navLocked={navLocked}
                    onPress={continueSolo}
                  />
                  <AnimatedNavButton
                    label="Play with a friend"
                    navLocked={navLocked}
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
                  navLocked={navLocked}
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
                    const data = savedData.current;
                    const nextNickname = nameInput.trim();
                    if (!data || !persist({ ...data, nickname: nextNickname })) return;
                    setNickname(nextNickname);
                    setScreen('home');
                  }}
                />
                <View style={s.divider}>
                  <View style={s.dividerLine} />
                  <Text style={s.dividerText}>DEVICE DATA</Text>
                  <View style={s.dividerLine} />
                </View>
                <Text style={s.body}>
                  Clear saved solo games, local journal, and guest account on this device to start fresh.
                </Text>
                <Button
                  label="Reset local data"
                  secondary
                  onPress={resetLocalData}
                />
              </View>
            </>
          )}

          {screen === 'multiplayer' && (
            <>
              <Header title="Play together" onBack={goBack} />
              <View style={s.content}>
                <Text style={s.duelDetails}>
                  {lobby.live ? 'Create a live room and share its code with a friend.' : 'Preview the lobby with a simulated friend. Use DEMO42 to join.'}
                </Text>
                <Button label="Create a room" disabled={lobby.pending} onPress={() => lobby.enter(nickname)} />
                {lobby.pending && <Text accessibilityLiveRegion="polite" style={s.body}>{lobby.pendingMessage}</Text>}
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
                    lobby.clearError();
                  }}
                  autoCapitalize="characters"
                  maxLength={6}
                  style={s.input}
                  placeholder="Enter room code"
                  placeholderTextColor={C.muted}
                />
                {!!lobby.error && (
                  <Text accessibilityLiveRegion="polite" style={s.error}>{lobby.error}</Text>
                )}
                <Button label="Join room" secondary disabled={lobby.pending} onPress={() => lobby.enter(nickname, code)} />
              </View>
            </>
          )}

          {screen === 'lobby' && lobby.room && (
            <>
              <Header title="Room" onBack={goBack} />
              <View style={s.content}>
                <View style={s.roomCode}>
                  <Text style={s.roomCodeLabel}>ROOM CODE</Text>
                  <Text accessibilityLabel={`Room code ${lobby.room.code.split('').join(' ')}`} style={s.roomCodeText}>
                    {lobby.room.code}
                  </Text>
                </View>
                <Text style={s.sectionLabel}>PLAYERS · {lobby.room.players.length} / 2</Text>
                <View style={s.playerRow}>
                  <View style={s.avatar}>
                    <Text style={s.avatarText}>{ownPlayer?.nickname.charAt(0).toUpperCase()}</Text>
                  </View>
                  <View style={s.modeCopy}>
                    <Text style={s.playerName}>{ownPlayer?.nickname} <Text style={s.you}>(you)</Text></Text>
                  </View>
                  <Text style={[s.readyTag, ownPlayer?.ready && s.readyTagOn]}>
                    {ownPlayer?.ready ? 'READY' : 'NOT READY'}
                  </Text>
                </View>
                <View style={s.playerRow}>
                  <View style={[s.avatar, s.avatarOther]}>
                    <Text style={s.avatarText}>{otherPlayer?.nickname.charAt(0).toUpperCase() ?? '?'}</Text>
                  </View>
                  <View style={s.modeCopy}>
                    <Text style={s.playerName}>{otherPlayer?.nickname ?? 'Waiting for a friend'}</Text>
                  </View>
                  {otherPlayer && (
                    <Text style={[s.readyTag, otherPlayer.ready && s.readyTagOn]}>
                      {!otherPlayer.connected ? 'RECONNECTING' : otherPlayer.ready ? 'READY' : 'NOT READY'}
                    </Text>
                  )}
                </View>
                {!!(lobby.error || lobby.room.notice) && (
                  <Text accessibilityLiveRegion="polite" style={s.error}>{lobby.error || lobby.room.notice}</Text>
                )}
                {!lobby.live && !!ownPlayer?.ready && !!otherPlayer?.ready && (
                  <Text accessibilityLiveRegion="polite" style={s.body}>Both players are ready. This preview ends at the lobby.</Text>
                )}
                <View style={s.lobbyActions}>
                  <Button
                    label={ownPlayer?.ready ? 'Cancel ready' : 'I’m ready'}
                    secondary={ownPlayer?.ready}
                    disabled={lobby.pending || lobby.restoring || !ownPlayer || !otherPlayer}
                    onPress={() => lobby.setReady(!ownPlayer?.ready)}
                  />
                  {lobby.pending && <Text accessibilityLiveRegion="polite" style={s.body}>{lobby.pendingMessage}</Text>}
                </View>
              </View>
            </>
          )}

          {screen === 'liveDuel' && lobby.duel && (
            <LiveDuel
              key={lobby.duel.matchId}
              state={lobby.duel}
              deadline={lobby.localDeadline}
              tileSize={tileSize}
              pending={lobby.pending}
              restoring={lobby.restoring}
              pendingMessage={lobby.pendingMessage}
              error={lobby.error}
              clearError={lobby.clearError}
              onSubmit={lobby.submitGuess}
              onRefresh={lobby.refreshDuel}
              onDone={goBack}
              onViewJournal={() => {
                if (lobby.duel?.phase === 'completed') {
                  lobby.dismissDuel();
                  setScreen('stats');
                }
              }}
            />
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
                    cursor={guesses.length < 6 ? cursor : undefined}
                    onSelectTile={guesses.length < 6 ? (col) => setCursor(col) : undefined}
                    tileSize={tileSize}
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
              <Keypad
                guesses={guesses}
                cursor={cursor}
                onMoveCursor={(delta) => setCursor((c) => moveCursor(c, delta))}
                feedback={<GuessFeedback guesses={guesses} />}
                onKey={onKey}
              />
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
                        ? 'DEUCE'
                        : 'NOT SOLVED'}
                  </Text>
                </View>
                <Text style={s.resultTitle}>
                  {outcome === 'win'
                    ? `Solved in ${guesses.length} ${guesses.length === 1 ? 'guess' : 'guesses'}`
                    : outcome === 'draw'
                      ? 'Deuce — it’s a tie'
                      : 'Not solved'}
                </Text>
                <View style={s.resultWord}>
                  <Text style={s.resultWordLabel}>ANSWER</Text>
                  <Text style={s.resultWordText}>{answer}</Text>
                  {!!getWordDefinition(answer) && (
                    <Text style={s.wordDefinition}>{getWordDefinition(answer)}</Text>
                  )}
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
                {lobby.serverUrl && journal.status !== 'online' && (
                  <View>
                    <Text style={s.body} accessibilityLiveRegion="polite">
                      {journal.status === 'loading' ? 'Updating journal…' : journal.status === 'partial'
                        ? 'Some solo results are saved only on this device.'
                        : journal.status === 'unavailable' ? 'Online history is unavailable. Showing saved solo games.'
                          : 'Offline · showing solo games saved on this device.'}
                    </Text>
                    {journal.status === 'unavailable' && <Button label="Retry" secondary onPress={journal.refresh} />}
                  </View>
                )}
                {records.length ? (
                  records.map((record) => {
                    const definition = getWordDefinition(record.answer);
                    const duelDetail = duelSummaryLabel(record);
                    return (
                      <Pressable
                        key={`${record.mode}:${record.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={`${record.mode === 'solo' ? 'Solo practice' : 'Private duel'}, ${outcomeLabel(record.outcome)}, ${displayDate(record)}. View game.`}
                        onPress={() => {
                          setSelectedRecord(record);
                          setScreen('journalEntry');
                        }}
                        style={({ pressed }) => [s.historyRow, pressed && s.homeModePressed]}
                      >
                        {record.guesses && <View style={s.journalBoard}><Board guesses={record.guesses} compact journal /></View>}
                        <View style={s.modeCopy}>
                          <Text style={[s.journalAnswer, !record.answer && s.journalAnswerFallback]}>
                            {record.answer ?? (record.mode === 'solo' ? 'Solo practice' : 'Private duel')}
                          </Text>
                          {!!definition && (
                            <Text numberOfLines={1} style={s.journalDefinition}>
                              {definition}
                            </Text>
                          )}
                          {record.answer && <Text style={s.journalMode}>{record.mode === 'solo' ? 'Solo practice' : 'The duel'}</Text>}
                          <Text style={s.journalMeta}>
                            {[outcomeLabel(record.outcome), duelDetail, displayDate(record)].filter(Boolean).join(' · ')}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })
                ) : journal.status !== 'loading' && (
                  <View style={s.empty}>
                    <Text style={s.emptyTitle}>No games yet.</Text>
                    <Button
                      label={hasSolo ? 'Continue solo' : 'Play solo'}
                      onPress={continueSolo}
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
                  {[displayDate(selectedRecord), outcomeLabel(selectedRecord.outcome), duelSummaryLabel(selectedRecord)].filter(Boolean).join(' · ')}
                </Text>
                {selectedRecord.guesses && (
                  <>
                    <View style={s.boardWrap}><Board guesses={selectedRecord.guesses} /></View>
                    <GuessFeedback guesses={selectedRecord.guesses} inline />
                  </>
                )}
                {selectedRecord.answer && (
                  <View style={s.resultWord}>
                    <Text style={s.resultWordLabel}>ANSWER</Text>
                    <Text style={s.resultWordText}>{selectedRecord.answer}</Text>
                    {!!getWordDefinition(selectedRecord.answer) && (
                      <Text style={s.wordDefinition}>{getWordDefinition(selectedRecord.answer)}</Text>
                    )}
                  </View>
                )}
              </View>
            </>
          )}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}
