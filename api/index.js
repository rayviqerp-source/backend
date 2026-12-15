/**
 * Vercel Serverless Function entry point.
 *
 * An Express app is a valid Node request handler, so it is the default export.
 * `vercel.json` routes every incoming path to this single function. The DB
 * connection is opened lazily and cached (see `src/config/db.js`), and
 * `GET /api/health` stays DB-free so liveness can be checked even when Atlas
 * is temporarily unreachable.
 */
import { createApp } from "../src/app.js";

const app = createApp();

export default app;
