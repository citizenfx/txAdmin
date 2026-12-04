import { TX_CONVARS } from 'txadmin-shared/neutral/resourceConvars';

//NOTE: do not use it to detect the fxserver generation, a manual install can have any name
export const RESOURCE_NAME = GetCurrentResourceName();

//NOTE: legacy fxserver returns 1 instead of true
export const MENU_ENABLED = !!GetConvarBool(TX_CONVARS.menuEnabled, false);
