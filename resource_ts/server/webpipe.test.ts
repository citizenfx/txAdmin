import { createServer, type Server } from 'node:http';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, expect, it, suite, vi } from 'vitest';

const nativeFetch = globalThis.fetch;
const fetchMock = vi.fn<typeof fetch>();
const emit = vi.fn();
const emitLatent = vi.fn();
const isAdmin = vi.fn();
const servers: Server[] = [];
let handler: (...args: unknown[]) => Promise<void>;
let admins: Set<number>;
let convars: Record<string, string>;

beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    admins = new Set([42]);
    convars = {
        txAdminServerMode: 'true',
        'txAdmin-menuEnabled': 'true',
        'txAdmin-luaComHost': 'localhost:40120',
        'txAdmin-luaComToken': 'trusted-token',
    };
    isAdmin.mockImplementation((src: number) => {
        vi.stubGlobal('source', 900);
        return admins.has(src);
    });
    fetchMock.mockResolvedValue(new Response('ok'));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('GetConvar', (name: string, fallback: string) => convars[name] ?? fallback);
    vi.stubGlobal('GetConvarBool', (name: string, fallback: boolean) => {
        const value = convars[name]?.toLowerCase();
        if (value === 'true' || value === '1') return 1; //legacy fxserver returns 1 instead of true
        if (value === 'false' || value === '0') return false;
        return fallback;
    });
    vi.stubGlobal('GetCurrentResourceName', () => 'monitor');
    vi.stubGlobal('onNet', vi.fn((_name, callback) => { handler = callback; }));
    vi.stubGlobal('exports', { monitor: { _internal_playerByNetId_isAdmin: isAdmin } });
    vi.stubGlobal('source', 42);
    vi.stubGlobal('getPlayerIdentifiers', vi.fn((src: number) => [`license:${src}`]));
    vi.stubGlobal('TriggerClientEvent', emit);
    vi.stubGlobal('TriggerLatentClientEvent', emitLatent);
});

afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    for (const server of servers.splice(0)) {
        await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
});

suite('Fetch WebPipe', () => {
    it.each([
        ['gta5', 'frame-ancestors https://monitor/ https://cfx-nui-monitor/ nui://game/'],
        ['rdr3', 'frame-ancestors https://monitor/ https://cfx-nui-monitor/ nui://game/'],
        ['gta5enhanced', 'frame-ancestors https://txadmin/ https://cfx-nui-txadmin/ nui://ui/'],
    ])('sets the frame ancestors for gamename %s', async (gamename, expected) => {
        convars.gamename = gamename;
        await import('./webpipe');
        await handler(1, 'GET', '/', {}, '');
        expect(emitLatent.mock.calls[0]![6]['Content-Security-Policy']).toBe(expected);
    });

    it('captures token and source before exports and I/O', async () => {
        await import('./webpipe');
        convars['txAdmin-luaComToken'] = 'removed';
        await handler(1, 'GET', '/auth/self', { Accept: 'application/json' }, '');
        expect(onNet).toHaveBeenCalledOnce();
        expect(isAdmin).toHaveBeenCalledWith(42);
        expect(getPlayerIdentifiers).toHaveBeenCalledWith(42);
        expect(fetchMock).toHaveBeenCalledWith('http://localhost:40120/auth/self', expect.objectContaining({
            redirect: 'manual',
            headers: expect.any(Headers),
        }));
        const requestHeaders = fetchMock.mock.calls[0]![1]!.headers as Headers;
        expect(requestHeaders.get('X-TxAdmin-Token')).toBe('trusted-token');
        expect(requestHeaders.get('X-TxAdmin-Identifiers')).toBe('license:42');
        expect(emitLatent.mock.calls[0]!.slice(0, 5)).toEqual(['txcl:webpipe:resp', 42, 125000, 1, 200]);
    });

    it('forwards the request headers with the server token and identifiers, without cookies', async () => {
        const server = createServer((request, response) => {
            const names = request.rawHeaders.filter((_value, index) => index % 2 === 0).map(name => name.toLowerCase());
            response.setHeader('Content-Type', 'application/json');
            response.end(JSON.stringify({
                token: request.headers['x-txadmin-token'],
                identifiers: request.headers['x-txadmin-identifiers'],
                tokenCount: names.filter(name => name === 'x-txadmin-token').length,
                identifiersCount: names.filter(name => name === 'x-txadmin-identifiers').length,
                cookie: request.headers.cookie,
                contentType: request.headers['content-type'],
                etag: request.headers['if-none-match'],
            }));
        });
        servers.push(server);
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Missing test address');
        convars['txAdmin-luaComHost'] = `127.0.0.1:${address.port}`;
        const requestHeaders = {
            'X-TxAdmin-Token': 'client-token',
            'X-TxAdmin-Identifiers': 'license:client',
            Cookie: 'session=example',
            'Content-Type': 'application/json',
            'If-None-Match': 'example-etag',
        };
        vi.stubGlobal('fetch', nativeFetch);
        vi.stubGlobal('getPlayerIdentifiers', () => ['license:42', 'discord:42']);
        await import('./webpipe');
        await handler(1, 'GET', '/auth/self', requestHeaders, '');
        const reply = emitLatent.mock.calls[0]!;
        expect(reply[4]).toBe(200);
        expect(JSON.parse(Buffer.from(reply[5] as ArrayBuffer).toString())).toEqual({
            token: 'trusted-token',
            identifiers: 'license:42,discord:42',
            tokenCount: 1,
            identifiersCount: 1,
            contentType: 'application/json',
            etag: 'example-etag',
        });
    });

    it.each([
        ['Bad Header', 'value'],
        ['Bad:Header', 'value'],
        ['Bad\r\nHeader', 'value'],
        ['Bad\0Header', 'value'],
        ['X-Example', 'value\r\nnext: value'],
        ['X-Example', 'value\nnext: value'],
        ['X-Example', 'value\0suffix'],
    ])('rejects invalid request fields (%s: %j)', async (name, value) => {
        await import('./webpipe');
        await handler(1, 'GET', '/', { [name as string]: value }, '');
        expect(fetchMock).not.toHaveBeenCalled();
        expect(emitLatent.mock.calls[0]![4]).toBe(400);
    });

    it.each([
        [null, 'null'],
        [123, '123'],
        [{}, '[object Object]'],
        [['value'], 'value'],
    ])('uses native header conversion (%j)', async (value, expected) => {
        await import('./webpipe');
        await handler(1, 'GET', '/', { 'X-Example': value }, '');
        expect(fetchMock).toHaveBeenCalledOnce();
        const requestHeaders = fetchMock.mock.calls[0]![1]!.headers as Headers;
        expect(requestHeaders.get('X-Example')).toBe(expected);
    });

    it.each(['GET', 'HEAD'])('omits the request body for %s', async (method) => {
        await import('./webpipe');
        await handler(1, method, '/', {}, 'ignored body');
        expect(fetchMock.mock.calls[0]![1]!.body).toBeUndefined();
    });

    it('keeps relative redirects manual and does not forward cookies', async () => {
        convars.sv_enableNetEventReassembly = 'false';
        const headers = new Headers({ location: '/login' });
        headers.append('set-cookie', 'session=one; Expires=Wed, 21 Oct 2037 07:28:00 GMT');
        headers.append('set-cookie', 'other=two');
        fetchMock.mockResolvedValue(new Response('redirect', { status: 302, headers }));
        await import('./webpipe');
        await handler(7, 'POST', '/auth', { 'Content-Type': 'text/plain' }, 'hello');
        expect(fetchMock.mock.calls[0]![1]!.body).toBe('hello');
        const reply = emit.mock.calls[0]!;
        expect(reply.slice(0, 4)).toEqual(['txcl:webpipe:resp', 42, 7, 302]);
        expect(reply[5].Location).toBe('/WebPipe/login');
        expect(reply[5]['Set-Cookie']).toBeUndefined();
    });

    it('fetches every static request and rechecks live Lua membership', async () => {
        const bytes = new Uint8Array([0, 255, 128]);
        fetchMock.mockImplementation(async () => new Response(bytes, { headers: { 'set-cookie': 'session=one' } }));
        await import('./webpipe');
        await handler(1, 'GET', '/img/test.png?v=1', {}, '');
        expect(Buffer.from(emitLatent.mock.calls[0]![5] as ArrayBuffer)).toEqual(Buffer.from(bytes));
        vi.stubGlobal('source', 42);
        await handler(2, 'GET', '/img/test.png?v=2', {}, '');
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(emitLatent.mock.calls[1]![6]['Set-Cookie']).toBeUndefined();
        admins = new Set();
        vi.stubGlobal('source', 42);
        await handler(3, 'GET', '/img/test.png', {}, '');
        expect(emitLatent.mock.calls[2]!.slice(0, 5)).toEqual(['txcl:webpipe:resp', 42, 125000, 3, 403]);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('rejects requests while the Lua export is unavailable', async () => {
        isAdmin.mockImplementation(() => { throw new Error('Not registered'); });
        await import('./webpipe');
        await handler(1, 'GET', '/', {}, '');
        expect(fetchMock).not.toHaveBeenCalled();
        expect(emitLatent.mock.calls[0]![4]).toBe(403);
    });

    it('rejects every request from a non-admin', async () => {
        admins = new Set();
        await import('./webpipe');
        await handler(1, 'GET', '/', {}, '');
        vi.stubGlobal('source', 99);
        await handler(2, 'GET', '/', {}, '');
        vi.stubGlobal('source', 42);
        await handler(3, 'GET', '/', {}, '');
        expect(emitLatent.mock.calls).toEqual([
            ['txcl:webpipe:resp', 42, 125000, 1, 403, '{}', {}],
            ['txcl:webpipe:resp', 99, 125000, 2, 403, '{}', {}],
            ['txcl:webpipe:resp', 42, 125000, 3, 403, '{}', {}],
        ]);
        expect(fetchMock).not.toHaveBeenCalled();
        expect(emit).not.toHaveBeenCalled();
    });

    it('accepts requests again once the player is an admin', async () => {
        admins = new Set();
        await import('./webpipe');
        await handler(1, 'GET', '/', {}, '');
        admins = new Set([42]);
        vi.stubGlobal('source', 42);
        await handler(2, 'GET', '/', {}, '');
        expect(fetchMock).toHaveBeenCalledOnce();
        expect(emitLatent.mock.calls.map(call => call[4])).toEqual([403, 200]);
    });

    it('returns the response header names capitalized', async () => {
        fetchMock.mockResolvedValue(new Response('<p>page</p>', {
            headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', etag: 'W/"1"', 'x-custom-name': 'value' },
        }));
        await import('./webpipe');
        await handler(1, 'GET', '/', {}, '');
        expect(emitLatent.mock.calls[0]![6]).toEqual({
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache',
            Etag: 'W/"1"',
            'X-Custom-Name': 'value',
            'Content-Security-Policy': 'frame-ancestors https://monitor/ https://cfx-nui-monitor/ nui://game/',
        });
    });

    it('forwards HTTP error bodies instead of treating them as transport errors', async () => {
        fetchMock.mockResolvedValue(new Response('missing', { status: 404 }));
        await import('./webpipe');
        await handler(1, 'GET', '/missing', {}, '');
        const reply = emitLatent.mock.calls[0]!;
        expect(reply[4]).toBe(404);
        expect(Buffer.from(reply[5] as ArrayBuffer).toString()).toBe('missing');
    });

    it.each([false, true])('returns a gateway response on failure (timed out: %s)', async (timedOut) => {
        const controller = new AbortController();
        if (timedOut) controller.abort();
        const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
        fetchMock.mockRejectedValue(new TypeError('fetch failed'));
        await import('./webpipe');
        await handler(1, 'GET', '/', {}, '');
        expect(timeout).toHaveBeenCalledWith(47_000);
        expect(emitLatent.mock.calls[0]![4]).toBe(timedOut ? 504 : 502);
    });

    it('keeps URL authority local even when the path resembles an absolute URL', async () => {
        await import('./webpipe');
        await handler(1, 'GET', '//external.invalid/path', {}, '');
        expect(new URL(fetchMock.mock.calls[0]![0] as string).origin).toBe('http://localhost:40120');
    });

    it('asks for an uncompressed response and delivers the bytes unchanged', async () => {
        const bytes = Buffer.from(Array.from({ length: 256 }, (_, index) => index));
        let acceptEncoding = '';
        const server = createServer((request, response) => {
            acceptEncoding = String(request.headers['accept-encoding']);
            const useGzip = /gzip/.test(acceptEncoding);
            const wireBody = useGzip ? gzipSync(bytes) : bytes;
            response.writeHead(200, {
                ...(useGzip ? { 'Content-Encoding': 'gzip' } : {}),
                'Content-Length': wireBody.length,
                'Content-Type': 'application/octet-stream', 'Set-Cookie': ['a=1', 'b=2'],
            });
            response.end(wireBody);
        });
        servers.push(server);
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Missing test address');
        convars['txAdmin-luaComHost'] = `127.0.0.1:${address.port}`;
        vi.stubGlobal('fetch', nativeFetch);
        await import('./webpipe');
        await handler(1, 'GET', '/binary', { 'Accept-Encoding': 'gzip, deflate, br' }, '');
        const reply = emitLatent.mock.calls[0]!;
        expect(acceptEncoding).toBe('identity');
        expect(Object.prototype.toString.call(reply[5])).toBe('[object ArrayBuffer]');
        expect(Buffer.from(reply[5] as ArrayBuffer)).toEqual(bytes);
        expect(reply[6]['Content-Encoding']).toBeUndefined();
        expect(reply[6]['Content-Length']).toBeUndefined();
        expect(reply[6]['Transfer-Encoding']).toBeUndefined();
        expect(reply[6]['Content-Type']).toBe('application/octet-stream');
        expect(reply[6]['Set-Cookie']).toBeUndefined();
    });
});
