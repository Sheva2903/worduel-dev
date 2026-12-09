export const WORD_LENGTH = 5;

export function toSlots(current: string): string {
  return current.toUpperCase().replace(/[^A-Z ]/g, ' ').padEnd(WORD_LENGTH, ' ').slice(0, WORD_LENGTH);
}

export function serializeSlots(slots: string): string {
  return toSlots(slots).replace(/ +$/, '');
}

export function isCompleteDraft(current: string): boolean {
  return /^[A-Z]{5}$/.test(toSlots(current));
}

export function initialCursor(current: string): number {
  const slots = toSlots(current);
  const firstEmpty = slots.indexOf(' ');
  return firstEmpty === -1 ? WORD_LENGTH - 1 : firstEmpty;
}

export function typeLetterAt(
  current: string,
  cursor: number,
  letter: string,
): { nextCurrent: string; nextCursor: number } {
  const clean = letter.toUpperCase().slice(0, 1);
  if (!/^[A-Z]$/.test(clean)) return { nextCurrent: current, nextCursor: cursor };
  const index = Math.max(0, Math.min(WORD_LENGTH - 1, cursor));
  const chars = toSlots(current).split('');
  chars[index] = clean;
  return {
    nextCurrent: serializeSlots(chars.join('')),
    nextCursor: Math.min(index + 1, WORD_LENGTH - 1),
  };
}

export function deleteAt(
  current: string,
  cursor: number,
): { nextCurrent: string; nextCursor: number } {
  const index = Math.max(0, Math.min(WORD_LENGTH - 1, cursor));
  const chars = toSlots(current).split('');
  if (chars[index] !== ' ') {
    chars[index] = ' ';
    return {
      nextCurrent: serializeSlots(chars.join('')),
      nextCursor: index,
    };
  }
  if (index > 0) {
    chars[index - 1] = ' ';
    return {
      nextCurrent: serializeSlots(chars.join('')),
      nextCursor: index - 1,
    };
  }
  return { nextCurrent: serializeSlots(chars.join('')), nextCursor: 0 };
}

export function moveCursor(cursor: number, delta: -1 | 1): number {
  return Math.max(0, Math.min(WORD_LENGTH - 1, cursor + delta));
}
