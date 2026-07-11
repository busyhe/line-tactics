/**
 * RoomRegistry Durable Object
 *
 * Manages global list of active rooms with player info.
 * Stores: { roomId: { redPlayer: bool, bluePlayer: bool, createdAt: timestamp, lastActivity: timestamp } }
 *
 * Auto-cleanup:
 * - Rooms with no players are deleted immediately
 * - Rooms inactive for ROOM_TIMEOUT_MS (1 minute) are cleaned up
 *   (clients in an active game send a heartbeat every 5 seconds)
 *
 * Lobby connections use the WebSocket Hibernation API so the online count
 * survives DO eviction/redeploys instead of resetting to zero.
 */

const ROOM_TIMEOUT_MS = 1 * 60 * 1000; // 1 minute

// Room IDs are 1-8 uppercase alphanumerics. Keep in sync with the client.
const ROOM_ID_PATTERN = /^[A-Z0-9]{1,8}$/;

export class RoomRegistry {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  /** Number of currently connected lobby clients. */
  onlineCount() {
    return this.state.getWebSockets().length;
  }

  async fetch(request) {
    const url = new URL(request.url);

    // Handle WebSocket upgrade for Lobby
    if (request.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      // Hibernation-friendly accept: the runtime keeps the socket alive even
      // if this DO instance is evicted from memory.
      this.state.acceptWebSocket(server);

      // Send current state to the newcomer and notify everyone of the new count
      const rooms = await this.cleanupRooms();
      const count = this.onlineCount();
      server.send(JSON.stringify(this.prepareRoomData(rooms, count)));
      this.broadcastUpdate(rooms, count);

      return new Response(null, { status: 101, webSocket: client });
    }

    // GET /rooms - List all rooms that need players
    if (request.method === 'GET' && url.pathname === '/rooms') {
      const rooms = await this.cleanupRooms();
      const data = this.prepareRoomData(rooms, this.onlineCount());
      return new Response(JSON.stringify(data), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // POST /register - Register or update a room
    if (request.method === 'POST' && url.pathname === '/register') {
      const { roomId, color, action } = await request.json();

      if (typeof roomId !== 'string' || !ROOM_ID_PATTERN.test(roomId)) {
        return new Response(
          JSON.stringify({ success: false, error: 'INVALID_ROOM' }),
          { headers: { 'Content-Type': 'application/json' } }
        );
      }

      const rooms = await this.state.storage.get('rooms') || {};
      const now = Date.now();

      if (action === 'join') {
        if (!rooms[roomId]) {
          rooms[roomId] = {
            redPlayer: false,
            bluePlayer: false,
            createdAt: now,
            lastActivity: now
          };
        }

        // Auto-assign color if requested color is taken
        let finalColor = color;
        if (color === 'red' && rooms[roomId].redPlayer) finalColor = 'blue';
        if (color === 'blue' && rooms[roomId].bluePlayer) finalColor = 'red';

        // Check if room is full
        if (rooms[roomId].redPlayer && rooms[roomId].bluePlayer) {
          return new Response(JSON.stringify({ success: false, error: 'ROOM_FULL' }), {
            headers: { 'Content-Type': 'application/json' }
          });
        }

        rooms[roomId].lastActivity = now;
        if (finalColor === 'red') rooms[roomId].redPlayer = true;
        if (finalColor === 'blue') rooms[roomId].bluePlayer = true;

        await this.state.storage.put('rooms', rooms);
        this.broadcastUpdate(rooms, this.onlineCount());
        return new Response(JSON.stringify({ success: true, assignedColor: finalColor }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (action === 'leave') {
        if (rooms[roomId]) {
          if (color === 'red') rooms[roomId].redPlayer = false;
          if (color === 'blue') rooms[roomId].bluePlayer = false;

          // Remove room if empty (last player left)
          if (!rooms[roomId].redPlayer && !rooms[roomId].bluePlayer) {
            delete rooms[roomId];
          }
          await this.state.storage.put('rooms', rooms);
          this.broadcastUpdate(rooms, this.onlineCount());
        }
      } else if (action === 'heartbeat') {
        // Update activity timestamp
        if (rooms[roomId]) {
          rooms[roomId].lastActivity = now;
          await this.state.storage.put('rooms', rooms);
        }
      }

      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    return new Response('Not Found', { status: 404 });
  }

  // Lobby clients are read-only; nothing to handle, but the method must exist
  // for the hibernation API.
  webSocketMessage() {}

  async webSocketClose(ws) {
    try {
      ws.close();
    } catch (e) {
      // already closing
    }
    const rooms = await this.state.storage.get('rooms') || {};
    this.broadcastUpdate(rooms, this.onlineCount());
  }

  webSocketError() {}

  prepareRoomData(rooms, totalOnlineCount) {
    const allRooms = Object.entries(rooms)
      .map(([roomId, info]) => ({
        roomId,
        hasRed: info.redPlayer,
        hasBlue: info.bluePlayer,
        createdAt: info.createdAt,
        isFull: info.redPlayer && info.bluePlayer,
        isAvailable: !info.redPlayer || !info.bluePlayer
      }));

    // Sort:
    // 1. Available rooms first (one slot open)
    // 2. Both slots taken (full)
    // 3. Within groups, by createdAt descending (newest first)
    allRooms.sort((a, b) => {
      if (a.isAvailable && !b.isAvailable) return -1;
      if (!a.isAvailable && b.isAvailable) return 1;
      return b.createdAt - a.createdAt;
    });

    return { rooms: allRooms, totalOnlineCount };
  }

  broadcastUpdate(rooms, totalOnlineCount) {
    const data = JSON.stringify(this.prepareRoomData(rooms, totalOnlineCount));
    for (const ws of this.state.getWebSockets()) {
      try {
        ws.send(data);
      } catch (e) {
        console.error('Failed to send broadcast:', e);
      }
    }
  }

  async cleanupRooms() {
    const rooms = await this.state.storage.get('rooms') || {};
    const now = Date.now();
    let hasExpired = false;

    for (const [roomId, info] of Object.entries(rooms)) {
      if (now - info.lastActivity > ROOM_TIMEOUT_MS) {
        delete rooms[roomId];
        hasExpired = true;
      }
    }

    if (hasExpired) {
      await this.state.storage.put('rooms', rooms);
      this.broadcastUpdate(rooms, this.onlineCount());
    }
    return rooms;
  }
}
