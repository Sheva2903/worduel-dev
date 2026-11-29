import { useState } from 'react';
import type { Lobby } from '@worduel/shared';
import { mockLobby, mockPlayerId } from '@worduel/shared/fixtures';

// Preview only. Real clients will use the authenticated, versioned socket contract.
export function useLobby() {
  const [room, setRoom] = useState<Lobby | null>(null);
  const [error, setError] = useState('');

  function enter(nickname: string, code?: string) {
    if (code !== undefined && code.trim().toUpperCase() !== mockLobby.code) {
      setError(`Use ${mockLobby.code} to join the preview room.`);
      return;
    }
    setError('');
    const players = mockLobby.players.map((player) => player.id === mockPlayerId ? { ...player, nickname } : player);
    if (code !== undefined) setRoom({ ...mockLobby, players: [{ ...players[1], role: 'host' }, { ...players[0], role: 'guest' }] });
    else setRoom({ ...mockLobby, players });
  }

  function setReady(ready: boolean) {
    setRoom((current) => current && { ...current, version: current.version + 1, players: current.players.map((player) =>
      player.id === mockPlayerId ? { ...player, ready } : player) });
  }

  function leave() {
    setRoom(null);
    setError('');
  }

  return { room, playerId: mockPlayerId, pending: false, error, enter, setReady, leave, clearError: () => setError('') };
}
