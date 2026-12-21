import jwt from "jsonwebtoken";
import { config } from "../src/core/config";

// uso: _forjar-token.ts <sub|-> <rol> [sid]   ("-" = token sin `sub`)
const [sub, rol, sid] = process.argv.slice(2);
process.stdout.write(jwt.sign({ ...(sub !== "-" ? { sub } : {}), rol, ...(sid ? { sid } : {}) }, config.JWT_SECRET, { expiresIn: "1h" }));
