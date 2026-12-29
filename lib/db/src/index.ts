import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { databaseTarget } from "./connection";
import * as schema from "./schema";

const { Pool } = pg;

export const pool = new Pool({ ...databaseTarget().config, idleTimeoutMillis: 30000 });
// O legătură liniștită închisă de server nu e o cădere: următoarea cerere deschide alta.
pool.on("error", (error) => console.warn(`Database connection closed while idle: ${error.message}`));
export const db = drizzle(pool, { schema });

export * from "./schema";
