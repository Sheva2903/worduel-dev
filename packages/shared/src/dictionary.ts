import answerList from './answers.json';
import wordList from './words.json';
import definitionMap from './definitions.json';

export const answers: readonly string[] = answerList;
export const validWords: ReadonlySet<string> = new Set(wordList);
export const definitions: Readonly<Record<string, string>> = definitionMap;
export const dictionaryVersion = 'letterpress-f4976d6-cfreshman-c46f451-1';

export function getWordDefinition(word?: string | null): string | undefined {
  if (!word) return undefined;
  return definitions[word.toUpperCase()];
}
