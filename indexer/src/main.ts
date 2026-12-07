import { migrate, pool } from "./db.js";
import { Indexer } from "./indexer.js";
import { createServer } from "./server.js";

const RPC_URL = process.env.RPC_URL ?? "ws://127.0.0.1:9944";
const PORT = Number(process.env.PORT ?? 4000);
const START_BLOCK = Number(process.env.START_BLOCK ?? 0);

async function main() {
  await migrate();
  const indexer = new Indexer(RPC_URL, START_BLOCK);
  await indexer.start();
  createServer(indexer).listen(PORT, () => console.log(`[api] listening on :${PORT}`));

  const shutdown = async () => {
    await indexer.api?.disconnect().catch(() => {});
    await pool.end().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
