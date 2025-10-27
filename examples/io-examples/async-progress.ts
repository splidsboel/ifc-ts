import {bind, ret, unsafe_runLIO} from "../../src/components/monad";
import {input, output, snk, Src, src, Snk} from "../../src/components/monad-io";
import {Labeled} from "../../src/components/label";

// Demo script: composes a slow async LIO pipeline and shows the main thread stays responsive.
// The timestamps + spinner make it easy to see the asynchronous reader/writer work happening.
// Run with `npx ts-node examples/io-examples/async-progress.ts`

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const log = (message: string) => {
    const timestamp = new Date().toISOString();
    console.log(`[${timestamp}] ${message}`);
};

const principal = "AsyncPrincipal";
type AsyncPrincipal = typeof principal;

// Slow source that waits before producing a labeled payload.
const slowSrc: Src<AsyncPrincipal, string> = src(principal, async () => {
    log("reader: starting slow read (2s)");
    await wait(2000);
    log("reader: finished slow read");
    return "payload from async source";
});

// Slow sink that simulates a delayed write while preserving the label.
const slowSnk: Snk<AsyncPrincipal, string> = snk(principal, async (payload) => {
    log(`writer: starting slow write of "${payload}" (1s)`);
    await wait(1000);
    log("writer: finished slow write");
});

// LIO pipeline: read from the source, write to the sink, then return a summary message.
const pipeline = bind(
    input(slowSrc),
    (payload: Labeled<AsyncPrincipal, string>) =>
        bind(output(slowSnk)(payload), () => ret(`wrote ${payload[1].length} characters`))
);

// Runs the monad with unsafe_runLIO so the effect actually executes.
async function runDemo() {
    log("demo: starting LIO pipeline");

    let spinner: ReturnType<typeof setInterval> | undefined;
    const run = unsafe_runLIO(pipeline);
    try {
        spinner = setInterval(() => process.stdout.write("."), 250);

        // Background tasks demonstrate the event loop stays free while IO awaits.
        for (const task of ["refreshing policy cache", "computing layout hints", "still waiting on IO"]) {
            await wait(350);
            log(`demo: ${task}`);
        }

        const result = await run;
        log(`demo: pipeline resolved -> ${result}`);
    } finally {
        if (spinner !== undefined) {
            clearInterval(spinner);
            process.stdout.write("\n");
        }
    }
}

// Top-level entry point prints any failure and sets a non-zero exit code for tooling.
runDemo().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
