import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import type { ActiveMatch, ClosedLobby, Lobby, MatchResult, Snapshot } from '@worduel/shared';
import { mockLobby, mockPlayerId } from '@worduel/shared/fixtures';
import { guestSessionStore } from './guestSessionStorage';
import {
  connectLobbySocket,
  createLobbySocket,
  getGuestSession,
  leaveRoom,
  requestRoom,
  duelRequestTimeout,
  type LobbySocket,
} from './lobbyClient';

function normalizedServerUrl(value: string | undefined): string | null {
  const configured = value?.trim();
  if (!configured) return null;
  try {
    const url = new URL(configured);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.pathname !== '/' || url.search || url.hash) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

const closureMessages: Record<ClosedLobby['reason'], string> = {
  host_left: 'The host closed this room.',
  host_disconnected: 'The room closed after the host disconnected.',
  guest_disconnected: 'Your reconnect window expired. You can join another room.',
};

// No URL keeps the simulated lobby available for design preview and web.
export function useLobby() {
  const rawServerUrl = process.env.EXPO_PUBLIC_WORDUEL_SERVER_URL;
  const serverUrl = normalizedServerUrl(rawServerUrl);
  const configured = Boolean(rawServerUrl?.trim());
  const live = Platform.OS !== 'web' && configured;
  const [room, setRoom] = useState<Lobby | null>(null);
  const [duel, setDuel] = useState<ActiveMatch | MatchResult | null>(null);
  const [localDeadline, setLocalDeadline] = useState(0);
  const [pending, setPending] = useState(false);
  const [pendingMessage, setPendingMessage] = useState('');
  const [error, setError] = useState('');
  const [restoring, setRestoring] = useState(false);
  const restoringRef = useRef(false);
  const roomRef = useRef<Lobby | null>(null);
  const socketRef = useRef<LobbySocket | null>(null);
  const playerId = useRef('');
  const pendingRef = useRef(false);
  // shortcut: recovery retains the room in memory; persist its ID for force-quit recovery.
  const currentRoomId = useRef<string | null>(null);
  const latestVersion = useRef(-1);
  const operation = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const terminalMessage = useRef('');

  function updateRoom(next: Lobby | null) {
    roomRef.current = next;
    setRoom(next);
  }

  function updateRestoring(next: boolean) {
    restoringRef.current = next;
    setRestoring(next);
  }

  function closeRoom(message: string) {
    terminalMessage.current = message;
    currentRoomId.current = null;
    updateRoom(null);
    setDuel(null);
    updateRestoring(false);
    setError(message);
    const socket = socketRef.current;
    socketRef.current = null;
    socket?.disconnect();
    if (pendingRef.current) {
      operation.current++;
      abortRef.current?.abort();
      abortRef.current = null;
      pendingRef.current = false;
      setPending(false);
      setPendingMessage('');
    }
  }

  function applySnapshot(snapshot: Snapshot, refresh = false) {
    if (currentRoomId.current && snapshot.roomId !== currentRoomId.current) return;
    if (snapshot.version < latestVersion.current) return;
    if (snapshot.phase === 'active' && (refresh || snapshot.version > latestVersion.current)) {
      setLocalDeadline(Date.now() + Date.parse(snapshot.deadline) - Date.parse(snapshot.serverTime));
    }
    if (snapshot.version === latestVersion.current) return;
    currentRoomId.current = snapshot.roomId;
    latestVersion.current = snapshot.version;
    if (snapshot.phase === 'lobby') {
      updateRoom(snapshot);
    } else if (snapshot.phase === 'closed') {
      closeRoom(closureMessages[snapshot.reason]);
    } else {
      setDuel(snapshot);
      updateRoom(null);
      if (snapshot.phase === 'completed') updateRestoring(false);
      setError('');
    }
  }

  function watchConnection(socket: LobbySocket) {
    let generation = 0;
    async function restore(attempt: number) {
      const roomId = currentRoomId.current;
      const current = () => generation === attempt && socketRef.current === socket && socket.connected;
      if (!roomId || !current()) return;
      try {
        const reply = await socket.timeout(duelRequestTimeout).emitWithAck('state:get', { roomId });
        if (!current() || !restoringRef.current) return;
        if (reply.ok) {
          applySnapshot(reply.data, true);
          updateRestoring(false);
          setError('');
          return;
        }
        if (reply.code === 'RECONNECT_EXPIRED') {
          setError('Your reconnect window expired. Waiting for the result.');
          return;
        }
        if (reply.code === 'FORBIDDEN' || reply.code === 'NOT_FOUND') {
          closeRoom('This room is no longer available. Create or join another room.');
          return;
        }
      } catch {
        if (!current()) return;
      }
      setTimeout(() => { if (current() && restoringRef.current) void restore(attempt); }, 1000);
    }

    socket.on('state:update', (snapshot) => {
      if (socketRef.current === socket) applySnapshot(snapshot);
    });
    socket.on('connect', () => {
      if (restoringRef.current) void restore(generation);
    });
    socket.on('disconnect', (reason) => {
      if (socketRef.current !== socket || !currentRoomId.current) return;
      generation++;
      if (reason === 'io server disconnect') {
        closeRoom('This guest session was disconnected by the server.');
        return;
      }
      updateRestoring(true);
      setError('Connection lost. Reconnecting…');
    });
  }

  function enterMock(nickname: string, code?: string) {
    if (code !== undefined && code.trim().toUpperCase() !== mockLobby.code) {
      setError(`Use ${mockLobby.code} to join the preview room.`);
      return;
    }
    setError('');
    const players = mockLobby.players.map((player) => player.id === mockPlayerId ? { ...player, nickname } : player);
    updateRoom(code !== undefined
      ? { ...mockLobby, players: [{ ...players[1], role: 'host' }, { ...players[0], role: 'guest' }] }
      : { ...mockLobby, players });
  }

  async function enterLive(nickname: string, code?: string) {
    if (pendingRef.current) return;
    if (!serverUrl) {
      setError('Set EXPO_PUBLIC_WORDUEL_SERVER_URL to a valid server origin, such as http://192.168.1.10:3000.');
      return;
    }
    const currentOperation = ++operation.current;
    pendingRef.current = true;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPending(true);
    setPendingMessage('Connecting…');
    setError('');
    updateRestoring(false);
    terminalMessage.current = '';
    currentRoomId.current = null;
    latestVersion.current = -1;
    updateRoom(null);
    let socket: LobbySocket | null = null;
    try {
      const session = await getGuestSession(serverUrl, nickname.trim(), guestSessionStore, controller.signal);
      if (operation.current !== currentOperation) return;
      playerId.current = session.playerId;
      socket = createLobbySocket(serverUrl, session.credential);
      socketRef.current = socket;
      watchConnection(socket);
      await connectLobbySocket(socket);
      if (operation.current !== currentOperation) return;
      const result = await requestRoom(socket, code?.trim().toUpperCase());
      if (operation.current !== currentOperation) return;
      if (!result.ok) {
        if (roomRef.current) return;
        throw new Error(result.message);
      }
      applySnapshot(result.data);
    } catch (caught) {
      if (operation.current !== currentOperation) return;
      if (roomRef.current) return;
      socket?.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
      const timedOut = caught instanceof Error && /timed out|server did not respond|before the server responded/i.test(caught.message);
      setError(timedOut
        ? 'The room request timed out. It may have gone through; wait a moment before retrying.'
        : errorMessage(caught, 'Could not connect to the multiplayer server.'));
    } finally {
      if (operation.current === currentOperation) {
        abortRef.current = null;
        pendingRef.current = false;
        setPending(false);
        setPendingMessage('');
      }
    }
  }

  function enter(nickname: string, code?: string) {
    if (pendingRef.current) return;
    if (!live) {
      enterMock(nickname, code);
      return;
    }
    void enterLive(nickname, code);
  }

  function setReady(ready: boolean) {
    const current = roomRef.current;
    if (!current) return;
    if (live) {
      void runDuelCommand('Updating ready status…', async (socket) => {
        const reply = await socket.timeout(duelRequestTimeout).emitWithAck('room:ready', { roomId: current.roomId, ready });
        if (!reply.ok) throw new Error(reply.message);
        if (socketRef.current !== socket) return;
        applySnapshot(reply.data);
      });
      return;
    }
    updateRoom({ ...current, version: current.version + 1, players: current.players.map((player) =>
      player.id === mockPlayerId ? { ...player, ready } : player) });
  }

  async function runDuelCommand(label: string, action: (socket: LobbySocket) => Promise<boolean | void>) {
    if (pendingRef.current || restoringRef.current) return false;
    const socket = socketRef.current;
    if (!socket?.connected) {
      setError('Connection to the duel server was lost.');
      return false;
    }
    const currentOperation = operation.current;
    pendingRef.current = true;
    setPending(true);
    setPendingMessage(label);
    setError('');
    try {
      return await action(socket) !== false;
    } catch (error) {
      if (operation.current === currentOperation) {
        setError(errorMessage(error, 'The server did not respond. Try again.'));
      }
      return false;
    } finally {
      if (operation.current === currentOperation) {
        pendingRef.current = false;
        setPending(false);
        setPendingMessage('');
      }
    }
  }

  function refreshDuel(matchId: string) {
    return runDuelCommand('Checking result…', async (socket) => {
      const reply = await socket.timeout(duelRequestTimeout).emitWithAck('state:get', { matchId });
      if (!reply.ok) throw new Error(reply.message);
      if (socketRef.current !== socket) return false;
      applySnapshot(reply.data, true);
    });
  }

  async function submitGuess(matchId: string, submissionId: string, word: string) {
    let rejected = false;
    const confirmed = await runDuelCommand('Submitting guess…', async (socket) => {
      const reply = await socket.timeout(duelRequestTimeout).emitWithAck('match:guess', { matchId, submissionId, word });
      if (socketRef.current !== socket) return false;
      if (!reply.ok) {
        rejected = true;
        if (reply.code === 'MATCH_ENDED') {
          const state = await socket.timeout(duelRequestTimeout).emitWithAck('state:get', { matchId });
          if (socketRef.current !== socket) return false;
          if (state.ok) {
            applySnapshot(state.data);
            return;
          }
        }
        setError(reply.message);
        return;
      }
      applySnapshot(reply.data.state);
    });
    if (rejected) return 'rejected';
    return confirmed ? 'accepted' : 'unknown';
  }

  function dismissDuel() {
    if (duel?.phase !== 'completed') return;
    const { roomId } = duel;
    const socket = socketRef.current;
    // Detach before navigating so a late acknowledgement or update cannot reopen the result.
    operation.current++;
    socketRef.current = null;
    currentRoomId.current = null;
    latestVersion.current = -1;
    pendingRef.current = false;
    setPending(false);
    setPendingMessage('');
    setError('');
    updateRestoring(false);
    setDuel(null);
    if (socket) {
      void leaveRoom(socket, roomId).catch(() => {
        // If the notification cannot be delivered, the server expires the room on its own.
      }).finally(() => socket.disconnect());
    }
  }

  function leave() {
    if (pendingRef.current) return;
    const currentOperation = ++operation.current;
    pendingRef.current = true;
    abortRef.current?.abort();
    abortRef.current = null;
    const socket = socketRef.current;
    const currentRoom = roomRef.current;
    setError('');
    terminalMessage.current = '';

    if (!live || !socket) {
      socketRef.current = null;
      currentRoomId.current = null;
      latestVersion.current = -1;
      updateRoom(null);
      socket?.disconnect();
      pendingRef.current = false;
      setPending(false);
      setPendingMessage('');
      return;
    }
    if (!currentRoom) {
      socketRef.current = null;
      socket.disconnect();
      updateRestoring(false);
      currentRoomId.current = null;
      latestVersion.current = -1;
      pendingRef.current = false;
      setPending(false);
      setPendingMessage('');
      return;
    }
    setPending(true);
    setPendingMessage('Leaving room…');
    let shouldDisconnect = false;
    void leaveRoom(socket, currentRoom.roomId).then((result) => {
      if (operation.current !== currentOperation) return;
      if (!result.ok) {
        if (terminalMessage.current) {
          setError(terminalMessage.current);
          return;
        }
        setError(result.message);
        return;
      }
      shouldDisconnect = true;
      socketRef.current = null;
      currentRoomId.current = null;
      latestVersion.current = -1;
      updateRoom(null);
    }).catch(() => {
      if (operation.current === currentOperation) {
        setError(terminalMessage.current || 'Could not confirm leaving the room. Check your connection before starting another room.');
      }
    }).finally(() => {
      if (shouldDisconnect) socket.disconnect();
      if (operation.current === currentOperation) {
        pendingRef.current = false;
        setPending(false);
        setPendingMessage('');
      }
    });
  }

  function clearError() {
    setError('');
  }

  useEffect(() => () => {
    operation.current++;
    pendingRef.current = false;
    abortRef.current?.abort();
    socketRef.current?.disconnect();
    socketRef.current = null;
  }, []);

  return { room, duel, localDeadline, playerId: live ? playerId.current : mockPlayerId, serverUrl: live ? serverUrl : null,
    pending, pendingMessage, error, live, restoring, enter, setReady, leave, clearError, submitGuess, refreshDuel, dismissDuel };
}
