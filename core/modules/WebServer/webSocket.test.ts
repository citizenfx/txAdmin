import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import { io, type Socket } from 'socket.io-client';
import { expect, test, vi } from 'vitest';
import type { SocketWithSession } from './ctxTypes';
import WebSocket from './webSocket';

test('one auth refresh disconnects every console socket for a deleted admin', async () => {
    const admins = new Map(['deleted', 'remaining'].map(name => [name, {
        name, master: false, password_hash: 'test', permissions: ['console.view', 'console.write'],
    }]));
    const sendRawCommand = vi.fn();
    vi.stubGlobal('txCore', {
        adminStore: { getAdminByName: (name: string) => admins.get(name) },
        cacheStore: { get: vi.fn() },
        logger: { fxserver: { getRecentBuffer: () => '' }, admin: { write: vi.fn() } },
        fxRunner: { sendRawCommand, sendEvent: vi.fn() },
    });

    const http = createServer();
    const server = new Server(http);
    const clients: Socket[] = [];
    // Keep the periodic buffer flush out of this test.
    vi.useFakeTimers({ toFake: ['setInterval'] });
    const webSocket = new WebSocket(server);
    vi.useRealTimers();
    server.on('connection', socket => {
        const auth = {
            type: 'password', username: socket.handshake.auth.username,
            password_hash: 'test', csrfToken: 'test', expiresAt: false,
        };
        webSocket.handleConnection(Object.assign(socket, {
            sessTools: { get: () => ({ auth }) },
        }) as SocketWithSession);
    });

    try {
        await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve));
        const { port } = http.address() as AddressInfo;
        const connect = async (username: string) => {
            const client = io(`http://127.0.0.1:${port}`, {
                auth: { username }, query: { rooms: 'liveconsole' },
                transports: ['websocket'], forceNew: true, reconnection: false,
            });
            clients.push(client);
            await new Promise(resolve => client.once('consoleData', resolve));
            return client;
        };

        const revoked = [await connect('deleted'), await connect('deleted')];
        const remaining = await connect('remaining');
        revoked.forEach(client => client.emit('consoleCommand', 'before'));
        await vi.waitFor(() => expect(sendRawCommand).toHaveBeenCalledTimes(2));

        admins.delete('deleted');
        admins.get('remaining')!.permissions = [];
        const update = vi.fn();
        remaining.on('updateAuthData', update);
        await webSocket.reCheckAdminAuths();

        expect([...server.sockets.sockets.keys()]).toEqual([remaining.id]);
        expect(server.sockets.adapter.rooms.has('liveconsole')).toBe(false);
        await vi.waitFor(() => {
            expect(revoked.every(client => client.disconnected)).toBe(true);
            expect(update).toHaveBeenCalledWith(expect.objectContaining({ permissions: [] }));
        });
        revoked.forEach(client => client.emit('consoleCommand', 'after'));
        expect(sendRawCommand).toHaveBeenCalledTimes(2);
    } finally {
        clients.forEach(client => client.close());
        await server.close();
        vi.unstubAllGlobals();
    }
});
