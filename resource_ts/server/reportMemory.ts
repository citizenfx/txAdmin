import { getHeapStatistics } from 'node:v8';

/*
    Reports the server's Node.js heap and the whole FXServer process memory to txAdmin.
    process.memoryUsage.rss() asks the OS about the entire process (Windows working set,
    Linux /proc/self/stat rss), the same value wmic/pidusage used to read from outside,
    so txAdmin doesn't need to spawn anything to monitor the server memory.
    NOTE: txAdmin treats reports older than ~35s as stale, so keep the interval well below that.
    FIXME:NEXT:UPDATE: this is develop's report (4365ef24), master's core only reads used/limit until that is backported
*/
const REPORT_INTERVAL = 10_000;
const MB = 1024 * 1024;
const toMb = (bytes: number) => parseFloat((bytes / MB).toFixed(2));

const sendReport = () => {
    try {
        const { used_heap_size, heap_size_limit } = getHeapStatistics();
        let rss: number | undefined;
        try {
            rss = toMb(process.memoryUsage.rss());
        } catch { } //still report the heap

        PrintStructuredTrace(JSON.stringify({
            type: 'txAdminLogNodeHeap',
            ts: Date.now(),
            used: toMb(used_heap_size),
            limit: toMb(heap_size_limit),
            rss,
        }));
    } catch (error) {
        const msg = `Error reporting memory: ${(error as Error).message}`;
        console.log(`^5[txAdmin]^1${msg}^0`);
    }
};

sendReport();
//NOTE: on enhanced, the node event loop of a resource only runs while it has a ref'ed handle pending,
// and this interval is the only one this resource always has. The webpipe's fetch depends on it to
// clean up idle connections, so do not unref it, make it conditional or move it to another resource.
setInterval(sendReport, REPORT_INTERVAL);
