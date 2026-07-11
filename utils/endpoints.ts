/** Room IDs are 1-8 uppercase alphanumerics. Keep in sync with the Worker. */
export const ROOM_ID_PATTERN = /^[A-Z0-9]{1,8}$/;

export const isValidRoomId = (id: string): boolean =>
  ROOM_ID_PATTERN.test(id);

/**
 * Centralised endpoint resolution.
 *
 * All of these derive from a single source: the VITE_WS_URL env var if set,
 * otherwise the current browser origin (useful for custom domains where the
 * Worker serves the app and the WebSocket from the same host).
 */

/** The WebSocket base URL, e.g. wss://host/websocket */
export const getWsUrl = (): string => {
  const configured = import.meta.env.VITE_WS_URL;
  if (configured) return configured;
  if (typeof window === 'undefined') return '';
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/websocket`;
};

/** The lobby WebSocket URL, e.g. wss://host/lobby-ws */
export const getLobbyWsUrl = (): string =>
  getWsUrl().replace('/websocket', '/lobby-ws');

/** The HTTP(S) API base URL (same host as the WebSocket, without the path). */
export const getApiBaseUrl = (): string => {
  const configured = import.meta.env.VITE_WS_URL;
  if (configured) {
    return configured
      .replace('wss://', 'https://')
      .replace('ws://', 'http://')
      .replace('/websocket', '');
  }
  if (typeof window === 'undefined') return '';
  return `${window.location.protocol}//${window.location.host}`;
};
