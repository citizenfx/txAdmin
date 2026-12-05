import { setTimeout as sleep } from 'node:timers/promises';
import boxen, { type Options as BoxenOptions } from 'boxen';
import chalk from 'chalk';
import open from 'open';
import { shuffle } from 'd3-array';
import { z } from 'zod';

import got from '@lib/got';
import getOsDistro from '@lib/host/getOsDistro.js';
import { txDevEnv, txEnv, txHostConfig } from '@core/globalData';
import consoleFactory from '@lib/console';
import { addLocalIpAddress, formatHostPort } from '@lib/host/isIpAddressLocal';
import { chalkInversePad } from '@lib/misc';
const console = consoleFactory();


//MARK: Async Functions
type IpApi = [url: string, extract: (body: string) => unknown];
export const getPublicIp = async () => {
    const json = (key: string) => (body: string) => JSON.parse(body)[key];
    const text = (body: string) => body.trim();
    const zIpValidator = z.string().ip();
    const abortCtrl = new AbortController();
    const reqOptions = {
        timeout: { request: 2000 },
        retry: { limit: 0 }, //one dead provider must not hold the boot for multiple attempts
        signal: abortCtrl.signal,
    };

    //Stagger lookups to avoid a slow/dead provider delaying boot too much
    const staggerMs = 500;
    const lookup = async ([url, extract]: IpApi, index: number) => {
        await sleep(index * staggerMs, undefined, { signal: abortCtrl.signal });
        const body = await got(url, reqOptions).text();
        return zIpValidator.parse(extract(body));
    };

    //Tiered by maintainer org, speed, licensing, and github code mentions
    //Measured & updated in december 2026
    const allApis = shuffle<IpApi>([
        //Tier 1 - primary
        ['https://api.ipify.org?format=json', json('ip')],
        ['https://ipv4.jsonip.com/', json('ip')],
        ['https://ipv4.icanhazip.com', text],
        ['https://whatismyip.akamai.com', text],
        ['https://api.country.is/', json('ip')],

        //Tier 2 - spare
        // ['https://ipv4.geojs.io/v1/ip.json', json('ip')],
        // ['https://free.freeipapi.com/api/v1/json/', json('ipAddress')],
        // ['https://checkip.amazonaws.com', text],
        // ['https://ip4only.me/api/', (body: string) => body.split(',')[1]], //csv

        //Tier 3 - backup
        // ['https://l2.io/ip.json', json('ip')], //~600ms
        // ['https://4.ident.me/json', json('ip')], //~1200ms
        // ['https://api.myip.com', json('ip')], //down
    ]);

    try {
        return await Promise.any(allApis.map(lookup));
    } catch (error) {
        return false;
    } finally {
        abortCtrl.abort();
    }
};

const getOSMessage = async () => {
    const serverMessage = [
        `To be able to access txAdmin from the internet open port ${txHostConfig.txaPort}`,
        'on your OS Firewall as well as in the hosting provider.',
    ];
    const winWorkstationMessage = [
        '[!] Home-hosting fxserver is not recommended [!]',
        'You need to open the fxserver port (usually 30120) on Windows Firewall',
        'and set up port forwarding on your router so other players can access it.',
    ];

    //FIXME: use si.osInfo() instead
    const distro = await getOsDistro();
    return (distro && distro.includes('Linux') || distro.includes('Server'))
        ? serverMessage
        : winWorkstationMessage;
};

const awaitHttp = new Promise((resolve, reject) => {
    const tickLimit = 100; //if over 15 seconds
    let counter = 0;
    let interval: NodeJS.Timeout;
    const check = () => {
        counter++;
        if (txCore.webServer && txCore.webServer.isListening && txCore.webServer.isServing) {
            clearInterval(interval);
            resolve(true);
        } else if (counter == tickLimit) {
            clearInterval(interval);
            interval = setInterval(check, 2500);
        } else if (counter > tickLimit) {
            console.warn('The WebServer is taking too long to start:', {
                module: !!txCore.webServer,
                listening: txCore?.webServer?.isListening,
                serving: txCore?.webServer?.isServing,
            });
        }
    };
    interval = setInterval(check, 150);
});

const awaitMasterPin = new Promise((resolve, reject) => {
    const tickLimit = 100; //if over 15 seconds
    let counter = 0;
    let interval: NodeJS.Timeout;
    const check = () => {
        counter++;
        if (txCore.adminStore && txCore.adminStore.admins !== null) {
            clearInterval(interval);
            const pin = (txCore.adminStore.admins === false) ? txCore.adminStore.addMasterPin : false;
            resolve(pin);
        } else if (counter == tickLimit) {
            clearInterval(interval);
            interval = setInterval(check, 2500);
        } else if (counter > tickLimit) {
            console.warn('The AdminStore is taking too long to start:', {
                module: !!txCore.adminStore,
                admins: txCore?.adminStore?.admins === null ? 'null' : 'not null',
            });
        }
    };
    interval = setInterval(check, 150);
});

const awaitDatabase = new Promise((resolve, reject) => {
    const tickLimit = 100; //if over 15 seconds
    let counter = 0;
    let interval: NodeJS.Timeout;
    const check = () => {
        counter++;
        if (txCore.database && txCore.database.isReady) {
            clearInterval(interval);
            resolve(true);
        } else if (counter == tickLimit) {
            clearInterval(interval);
            interval = setInterval(check, 2500);
        } else if (counter > tickLimit) {
            console.warn('The Database is taking too long to start:', {
                module: !!txCore.database,
                ready: !!txCore?.database?.isReady,
            });
        }
    };
    interval = setInterval(check, 150);
});


//MARK: Watcher
export const startReadyWatcher = async (cb: () => void) => {
    const [publicIpResp, msgRes, adminPinRes] = await Promise.allSettled([
        getPublicIp(),
        getOSMessage(),
        awaitMasterPin as Promise<undefined | string | false>,
        awaitHttp,
        awaitDatabase,
    ]);

    //Addresses
    let detectedUrls;
    if (txHostConfig.netInterface && txHostConfig.netInterface !== '0.0.0.0' && txHostConfig.netInterface !== '::') {
        detectedUrls = [txHostConfig.netInterface];
    } else {
        detectedUrls = [
            (txEnv.isWindows) ? 'localhost' : 'your-public-ip',
        ];
        if ('value' in publicIpResp && publicIpResp.value) {
            detectedUrls.push(publicIpResp.value);
            addLocalIpAddress(publicIpResp.value);
        }
    }
    const bannerUrls = txHostConfig.txaUrl
        ? [txHostConfig.txaUrl]
        : detectedUrls.map((addr) => `http://${formatHostPort(addr, txHostConfig.txaPort)}/`);

    //Admin PIN
    const adminMasterPin = 'value' in adminPinRes && adminPinRes.value ? adminPinRes.value : false;
    const adminPinLines = !adminMasterPin ? [] : [
        '',
        'Use the PIN below to register:',
        chalk.inverse(` ${adminMasterPin} `),
    ];

    //Printing stuff
    const boxOptions = {
        padding: 1,
        margin: 1,
        align: 'center',
        borderStyle: 'bold',
        borderColor: 'cyan',
    } satisfies BoxenOptions;
    const boxLines = [
        'All ready! Please access:',
        ...bannerUrls.map(chalkInversePad),
        ...adminPinLines,
    ];
    console.multiline(boxen(boxLines.join('\n'), boxOptions), chalk.bgGreen);
    if (!txDevEnv.ENABLED && !txHostConfig.netInterface && 'value' in msgRes && msgRes.value) {
        console.multiline(msgRes.value, chalk.bgBlue);
    }

    //Opening page
    if (txEnv.isWindows && adminMasterPin && bannerUrls[0]) {
        const linkUrl = new URL(bannerUrls[0]);
        linkUrl.pathname = '/addMaster/pin';
        linkUrl.hash = adminMasterPin;
        open(linkUrl.href);
    }

    //Callback
    cb();
};
