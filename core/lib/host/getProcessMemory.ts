import { getHeapStatistics } from 'node:v8';
import bytes from 'bytes';

/**
 * Get the txAdmin process memory usage: V8 heap stats and RSS.
 */
export default () => {
    const heap = getHeapStatistics();
    return {
        heapUsed: bytes(heap.used_heap_size) ?? '--',
        heapLimit: bytes(heap.heap_size_limit) ?? '--',
        heapPct: heap.heap_size_limit > 0 ? (heap.used_heap_size / heap.heap_size_limit) * 100 : 0,
        physical: bytes(heap.total_physical_size) ?? '--',
        peakMalloced: bytes(heap.peak_malloced_memory) ?? '--',
        rss: bytes(process.memoryUsage.rss()) ?? '--',
    };
};
