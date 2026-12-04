import { txDevEnv } from '@core/globalData';

/**
 * Base URL of txApi, which serves the update data and receives the telemetry.
 * Dev mode uses staging, and TXDEV_TXAPI_URL overrides it (e.g. a local txApi).
 */
export const txApiUrl = txDevEnv.TXAPI_URL ?? (
    txDevEnv.ENABLED
        ? 'https://txapi-staging.cfx-services.net'
        : 'https://txapi.cfx-services.net'
);
