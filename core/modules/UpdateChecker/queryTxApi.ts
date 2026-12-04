const modulename = 'UpdateChecker';
import { z } from "zod";
import got from '@lib/got';
import { txEnv } from '@core/globalData';
import { txApiUrl } from '@lib/txApi';
import consoleFactory from '@lib/console';
import { fromError } from 'zod-validation-error';
import { getUpdateData, versionsDocSchema, VersionsDocType } from './getUpdateData';
const console = consoleFactory(modulename);


/**
 * Gets the txAdmin and FXServer update data from txApi
 */
export const queryTxApi = async () => {
    let doc: VersionsDocType;
    try {
        const resp = await got(`${txApiUrl}/versions/v1/all`).json();
        doc = versionsDocSchema.parse(resp);
    } catch (error) {
        let msg = (error as Error).message;
        if (error instanceof z.ZodError) {
            msg = fromError(error, { prefix: null }).message;
        }
        console.verbose.warn(`Failed to retrieve FXServer/txAdmin update data with error: ${msg}`);
        return;
    }

    return getUpdateData(doc, {
        isGen9: txEnv.fxsIsGen9,
        platform: txEnv.isWindows ? 'windows' : 'linux',
        txaVersion: txEnv.txaVersion,
        fxsVersion: txEnv.fxsVersion,
    });
};
