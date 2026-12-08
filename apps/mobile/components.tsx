import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import type { Guess, Mark } from './game';
import { colors as C } from './theme';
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
  rightAction?: React.ReactNode;
}) {
  return (
    <View style={s.header}>
      {onBack ? <Pressable
        accessibilityRole="button"
        accessibilityLabel="Go back"
        onPress={onBack}
        style={({ pressed }) => [s.back, pressed && s.backPressed]}
      >
        <Text style={s.backText}>‹</Text>
      </Pressable> : <View style={s.headerSpacer} />}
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
}: {
  letter?: string;
  mark?: Mark;
  small?: boolean;
  journal?: boolean;
  size?: number;
}) {
  const popAnim = useRef(new Animated.Value(1)).current;
  const prevLetter = useRef(letter);

  // Zoom / pop animation when typing a letter into an active tile
  useEffect(() => {
    if (letter && !prevLetter.current && !mark && !small && !journal) {
      popAnim.setValue(0.82);
      Animated.spring(popAnim, {
        toValue: 1,
        friction: 5,
        tension: 150,
        useNativeDriver: true,
      }).start();
    }
    prevLetter.current = letter;
  }, [letter, mark, small, journal, popAnim]);

  const label = mark
    ? `${letter ? `${letter}, ` : ''}${mark === 'correct' ? 'correct position' : mark === 'present' ? 'in word, wrong position' : 'not in word'}`
    : letter || 'empty';

  const isFilled = !!letter && !mark;
  const glyph = mark && { correct: '✓', present: '~', absent: '×' }[mark];

  return (
    <Animated.View
      accessible
      accessibilityLabel={label}
      style={[
        s.tile,
        small && s.tileSmall,
        journal && s.tileJournal,
        size !== undefined && { width: size, height: size },
        isFilled && s.tileFilled,
        mark === 'correct' && s.tileCorrect,
        mark === 'present' && s.tilePresent,
        mark === 'absent' && s.tileAbsent,
        { transform: [{ scale: popAnim }] },
      ]}
    >
      {!!letter && <Text style={[s.tileLetter, !!mark && s.tileLetterMarked]}>{letter}</Text>}
      {glyph && (
        <Text accessible={false} style={[s.tileGlyph, !letter && s.tileGlyphCentered, small && s.tileGlyphSmall]}>
          {glyph}
        </Text>
      )}
    </Animated.View>
  );
}

export function GuessFeedback({ guesses }: { guesses: Guess[] }) {
  const [expanded, setExpanded] = useState(false);
  if (!guesses.length) return null;
  return (
    <View style={s.feedback}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(!expanded)}
        style={({ pressed }) => [
          s.feedbackButton,
          pressed && s.feedbackButtonPressed,
        ]}
      >
        <Text style={s.feedbackButtonText}>
          {expanded ? 'Hide letter feedback' : 'View letter feedback'}
        </Text>
      </Pressable>
      {expanded &&
        guesses.map((guess, index) => (
          <Text key={index} style={s.feedbackText}>
            {guess.word}:{' '}
            {guess.word
              .split('')
              .map(
                (letter, i) =>
                  `${letter} ${guess.marks[i] === 'correct' ? 'right place' : guess.marks[i] === 'present' ? 'in word, wrong place' : 'not in word'}`,
              )
              .join(' · ')}
          </Text>
        ))}
    </View>
  );
}

export function Board({
  guesses,
  current,
  compact = false,
  journal = false,
  tileSize,
}: {
  guesses: Guess[];
  current?: string;
  compact?: boolean;
  journal?: boolean;
  tileSize?: number;
}) {
  return (
    <View
      style={[
        s.board,
        tileSize !== undefined && s.boardGame,
        compact && s.boardCompact,
        journal && s.boardJournal,
      ]}
    >
      {Array.from({ length: 6 }, (_, row) => (
        <View key={row} style={s.tileRow}>
          {Array.from({ length: 5 }, (_, col) => (
            <Tile
              key={col}
              small={compact}
              journal={journal}
              size={tileSize}
              letter={
                compact
                  ? ''
                  : (guesses[row]?.word[col] ??
                    (row === guesses.length ? current?.[col] : ''))
              }
              mark={guesses[row]?.marks[col]}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

export function Keypad({
  onKey,
  guesses,
}: {
  onKey: (key: string) => void;
  guesses: Guess[];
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
    <View style={s.keypad}>
      {rows.map((row, index) => (
        <View key={row} style={s.keyRow}>
          {index === 2 && (
            <Key label="ENTER" onPress={() => onKey('ENTER')} wide />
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
  );
}

function Key({
  label,
  onPress,
  mark,
  wide,
}: {
  label: string;
  onPress: () => void;
  mark?: Mark;
  wide?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        label === '⌫' ? 'Delete letter' : `${label}${mark ? `, ${mark}` : ''}`
      }
      onPress={onPress}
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
        style={[s.keyText, wide && s.keyTextWide, !!mark && s.tileLetterMarked]}
      >
        {label}
      </Text>
    </Pressable>
  );
}
