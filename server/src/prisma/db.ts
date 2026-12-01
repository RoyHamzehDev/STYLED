import type { Prisma } from "../../generated/prisma/client.js";
import type { PrismaService } from "./prisma.service.js";

/**
 * The normal client or the one of an open $transaction. A service method that takes `db: Db`
 * can run on its own or as one step inside another service's transaction.
 */
export type Db = PrismaService | Prisma.TransactionClient;
