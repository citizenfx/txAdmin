import semver, { ReleaseType } from 'semver';
import { z } from 'zod';
import { UpdateDataType } from '@shared/otherTypes';


//Schemas - the entries are parsed one by one, so one bad entry doesn't hide the others
export const versionsDocSchema = z.object({
    fxserver: z.record(z.unknown()),
    txadmin: z.record(z.unknown()),
});
const fxsBuildSchema = z.object({
    build: z.number().int().positive(),
    txadmin: z.string().nullable(),
});
const txReleaseSchema = z.object({
    critical: z.boolean(),
});

//Types
export type VersionsDocType = z.infer<typeof versionsDocSchema>;
type CurrentVersionsType = {
    platform: 'windows' | 'linux';
    txaVersion: string;
    fxsVersion: number;
};
type TxaUpdateDataType = {
    semverDiff: ReleaseType;
    version: string;
    isImportant: boolean;
    isCritical: boolean;
};


/**
 * Finds the txAdmin and FXServer updates available in the txApi versions document.
 * - txAdmin: the target is the version that ships with the latest build.
 *   The update is critical if any critical release is newer than the current version and no newer than the target.
 * - FXServer: the recommended build.
 */
export const getUpdateData = (doc: VersionsDocType, current: CurrentVersionsType) => {
    const latest = fxsBuildSchema.safeParse(doc.fxserver[`legacy:${current.platform}:latest`]);
    const recommended = fxsBuildSchema.safeParse(doc.fxserver[`legacy:${current.platform}:recommended`]);

    //Checking txAdmin version
    let txa: TxaUpdateDataType | undefined;
    const target = latest.data?.txadmin;
    if (
        target
        && semver.valid(target)
        && semver.valid(current.txaVersion)
        && semver.lt(current.txaVersion, target)
    ) {
        const isCritical = Object.entries(doc.txadmin).some(([version, release]) => (
            semver.valid(version)
            && semver.gt(version, current.txaVersion)
            && semver.lte(version, target)
            && txReleaseSchema.safeParse(release).data?.critical === true
        ));
        const semverDiff = semver.diff(current.txaVersion, target) ?? 'patch';
        txa = {
            semverDiff,
            version: target,
            isImportant: isCritical || semverDiff === 'major' || semverDiff === 'minor',
            isCritical,
        };
    }

    //Checking FXServer version
    let fxs: UpdateDataType;
    if (recommended.success && current.fxsVersion < recommended.data.build) {
        fxs = {
            version: recommended.data.build.toString(),
            isImportant: true,
        };
    }

    return { txa, fxs };
};
