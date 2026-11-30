import * as SecureStore from 'expo-secure-store';
import { guestSessionKey, type GuestSessionStore } from './lobbyClient';

export const guestSessionStore: GuestSessionStore = {
  read: () => SecureStore.getItemAsync(guestSessionKey),
  write: (value) => SecureStore.setItemAsync(guestSessionKey, value),
  remove: () => SecureStore.deleteItemAsync(guestSessionKey),
};
