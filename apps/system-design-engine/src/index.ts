import "dotenv/config";
import { app } from "./app";

const port = Number(process.env.PORT || 3002);
const host = process.env.HOST?.trim();

if (host) {
  app.listen(port, host, () => {
    console.log(
      `System Design Engine is running on http://${host}:${port} (Express)`,
    );
  });
} else {
  app.listen(port, () => {
    console.log(`System Design Engine is running on port ${port} (Express)`);
  });
}
