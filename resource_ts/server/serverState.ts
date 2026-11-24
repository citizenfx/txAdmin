import { TX_CONVARS } from 'txadmin-shared/neutral/resourceConvars';
import { fatalError } from './fatalError';
export { RESOURCE_NAME, MENU_ENABLED } from '../shared/sharedState';

//Setting game-specific vars
//NOTE: same logic as the server branch of resource/shared.lua
//NOTE: gamename is unset on legacy fxserver (hence the default), and it is trusted as is
const gameConvar = GetConvar('gamename', 'gta5');
let gameName: 'fivem' | 'redm';
let isFivemGen8 = false;
let isFivemGen9 = false;
if (gameConvar === 'rdr3') {
    gameName = 'redm';
} else if (gameConvar === 'gta5') {
    isFivemGen8 = true;
    gameName = 'fivem';
} else if (gameConvar === 'gta5enhanced') {
    isFivemGen9 = true;
    gameName = 'fivem';
} else {
    fatalError(`unknown gamename convar '${gameConvar}', expected 'gta5', 'rdr3' or 'gta5enhanced'.`);
}
export const GAME_NAME = gameName;
export const IS_FIVEM_GEN8 = isFivemGen8;
export const IS_FIVEM_GEN9 = isFivemGen9;
export const IS_FIVEM = GAME_NAME === 'fivem';
export const IS_REDM = GAME_NAME === 'redm';

export const LUACOMHOST = GetConvar(TX_CONVARS.luaComHost, 'invalid');
// Read on load, sv_main.lua replaces it with 'removed'
export const LUACOMTOKEN = GetConvar(TX_CONVARS.luaComToken, 'invalid');
