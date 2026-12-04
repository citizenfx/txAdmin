import { IS_FIVEM_GEN9, LUACOMHOST, LUACOMTOKEN, RESOURCE_NAME } from './serverState';

//Handle disabled latent events
const useLatentEvents = !!GetConvarBool('sv_enableNetEventReassembly', true);
if (!useLatentEvents) {
    console.warn('^5[txAdmin]^3 Latent events are disabled. If the in-game menu fails to load, enable sv_enableNetEventReassembly in server.cfg.^0');
}
const sendRespEvent = (src: number, ...params: unknown[]) => {
    if (useLatentEvents) {
        TriggerLatentClientEvent('txcl:webpipe:resp', src, 125000, ...params);
    } else {
        TriggerClientEvent('txcl:webpipe:resp', src, ...params);
    }
};

//MARK: Webpipe Handler
// FIXME:NEXT:UPDATE: develop's Lua WebPipe checks IS_FIVEM_GEN8 instead, which breaks the RedM menu
const cspFrameAncestors = IS_FIVEM_GEN9
    ? 'frame-ancestors https://txadmin/ https://cfx-nui-txadmin/ nui://ui/'
    : 'frame-ancestors https://monitor/ https://cfx-nui-monitor/ nui://game/';
const timeoutLimit = 47 * 1000; //REQ_TIMEOUT_REALLY_REALLY_LONG is 45s
type ResponseHeaders = Record<string, string>;

//NOTE: fetch lowercases the header names, but the Enhanced NUI needs them capitalized (eg Content-Type)
const capitalizeHeaderNames = (headers: ResponseHeaders): ResponseHeaders => Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [name.replace(/(^|-)[a-z]/g, match => match.toUpperCase()), value]),
);

onNet('txsv:webpipe:req', async (callbackId: unknown, method: unknown, path: unknown, headers: unknown, body: unknown) => {
    // Export discovery can dispatch events and replace the ambient source.
    const src = source;
    if (typeof callbackId !== 'number' || typeof method !== 'string' || typeof path !== 'string' || typeof body !== 'string') return;
    if (typeof headers !== 'object' || headers === null || Array.isArray(headers)) return;

    const sendResp = (status: number, body: ArrayBuffer | string, headers: ResponseHeaders) => {
        sendRespEvent(src, callbackId, status, body, headers);
    };
    if (Buffer.byteLength(path) > 500) return sendResp(400, '{}', {});

    // Check if admin
    let isAdmin = false;
    try {
        // Lua replaces TX_ADMINS during reauthentication; query its current binding.
        isAdmin = globalThis.exports[RESOURCE_NAME]!._internal_playerByNetId_isAdmin!(src) === true;
    } catch {
        // The Lua export may not yet be registered during resource startup.
    }
    if (!isAdmin) return sendResp(403, '{}', {});

    // Set custom txAdmin headers
    let requestHeaders: Headers;
    try {
        requestHeaders = new Headers(headers as Record<string, string>);
    } catch {
        return sendResp(400, '{}', {});
    }
    requestHeaders.set('X-TxAdmin-Token', LUACOMTOKEN);
    requestHeaders.set('X-TxAdmin-Identifiers', getPlayerIdentifiers(src).join(','));
    requestHeaders.set('Accept-Encoding', 'identity'); //same machine, compressing would be wasted work

    //NOTE: Cookies are not forwarded in either direction.
    // The NUI browser storage is not isolated per server (legacy shares it between all servers of the same
    // license key owner, enhanced has a single store), so a cookie coming from it cannot be trusted, and
    // nothing sensitive should ever be written to it. Requests are authenticated by the headers above instead.
    requestHeaders.delete('Cookie');

    // Send request
    const requestPath = `/${path}`.replace(/\/{2,}/g, '/'); //legacy pages request paths like //whitelist/requests
    const requestUrl = `http://${LUACOMHOST}${requestPath}`;
    const signal = AbortSignal.timeout(timeoutLimit);
    try {
        const response = await fetch(requestUrl, {
            method,
            headers: requestHeaders,
            body: ['GET', 'HEAD'].includes(method.toUpperCase()) ? undefined : body,
            redirect: 'manual',
            signal,
        });
        // Cfx encodes ArrayBuffer as MessagePack BIN; Lua receives a binary string.
        const responseBody = await response.arrayBuffer();
        const responseHeaders: ResponseHeaders = Object.fromEntries(response.headers);
        for (const name of ['content-length', 'transfer-encoding', 'connection', 'keep-alive', 'set-cookie']) {
            delete responseHeaders[name];
        }
        responseHeaders['content-security-policy'] = cspFrameAncestors;
        const location = response.headers.get('location');
        if (location?.startsWith('/')) responseHeaders.location = `/WebPipe${location}`;

        sendResp(response.status, responseBody, capitalizeHeaderNames(responseHeaders));
    } catch {
        sendResp(signal.aborted ? 504 : 502, '{}', {});
    }
});
