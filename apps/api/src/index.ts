import { buildServer } from "./server.js";

const port = Number(process.env.API_PORT ?? 4000);
const host = "0.0.0.0";

const app = await buildServer();
await app.listen({ port, host });
