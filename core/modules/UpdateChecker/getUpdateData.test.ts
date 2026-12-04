import { it, expect, suite } from 'vitest';
import { getUpdateData, VersionsDocType } from './getUpdateData';

const fxsBuild = (build: number, txadmin: string | null) => ({
    build,
    txadmin,
    download: `https://example.com/${build}/server.zip`,
    sha256: null,
});
const txRelease = (critical: boolean) => ({
    date: '2026-11-06T12:34:56.000Z',
    critical,
    desc: 'lorem ipsum',
    changelog: 'https://example.com/changelog',
});
const makeDoc = (latestTxa: string | null, releases: Record<string, boolean> = {}): VersionsDocType => ({
    fxserver: {
        'legacy:windows:latest': fxsBuild(38781, latestTxa),
        'legacy:windows:recommended': fxsBuild(38435, '8.1.2'),
        'enhanced:windows:main': fxsBuild(177, null),
    },
    txadmin: Object.fromEntries(
        Object.entries(releases).map(([version, critical]) => [version, txRelease(critical)])
    ),
});
const current = (txaVersion: string, fxsVersion = 38781) => ({
    isGen9: false,
    platform: 'windows' as const,
    txaVersion,
    fxsVersion,
});


suite('getUpdateData txAdmin', () => {
    it('should not report an update when up to date or ahead', () => {
        expect(getUpdateData(makeDoc('8.1.3'), current('8.1.3')).txa).toBeUndefined();
        expect(getUpdateData(makeDoc('8.1.3'), current('9.9.9')).txa).toBeUndefined();
    });

    it('should follow the semver diff when nothing is critical', () => {
        const patch = getUpdateData(makeDoc('8.1.3', { '8.1.3': false }), current('8.1.2')).txa;
        expect(patch).toEqual({ semverDiff: 'patch', version: '8.1.3', isImportant: false, isCritical: false });
        const minor = getUpdateData(makeDoc('8.2.0'), current('8.1.2')).txa;
        expect(minor).toEqual({ semverDiff: 'minor', version: '8.2.0', isImportant: true, isCritical: false });
        const major = getUpdateData(makeDoc('9.0.0'), current('8.1.2')).txa;
        expect(major).toEqual({ semverDiff: 'major', version: '9.0.0', isImportant: true, isCritical: false });
    });

    it('should be critical if a critical release is in (current, target]', () => {
        //the target itself
        const target = getUpdateData(makeDoc('8.1.3', { '8.1.3': true }), current('8.1.2')).txa;
        expect(target?.isCritical).toBe(true);
        expect(target?.isImportant).toBe(true);

        //critical 8.1.3 followed by a non-critical 9.0.0, from 8.1.2
        const between = getUpdateData(
            makeDoc('9.0.0', { '9.0.0': false, '8.1.3': true, '8.1.2': false }),
            current('8.1.2'),
        ).txa;
        expect(between).toEqual({ semverDiff: 'major', version: '9.0.0', isImportant: true, isCritical: true });

        //pre-release of the critical version
        const preRelease = getUpdateData(makeDoc('8.1.3', { '8.1.3': true }), current('8.1.3-beta.1')).txa;
        expect(preRelease?.isCritical).toBe(true);
    });

    it('should ignore critical releases outside (current, target]', () => {
        //already on the critical version
        const onIt = getUpdateData(makeDoc('9.0.0', { '9.0.0': false, '8.1.3': true }), current('8.1.3')).txa;
        expect(onIt?.isCritical).toBe(false);

        //critical release not yet in the latest build
        const ahead = getUpdateData(makeDoc('8.1.3', { '8.1.4': true }), current('8.1.2')).txa;
        expect(ahead?.isCritical).toBe(false);

        //older critical release
        const older = getUpdateData(makeDoc('8.1.3', { '8.1.1': true }), current('8.1.2')).txa;
        expect(older?.isCritical).toBe(false);
    });

    it('should skip invalid entries', () => {
        const doc = makeDoc('8.1.3', { '8.1.3': false });
        doc.txadmin['not-a-version'] = txRelease(true);
        doc.txadmin['8.1.4'] = { critical: 'yes' };
        expect(getUpdateData(doc, current('8.1.2')).txa?.isCritical).toBe(false);

        //no txAdmin version in the latest build
        expect(getUpdateData(makeDoc(null), current('8.1.2')).txa).toBeUndefined();

        //invalid current or target version
        expect(getUpdateData(makeDoc('8.1.3'), current('banana')).txa).toBeUndefined();
        expect(getUpdateData(makeDoc('v8.1.3x'), current('8.1.2')).txa).toBeUndefined();
    });
});


suite('getUpdateData FXServer', () => {
    it('should suggest the recommended build when older than it', () => {
        expect(getUpdateData(makeDoc('8.1.2'), current('8.1.2', 38000)).fxs).toEqual({
            version: '38435',
            isImportant: true,
        });
        expect(getUpdateData(makeDoc('8.1.2'), current('8.1.2', 38435)).fxs).toBeUndefined();
        expect(getUpdateData(makeDoc('8.1.2'), current('8.1.2', 38781)).fxs).toBeUndefined();
    });

    it('should pick the entries for the platform', () => {
        const linux = { isGen9: false, platform: 'linux' as const, txaVersion: '8.1.2', fxsVersion: 1 };
        expect(getUpdateData(makeDoc('8.1.3'), linux)).toEqual({ txa: undefined, fxs: undefined });
    });

    it('should handle missing or invalid entries', () => {
        const doc = makeDoc('8.1.3');
        doc.fxserver['legacy:windows:recommended'] = { build: '38435' };
        delete doc.fxserver['legacy:windows:latest'];
        expect(getUpdateData(doc, current('8.1.2', 1))).toEqual({ txa: undefined, fxs: undefined });
    });
});


suite('getUpdateData gen9', () => {
    const gen9 = (txaVersion: string, fxsVersion: number) => ({ ...current(txaVersion, fxsVersion), isGen9: true });

    it('should use the enhanced main channel for FXServer', () => {
        expect(getUpdateData(makeDoc('8.1.3'), gen9('9.0.0-beta.1', 170))).toEqual({
            txa: undefined,
            fxs: { version: '177', isImportant: true },
        });
        expect(getUpdateData(makeDoc('8.1.3'), gen9('9.0.0-beta.1', 177)).fxs).toBeUndefined();
    });

    it('should use the txAdmin version of the enhanced main channel', () => {
        const doc = makeDoc('8.1.3', { '8.1.3': true });
        expect(getUpdateData(doc, gen9('9.0.0-beta.1', 177)).txa).toBeUndefined();
        doc.fxserver['enhanced:windows:main'] = fxsBuild(177, '9.0.0-beta.2');
        expect(getUpdateData(doc, gen9('9.0.0-beta.1', 177)).txa).toEqual({
            semverDiff: 'prerelease',
            version: '9.0.0-beta.2',
            isImportant: false,
            isCritical: false,
        });
    });
});
