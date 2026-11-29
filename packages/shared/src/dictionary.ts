import answerList from './answers.json';
import wordList from './words.json';

export const answers: readonly string[] = answerList;
export const validWords: ReadonlySet<string> = new Set(wordList);
export const dictionaryVersion = 'letterpress-f4976d6-cfreshman-c46f451-1';
