import { env } from "./env.js";
import { seed } from "./seed.js";
import { createApp } from "./http/app.js";
import { startSimulator } from "./services/simulator.js";

await seed();
startSimulator();
createApp().listen(env.port, () => console.log(`Twiggy on http://localhost:${env.port}  (MCP at /mcp)`));
