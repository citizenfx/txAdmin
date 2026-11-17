//NOTE: Due to fxs's node, declaring ANY variable in this file will pollute
// the global scope, and it will NOT show in `Object.keys(global)`!
// Hence why I'm doing some data juggling and duplicated function calls.

//Check if running inside FXServer
try {
    if (!IsDuplicityVersion()) throw new Error();
} catch (error) {
    console.log('txAdmin must be run inside FXServer in monitor mode!');
    process.exit(999);
}

//Check Node.js version
if (parseInt(process.versions.node) < 22) {
    console.log(`txAdmin requires Node.js v22+, but this FXServer is running Node.js v${process.versions.node}.`);
    console.log('Please update your FXServer artifact to a newer version.');
    process.exit(999);
}

//Checking monitor mode and starting
try {
    if (GetConvar('monitorMode', 'false') == 'true') {
        require('./core/index.js');
    } else if (GetConvar('txAdminServerMode', 'false') == 'true') {
        require('./resource/sv_reportHeap.js');
    }
} catch (error) {
    //Prevent any async console.log messing with the output
    process.stdout.write([
        'e'.repeat(80),
        `Resource load error: ${error.message}`,
        error.stack.toString(),
        'e'.repeat(80),
        ''
    ].join('\n'));
}
