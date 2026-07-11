/**
 * GameRoom Durable Object
 *
 * Manages WebSocket connections for a single game room.
 * Handles player join/leave and message broadcasting.
 *
 * Uses the WebSocket Hibernation API:
 * - Sessions survive DO eviction (metadata stored via serializeAttachment)
 * - Stale connections are cleaned up by an alarm instead of setInterval
 */

// Client sends a PING every 5s; allow 6 missed beats before considering stale.
const STALE_TIMEOUT_MS = 30 * 1000;
const CLEANUP_INTERVAL_MS = 15 * 1000;

export class GameRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const roomId = url.searchParams.get('room');
    // Colour is assigned by the registry before the socket connects and passed
    // in the query string. Pinning it here lets the server stamp every message
    // with the true sender, so a client cannot spoof the other player's colour.
    const rawColor = url.searchParams.get('color');
    const color = rawColor === 'red' || rawColor === 'blue' ? rawColor : null;

    // Handle WebSocket upgrade
    if (request.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      // Hibernation-friendly accept: the runtime keeps the socket alive
      // even if this DO instance is evicted from memory.
      this.state.acceptWebSocket(server);

      // Session metadata persisted on the socket itself
      server.serializeAttachment({
        id: crypto.randomUUID(),
        roomId,
        color,
        lastSeen: Date.now(),
      });

      // Make sure the stale-connection alarm is scheduled
      const currentAlarm = await this.state.storage.getAlarm();
      if (currentAlarm === null) {
        await this.state.storage.setAlarm(Date.now() + CLEANUP_INTERVAL_MS);
      }

      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('Expected WebSocket', { status: 400 });
  }

  webSocketMessage(ws, message) {
    try {
      const msg = JSON.parse(message);
      const session = ws.deserializeAttachment() || {};

      session.lastSeen = Date.now();
      // Fall back to the message's claimed sender only if the socket has no
      // pinned colour (e.g. legacy clients that don't send it in the URL).
      if (!session.color && msg.sender) session.color = msg.sender;
      ws.serializeAttachment(session);

      // Stamp the authoritative sender so clients can't impersonate a colour.
      if (session.color) msg.sender = session.color;

      // Handle Heartbeat
      if (msg.type === 'PING') {
        ws.send(JSON.stringify({ type: 'PONG' }));
        if (session.color) {
          this.broadcast({ type: 'PRESENCE', sender: session.color }, ws);
        }
        return;
      }

      // Add sender info and broadcast to all other clients
      msg.senderId = session.id;
      this.broadcast(msg, ws);
    } catch (e) {
      console.error('Failed to parse message:', e);
    }
  }

  webSocketClose(ws) {
    this.handleDisconnect(ws);
  }

  webSocketError(ws) {
    this.handleDisconnect(ws);
  }

  handleDisconnect(ws) {
    const session = ws.deserializeAttachment() || {};

    if (session.color && session.roomId) {
      this.informRegistryOfLeave(session.roomId, session.color);
    }

    // Notify others about disconnect
    this.broadcast({ type: 'PLAYER_LEFT', senderId: session.id }, ws);
  }

  // Periodic stale-connection cleanup (replaces the old setInterval)
  async alarm() {
    const now = Date.now();

    for (const ws of this.state.getWebSockets()) {
      const session = ws.deserializeAttachment() || {};
      if (now - (session.lastSeen || 0) > STALE_TIMEOUT_MS) {
        try {
          // webSocketClose() will fire and handle registry/broadcast cleanup
          ws.close(1001, 'Stale connection');
        } catch (e) {
          console.error('Failed to close stale socket:', e);
        }
      }
    }

    // Keep the alarm running while there are open connections
    if (this.state.getWebSockets().length > 0) {
      await this.state.storage.setAlarm(Date.now() + CLEANUP_INTERVAL_MS);
    }
  }

  async informRegistryOfLeave(roomId, color) {
    const registryId = this.env.ROOM_REGISTRY.idFromName('global');
    const registry = this.env.ROOM_REGISTRY.get(registryId);
    try {
      await registry.fetch(new Request('http://internal/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId,
          color,
          action: 'leave'
        })
      }));
    } catch (e) {
      console.error('Failed to notify registry of player leave:', e);
    }
  }

  /**
   * Broadcast message to all connected clients except sender
   */
  broadcast(msg, sender = null) {
    const message = JSON.stringify(msg);
    for (const ws of this.state.getWebSockets()) {
      if (ws !== sender && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(message);
        } catch (e) {
          console.error('Failed to send broadcast:', e);
        }
      }
    }
  }
}
