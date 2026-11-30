import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

// PrismaPg Instance
const prismaPg = new PrismaPg({
    connectionString: process.env.DATABASE_URL,

})
const prisma = new PrismaClient({ adapter: prismaPg });

export default prisma;