import "dotenv/config";
import { app } from "./app";

const port = Number(process.env.PORT || 3002);
const host = process.env.HOST?.trim();

const server = host
  ? app.listen(port, host, () => {
      console.log(
        `System Design Engine is running on http://${host}:${port} (Express)`,
      );
    })
  : app.listen(port, () => {
      console.log(`System Design Engine is running on port ${port} (Express)`);
    });

// Long-running AI graph passes and NDJSON streams must not be severed at Node's 5m default.
server.requestTimeout = 0;
server.headersTimeout = 65_000;
server.keepAliveTimeout = 61_000;
