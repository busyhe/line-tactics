import { NetworkMessage } from '../types';
import { getWsUrl } from './endpoints';

type MessageCallback = (msg: NetworkMessage) => void;
type StatusCallback = (connected: boolean) => void;

/**
 * NetworkService
 *
 * Handles communication between players.
 *
 * MODE:
 * 1. 'BroadcastChannel' (Default): Works across tabs on the same device. Serverless. Great for demos.
 * 2. 'WebSocket': Connects to a Cloudflare Worker (or any WS server).
 *
 * To enable Cloudflare Worker support, set VITE_WS_URL environment variable.
 * Example: VITE_WS_URL=wss://your-worker.workers.dev/websocket
 */
export class NetworkService {
  private channel: BroadcastChannel | null = null;
  private socket: WebSocket | null = null;
  private onMessage: MessageCallback | null = null;
  private onStatus: StatusCallback | null = null;
  private roomId: string = '';
  private color: string | null = null;
  private intentionalClose = false;
  private hasConnectedBefore = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  // Exponential backoff: 1s, 2s, 4s ... capped, then give up.
  private static readonly RECONNECT_BASE_MS = 1000;
  private static readonly RECONNECT_MAX_MS = 30000;
  private static readonly MAX_RECONNECT_ATTEMPTS = 8;

  // WebSocket URL (from env var, else derived from browser location)
  private wsUrl = getWsUrl();

  constructor(onMessage: MessageCallback, onStatus?: StatusCallback) {
    this.onMessage = onMessage;
    this.onStatus = onStatus || null;
  }

  /** Whether the underlying transport is currently open and usable. */
  isConnected(): boolean {
    if (this.useWebSocket) {
      return this.socket?.readyState === WebSocket.OPEN;
    }
    return this.channel !== null;
  }

  private useWebSocket = true; // Always try WebSocket first if auto-detected

  connect(roomId: string, color?: string) {
    this.roomId = roomId;
    this.color = color ?? null;

    if (this.useWebSocket) {
      this.connectWebSocket(roomId);
    } else {
      this.connectBroadcastChannel(roomId);
    }
  }

  private connectBroadcastChannel(roomId: string) {
    console.log(`[Network] Connecting via BroadcastChannel to room: ${roomId}`);
    this.channel = new BroadcastChannel(`line-tactics-${roomId}`);
    this.channel.onmessage = (event) => {
      if (this.onMessage) {
        this.onMessage(event.data as NetworkMessage);
      }
    };
    // Announce join
    this.send({ type: 'JOIN' });
  }

  private connectWebSocket(roomId: string) {
    console.log(`[Network] Connecting via WebSocket to room: ${roomId}`);
    // Append Room ID (and assigned color, so the server can stamp messages
    // authoritatively and reject sender spoofing) to the URL query.
    const params = new URLSearchParams({ room: roomId });
    if (this.color) params.set('color', this.color);
    this.socket = new WebSocket(`${this.wsUrl}?${params.toString()}`);

    this.socket.onopen = () => {
      console.log('[Network] WS Connected');
      this.reconnectAttempts = 0;
      this.onStatus?.(true);
      if (this.hasConnectedBefore) {
        // Reconnected mid-game: ask the opponent for the full game state
        // instead of JOIN (which would reset the game).
        this.send({ type: 'SYNC_REQUEST' });
      } else {
        this.send({ type: 'JOIN' });
      }
      this.hasConnectedBefore = true;
    };

    this.socket.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (this.onMessage) this.onMessage(msg);
      } catch (e) {
        console.error('Failed to parse WS message', e);
      }
    };

    this.socket.onclose = () => {
      console.log('[Network] WS Disconnected');
      this.onStatus?.(false);

      if (this.intentionalClose) return;

      // Auto-reconnect with exponential backoff, up to a maximum number of
      // attempts, so a dead server doesn't spin forever.
      if (this.reconnectAttempts >= NetworkService.MAX_RECONNECT_ATTEMPTS) {
        console.warn('[Network] Giving up reconnecting after max attempts');
        return;
      }

      const delay = Math.min(
        NetworkService.RECONNECT_BASE_MS * 2 ** this.reconnectAttempts,
        NetworkService.RECONNECT_MAX_MS
      );
      this.reconnectAttempts++;
      console.log(
        `[Network] Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts})...`
      );
      this.reconnectTimer = setTimeout(() => {
        this.connectWebSocket(this.roomId);
      }, delay);
    };
  }

  /** Sends a message. Returns false if the transport is not currently open. */
  send(msg: NetworkMessage): boolean {
    if (
      this.useWebSocket &&
      this.socket &&
      this.socket.readyState === WebSocket.OPEN
    ) {
      this.socket.send(JSON.stringify(msg));
      return true;
    } else if (!this.useWebSocket && this.channel) {
      this.channel.postMessage(msg);
      return true;
    }
    return false;
  }

  disconnect() {
    this.intentionalClose = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.channel) {
      this.channel.close();
      this.channel = null;
    }
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }
}
