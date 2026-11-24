/**
 * Prints the reason and stops the entire fxserver process.
 * NOTE: a throw would be caught by entrypoint.js, and the server would keep running without this code.
 * NOTE: the explicit type is what lets typescript know that the code after a call is unreachable.
 */
export const fatalError: (reason: string) => never = (reason) => {
    console.log(`txAdmin resource fatal error: ${reason}`);
    process.exit(999);
};
