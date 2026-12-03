import { TX_CONVARS } from 'txadmin-shared/neutral/resourceConvars';
import { fatalError } from './fatalError';

//Fatal error if not running inside FXServer, on the server side, in txAdmin server mode
//NOTE: entrypoint.js only loads this bundle in server mode, so this only fails if something else loads it
if (typeof globalThis.GetConvarBool !== 'function' || typeof globalThis.GetGameName !== 'function') {
    fatalError('the server scripts must be run inside FXServer.');
}
if (GetGameName() !== 'fxserver') {
    fatalError(`the server scripts must be run on the server side, but the game name is '${GetGameName()}'.`);
}
if (!GetConvarBool(TX_CONVARS.serverMode, false)) {
    fatalError('the server scripts must be run by a server started by txAdmin.');
}

//NOTE: static imports run before the checks above, so everything that reads natives is loaded from here on
const serverState = require('./serverState') as typeof import('./serverState');

const printError = (message: string) => console.log(`^5[txAdmin]^1 ${message}^0`);


const loadMenuModules = () => {
    if (!serverState.MENU_ENABLED) return;
    require('./webpipe');
};

const loadServerModules = () => {
    require('./reportMemory'); //could be loaded after checking convars, but we need the setInterval due to unref bug

    // console.log(JSON.stringify(serverState));
    if (serverState.LUACOMHOST === 'invalid' || serverState.LUACOMTOKEN === 'invalid') {
        return printError('API Host or Pipe Token ConVars not found. Do not start this resource if not using txAdmin.');
    }
    if (serverState.LUACOMTOKEN === 'removed') {
        return printError(`Please do not restart the ${serverState.RESOURCE_NAME} resource.`);
    }

    loadMenuModules();
};

loadServerModules();
