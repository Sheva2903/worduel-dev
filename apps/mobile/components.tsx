import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import { toSlots } from './draft';
import type { Guess, Mark } from './game';
import { hapticKeyTap } from './haptics';
import { styles as s } from './styles';

const rows = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];

export function Button({
  label,
  onPress,
  secondary = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        secondary && s.buttonSecondary,
        disabled && s.disabled,
        pressed && (secondary ? s.buttonSecondaryPressed : s.buttonPressed),
      ]}
    >
      <Text style={[s.buttonText, secondary && s.buttonTextSecondary]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Header({
  title,
  onBack,
  rightAction,
}: {
  title: string;
  onBack?: () => void;
  rightAction?: ReactNode;
}) {
  return (
    <View style={s.header}>
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={onBack}
          style={({ pressed }) => [s.back, pressed && s.backPressed]}
        >
          <Text style={s.backText}>‹</Text>
        </Pressable>
      ) : (
        <View style={s.headerSpacer} />
      )}
      <Text style={s.headerTitle}>{title}</Text>
      <View style={s.headerSpacer}>{rightAction || null}</View>
    </View>
  );
}

function Tile({
  letter = '',
  mark,
  small = false,
  journal = false,
  size,
  col = 0,
  isCursor = false,
  onSelect,
}: {
  letter?: string;
  mark?: Mark;
  small?: boolean;
  journal?: boolean;
  size?: number;
  col?: number;
  isCursor?: boolean;
  onSelect?: () => void;
}) {
  const cleanLetter = letter === ' ' ? '' : letter;
  const popAnim = useRef(new Animated.Value(1)).current;
  const flipAnim = useRef(new Animated.Value(0)).current;
  const cursorBlink = useRef(new Animated.Value(1)).current;
  const prevLetter = useRef(cleanLetter);
  const prevMark = useRef(mark);
  const [revealed, setRevealed] = useState(Boolean(mark));

  // Zoom down from slightly enlarged to standard size when entering a letter
  useEffect(() => {
    if (cleanLetter && cleanLetter !== prevLetter.current && !mark && !small && !journal) {
      popAnim.setValue(1.16);
      Animated.timing(popAnim, {
        toValue: 1,
        duration: 130,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    }
    prevLetter.current = cleanLetter;
  }, [cleanLetter, mark, small, journal, popAnim]);

  // Sequential flip animation when a row is submitted and receives marks
  useEffect(() => {
    let active = true;
    if (mark && !prevMark.current) {
      if (small || journal) {
        setRevealed(true);
      } else {
        setRevealed(false);
        flipAnim.setValue(0);
        Animated.timing(flipAnim, {
          toValue: 0.5,
          duration: 165,
          delay: col * 95,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (!active || !finished) return;
          setRevealed(true);
          Animated.timing(flipAnim, {
            toValue: 1,
            duration: 165,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }).start();
        });
      }
    } else if (!mark && prevMark.current) {
      setRevealed(false);
      flipAnim.setValue(0);
    }
    prevMark.current = mark;
    return () => {
      active = false;
    };
  }, [mark, small, journal, col, flipAnim]);

  // Calm blinking cursor on the focused tile in the active row
  useEffect(() => {
    if (!isCursor || mark || small || journal) {
      cursorBlink.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(cursorBlink, {
          toValue: 0.15,
          duration: 450,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(cursorBlink, {
          toValue: 1,
          duration: 450,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [isCursor, mark, small, journal, cursorBlink]);

  const rotateX = flipAnim.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: ['0deg', '90deg', '0deg'],
  });

  const label = mark
    ? `${cleanLetter ? `${cleanLetter}, ` : ''}${mark === 'correct' ? 'correct position' : mark === 'present' ? 'in word, wrong position' : 'not in word'}`
    : `${cleanLetter || 'empty'}${isCursor ? ', selected' : ''}`;

  const activeMark = revealed ? mark : undefined;
  const isFilled = !!cleanLetter && !activeMark;

  const box = (
    <Animated.View
      accessible={!onSelect}
      accessibilityLabel={!onSelect ? label : undefined}
      style={[
        s.tile,
        small && s.tileSmall,
        journal && s.tileJournal,
        size !== undefined && { width: size, height: size },
        isFilled && s.tileFilled,
        isCursor && !activeMark && s.tileActiveCursor,
        activeMark === 'correct' && s.tileCorrect,
        activeMark === 'present' && s.tilePresent,
        activeMark === 'absent' && s.tileAbsent,
        { transform: [{ perspective: 800 }, { rotateX }, { scale: popAnim }] },
      ]}
    >
      {!!cleanLetter && (
        <Text style={[s.tileLetter, !!activeMark && s.tileLetterMarked]}>
          {cleanLetter}
        </Text>
      )}
      {isCursor && !activeMark && !small && !journal && (
        <Animated.View
          pointerEvents="none"
          style={[
            cleanLetter ? s.cursorUnderline : s.cursorBar,
            { opacity: cursorBlink },
          ]}
        />
      )}
    </Animated.View>
  );

  if (!onSelect) return box;

  return (
    <Pressable
      accessible
      accessibilityRole="button"
      accessibilityLabel={`Tile ${col + 1}, ${label}`}
      onPress={() => {
        hapticKeyTap();
        onSelect();
      }}
    >
      {box}
    </Pressable>
  );
}

export function GuessFeedback({
  guesses,
  inline = false,
}: {
  guesses: Guess[];
  inline?: boolean;
}) {
  const [open, setOpen] = useState(false);

  if (!guesses.length) {
    return inline ? null : <View style={s.feedbackSlot} />;
  }

  const webBlur: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({ backdropFilter: 'blur(4px)' } as unknown as ViewStyle)
      : undefined;

  return (
    <View style={inline ? s.feedbackInline : s.feedbackSlot}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          hapticKeyTap();
          setOpen(true);
        }}
        style={({ pressed }) => [
          s.feedbackButton,
          pressed && s.feedbackButtonPressed,
        ]}
      >
        <Text style={s.feedbackButtonText}>View letter feedback</Text>
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <Pressable
          style={[s.modalBackdrop, webBlur]}
          onPress={() => setOpen(false)}
        >
          <Pressable style={s.modalCard} onPress={() => {}}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Letter feedback</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close letter feedback"
                onPress={() => setOpen(false)}
                style={({ pressed }) => [
                  s.modalClose,
                  pressed && s.modalClosePressed,
                ]}
              >
                <Text style={s.modalCloseText}>Close</Text>
              </Pressable>
            </View>
            <ScrollView>
              {guesses.map((guess, index) => (
                <View key={index} style={s.modalRow}>
                  <Text style={s.modalGuessWord}>{guess.word}</Text>
                  <Text style={s.feedbackText}>
                    {guess.word
                      .split('')
                      .map(
                        (letter, i) =>
                          `${letter} ${guess.marks[i] === 'correct' ? 'right place' : guess.marks[i] === 'present' ? 'in word, wrong place' : 'not in word'}`,
                      )
                      .join(' · ')}
                  </Text>
                </View>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

export function Board({
  guesses,
  current,
  compact = false,
  journal = false,
  tileSize,
  cursor,
  onSelectTile,
}: {
  guesses: Guess[];
  current?: string;
  compact?: boolean;
  journal?: boolean;
  tileSize?: number;
  cursor?: number;
  onSelectTile?: (col: number) => void;
}) {
  const activeSlots = current !== undefined ? toSlots(current) : '';

  return (
    <View
      style={[
        s.board,
        tileSize !== undefined && s.boardGame,
        compact && s.boardCompact,
        journal && s.boardJournal,
      ]}
    >
      {Array.from({ length: 6 }, (_, row) => {
        const isCurrentRow = !compact && !journal && row === guesses.length && current !== undefined;
        return (
          <View key={row} style={s.tileRow}>
            {Array.from({ length: 5 }, (_, col) => (
              <Tile
                key={col}
                col={col}
                small={compact}
                journal={journal}
                size={tileSize}
                letter={
                  compact
                    ? ''
                    : (guesses[row]?.word[col] ??
                      (isCurrentRow ? activeSlots[col] : ''))
                }
                mark={guesses[row]?.marks[col]}
                isCursor={isCurrentRow && cursor === col}
                onSelect={isCurrentRow && onSelectTile ? () => onSelectTile(col) : undefined}
              />
            ))}
          </View>
        );
      })}
    </View>
  );
}

export function Keypad({
  onKey,
  guesses,
  cursor,
  onMoveCursor,
  feedback,
}: {
  onKey: (key: string) => void;
  guesses: Guess[];
  cursor?: number;
  onMoveCursor?: (delta: -1 | 1) => void;
  feedback?: ReactNode;
}) {
  const marks: Record<string, Mark> = {};
  const rank: Record<Mark, number> = { absent: 0, present: 1, correct: 2 };
  for (const guess of guesses)
    guess.word.split('').forEach((letter, i) => {
      const mark = guess.marks[i];
      if (!marks[letter] || rank[mark] > rank[marks[letter]])
        marks[letter] = mark;
    });

  return (
    <View style={s.keypadWrap}>
      {(feedback !== undefined || onMoveCursor !== undefined) && (
        <View style={s.keypadUtilityBar}>
          <View style={s.feedbackSlot}>{feedback}</View>
          {onMoveCursor && (
            <View style={s.cursorArrows}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Move cursor left"
                disabled={cursor === 0}
                onPress={() => {
                  hapticKeyTap();
                  onMoveCursor(-1);
                }}
                style={({ pressed }) => [
                  s.cursorKey,
                  cursor === 0 && s.cursorKeyDisabled,
                  pressed && s.cursorKeyPressed,
                ]}
              >
                <Text style={s.cursorKeyText}>‹</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Move cursor right"
                disabled={cursor === 4}
                onPress={() => {
                  hapticKeyTap();
                  onMoveCursor(1);
                }}
                style={({ pressed }) => [
                  s.cursorKey,
                  cursor === 4 && s.cursorKeyDisabled,
                  pressed && s.cursorKeyPressed,
                ]}
              >
                <Text style={s.cursorKeyText}>›</Text>
              </Pressable>
            </View>
          )}
        </View>
      )}
      <View style={s.keypad}>
        {rows.map((row, index) => (
          <View key={row} style={s.keyRow}>
            {index === 2 && (
              <Key label="ENTER" onPress={() => onKey('ENTER')} wide noTapHaptic />
            )}
            {row.split('').map((letter) => (
              <Key
                key={letter}
                label={letter}
                mark={marks[letter]}
                onPress={() => onKey(letter)}
              />
            ))}
            {index === 2 && (
              <Key label="⌫" onPress={() => onKey('DELETE')} wide />
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

function Key({
  label,
  onPress,
  mark,
  wide,
  noTapHaptic = false,
}: {
  label: string;
  onPress: () => void;
  mark?: Mark;
  wide?: boolean;
  noTapHaptic?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        label === '⌫' ? 'Delete letter' : `${label}${mark ? `, ${mark}` : ''}`
      }
      onPress={() => {
        if (!noTapHaptic) hapticKeyTap();
        onPress();
      }}
      style={({ pressed }) => [
        s.key,
        wide && s.keyWide,
        mark === 'correct' && s.tileCorrect,
        mark === 'present' && s.tilePresent,
        mark === 'absent' && s.tileAbsent,
        pressed && s.keyPressed,
      ]}
    >
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.75}
        style={[s.keyText, wide && s.keyTextWide, !!mark && s.tileLetterMarked]}
      >
        {label}
      </Text>
    </Pressable>
  );
}
