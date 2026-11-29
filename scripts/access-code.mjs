import console from "node:console";
import process from "node:process";

import { createAccessCode } from "../dist/shared/presentation/http/access-code.js";

const secret = process.env.ACCESS_CODE_SECRET;
const identities = process.argv.slice(2);
if (!secret || identities.length === 0)
  throw new Error(
    "Usage: ACCESS_CODE_SECRET=... node scripts/access-code.mjs ta:demo-ta ...",
  );
for (const identity of identities)
  console.log(createAccessCode(identity, secret));
