import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, Lobby, LobbyResult, ServerToClientEvents } from '@worduel/shared';

type LobbySocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function useLobby() {
  const socketRef = useRef<LobbySocket | null>(null);
  const busy = useRef(false);
  const [room, setRoom] = useState<Lobby | null>(null);
  const [playerId, setPlayerId] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  function closeSocket() {
    const socket = socketRef.current;
    socketRef.current = null;
    socket?.removeAllListeners();
    socket?.disconnect();
    busy.current = false;
  }

  useEffect(() => () => closeSocket(), []);

  function leave() {
    closeSocket();
    setRoom(null);
    setPlayerId('');
    setPending(false);
    setError('');
  }

  function fail(socket: LobbySocket, message: string) {
    if (socketRef.current !== socket) return;
    closeSocket();
    setRoom(null);
    setPlayerId('');
    setPending(false);
    setError(message);
  }

  function enter(nickname: string, code?: string) {
    if (busy.current || socketRef.current) return;
    const url = process.env.EXPO_PUBLIC_SERVER_URL?.trim();
    if (!url) {
      setError('Server address is not configured. See the setup instructions.');
      return;
    }
    busy.current = true;
    setPending(true);
    setError('');
    let socket: LobbySocket;
    try {
      socket = io(url, { autoConnect: false, reconnection: false, timeout: 5000, transports: ['websocket'] });
    } catch {
      busy.current = false;
      setPending(false);
      setError('Invalid server address. Check the setup instructions.');
      return;
    }
    socketRef.current = socket;
    socket.on('connect_error', () => fail(socket, 'Cannot reach the server. Check its address and Wi-Fi.'));
    socket.on('disconnect', () => fail(socket, 'Connection lost. Create or join the room again.'));
    socket.on('room:update', (nextRoom) => {
      if (socketRef.current === socket) setRoom(nextRoom);
    });
    socket.on('connect', () => {
      const handleReply = (error: Error | null, result: LobbyResult) => {
        if (socketRef.current !== socket) return;
        if (error || !result) return fail(socket, 'The server did not respond. Please try again.');
        if (!result.ok) return fail(socket, result.error);
        busy.current = false;
        setPlayerId(socket.id ?? '');
        setRoom(result.lobby);
        setPending(false);
      };
      if (code === undefined) socket.timeout(5000).emit('room:create', { nickname }, handleReply);
      else socket.timeout(5000).emit('room:join', { nickname, code }, handleReply);
    });
    socket.connect();
  }

  function setReady(ready: boolean) {
    const socket = socketRef.current;
    if (!socket || !socket.connected || busy.current) return;
    busy.current = true;
    setPending(true);
    setError('');
    socket.timeout(5000).emit('room:ready', { ready }, (error, result) => {
      if (socketRef.current !== socket) return;
      if (error || !result) return fail(socket, 'The server did not respond. Create or join the room again.');
      busy.current = false;
      setPending(false);
      if (!result.ok) setError(result.error);
    });
  }

  return { room, playerId, pending, error, enter, setReady, leave, clearError: () => setError('') };
}
