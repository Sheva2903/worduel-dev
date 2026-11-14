import type { Storage } from './storage';

export function openStorage(): Storage {
  return {
    read: () => localStorage.getItem('worduel.app-state'),
    write: (value) => localStorage.setItem('worduel.app-state', value),
  };
}
