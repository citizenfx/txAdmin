import { afterEach, beforeEach, expect, it, suite, vi } from 'vitest';

const megabyte = 1024 * 1024;
const trace = vi.fn();
const log = vi.fn();
const lastReport = () => JSON.parse(trace.mock.lastCall![0]);

//The reporter takes its interval from node:timers, which the fake timers do not replace,
//so here it is routed to the global one, which they do.
vi.mock('node:timers', () => ({
    setInterval: (callback: () => void, ms: number) => setInterval(callback, ms),
}));

beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.stubGlobal('PrintStructuredTrace', trace);
    vi.spyOn(console, 'log').mockImplementation(log);
    vi.spyOn(process.memoryUsage, 'rss').mockReturnValue(123.456 * megabyte);
});

afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

suite('Memory reporter', () => {
    it('reports on load and then every 10 seconds', async () => {
        await import('./reportMemory');
        expect(trace).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(9_999);
        expect(trace).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(1);
        expect(trace).toHaveBeenCalledTimes(2);
        vi.advanceTimersByTime(30_000);
        expect(trace).toHaveBeenCalledTimes(5);
        expect(log).not.toHaveBeenCalled();
    });

    it('reports the heap and the process memory in megabytes', async () => {
        vi.setSystemTime(1_700_000_000_000);
        await import('./reportMemory');
        const report = lastReport();
        expect(Object.keys(report)).toEqual(['type', 'ts', 'used', 'limit', 'rss']);
        expect(report.type).toBe('txAdminLogNodeHeap');
        expect(report.ts).toBe(1_700_000_000_000);
        expect(report.rss).toBe(123.46);
        expect(report.used).toBeGreaterThan(0);
        expect(report.limit).toBeGreaterThan(report.used);
        for (const value of [report.used, report.limit]) {
            expect(value).toBe(parseFloat(value.toFixed(2)));
        }
    });

    it('still reports the heap when the process memory is not available', async () => {
        vi.spyOn(process.memoryUsage, 'rss').mockImplementation(() => { throw new Error('unavailable'); });
        await import('./reportMemory');
        const report = lastReport();
        expect(Object.keys(report)).toEqual(['type', 'ts', 'used', 'limit']);
        expect(report.used).toBeGreaterThan(0);
        expect(log).not.toHaveBeenCalled();
    });

    it('logs the error and keeps reporting when a report fails', async () => {
        trace.mockImplementationOnce(() => { throw new Error('trace failed'); });
        await import('./reportMemory');
        expect(log).toHaveBeenCalledOnce();
        expect(log.mock.calls[0]![0]).toContain('Error reporting memory: trace failed');
        vi.advanceTimersByTime(10_000);
        expect(trace).toHaveBeenCalledTimes(2);
        expect(log).toHaveBeenCalledOnce();
    });
});
