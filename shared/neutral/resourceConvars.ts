/**
 * Convars that core sets when spawning the server, and that the resource reads.
 * FIXME:NEXT:UPDATE: core/modules/FxRunner/utils.ts still has these as literals, switch it when develop lands (it changes the same lines).
 */
export const TX_CONVARS = {
    serverMode: 'txAdminServerMode', //old format, hardcoded in fxserver
    menuEnabled: 'txAdmin-menuEnabled',
    luaComHost: 'txAdmin-luaComHost',
    luaComToken: 'txAdmin-luaComToken',
} as const;
