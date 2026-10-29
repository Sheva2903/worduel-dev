import { Pressable, Text, View } from 'react-native';
import type { Guess, Mark } from './game';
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
        pressed && s.pressed,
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
}: {
  title: string;
  onBack: () => void;
}) {
  return (
    <View style={s.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Go back"
        onPress={onBack}
        style={s.back}
      >
        <Text style={s.backText}>‹</Text>
      </Pressable>
      <Text style={s.headerTitle}>{title}</Text>
      <View style={s.headerSpacer} />
    </View>
  );
}

function Tile({
  letter = '',
  mark,
  small = false,
}: {
  letter?: string;
  mark?: Mark;
  small?: boolean;
}) {
  const symbol =
    mark === 'correct'
      ? '●'
      : mark === 'present'
        ? '◆'
        : mark === 'absent'
          ? '–'
          : '';
  const label = mark
    ? `${letter ? `${letter}, ` : ''}${mark === 'correct' ? 'correct position' : mark === 'present' ? 'in word, wrong position' : 'not in word'}`
    : letter || 'empty';
  return (
    <View
      accessible
      accessibilityLabel={label}
      style={[
        s.tile,
        small && s.tileSmall,
        mark === 'correct' && s.tileCorrect,
        mark === 'present' && s.tilePresent,
        mark === 'absent' && s.tileAbsent,
      ]}
    >
      <Text
        style={[
          s.tileLetter,
          small && s.tileLetterSmall,
          !!mark && s.tileLetterMarked,
        ]}
      >
        {letter}
      </Text>
      {!!mark && (
        <Text style={[s.tileSymbol, small && s.tileSymbolSmall]}>{symbol}</Text>
      )}
    </View>
  );
}

export function Board({
  guesses,
  current,
  compact = false,
}: {
  guesses: Guess[];
  current?: string;
  compact?: boolean;
}) {
  return (
    <View style={[s.board, compact && s.boardCompact]}>
      {Array.from({ length: 6 }, (_, row) => (
        <View key={row} style={s.tileRow}>
          {Array.from({ length: 5 }, (_, col) => (
            <Tile
              key={col}
              small={compact}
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
        pressed && s.pressed,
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
