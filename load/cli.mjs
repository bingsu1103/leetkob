import process from "node:process";
import { runLoad } from "./client.mjs";
import { parseRun } from "./input.mjs";
import { http2Client } from "./http2.mjs";

async function readInput() {
  if (process.argv.length !== 3 || process.stdin.isTTY) throw new Error();
  let json = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    json += chunk;
    if (json.length > 128 * 1024) throw new Error();
  }
  return parseRun(process.argv[2], json);
}

let transport;
try {
  const input = await readInput();
  if (process.env.LOAD_HTTP2 === "1" && input.origin.startsWith("https://")) {
    transport = http2Client(input.origin);
  }
  const report = await runLoad({
    ...input,
    request: transport?.request,
    paceMs: 100,
  });
  process.stdout.write(
    JSON.stringify({ origin: input.origin, labId: input.labId, ...report }) +
      "\n",
  );
  if (!report.ok) process.exitCode = 1;
} catch {
  // Parser and transport errors can contain parts of the private input.
  process.stderr.write(
    "Load aborted. Check the HTTPS origin, JSON input and API availability.\n",
  );
  process.exitCode = 2;
} finally {
  transport?.close();
}
