export { RESOURCE_NAME, MENU_ENABLED } from '../shared/sharedState';

//Setting game-specific vars
//NOTE: same logic as the client branch of resource/shared.lua
const envName = GetGameName();
if (envName !== 'fivem' && envName !== 'redm') {
    throw new Error(`Unknown game name: ${envName}`);
}
let isFivemGen8 = false;
let isFivemGen9 = false;
if (envName === 'fivem') {
    isFivemGen9 = typeof IsGameEnhancedVersion === 'function' && !!IsGameEnhancedVersion();
    isFivemGen8 = !isFivemGen9;
}
export const GAME_NAME = envName;
export const IS_FIVEM_GEN8 = isFivemGen8;
export const IS_FIVEM_GEN9 = isFivemGen9;
export const IS_FIVEM = GAME_NAME === 'fivem';
export const IS_REDM = GAME_NAME === 'redm';
