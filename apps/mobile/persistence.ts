import { openDatabaseSync } from 'expo-sqlite';
import { sqliteStorage } from './sqliteStorage';

export function openStorage() {
  return sqliteStorage(openDatabaseSync('worduel.db'));
}
