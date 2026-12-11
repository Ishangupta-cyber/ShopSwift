import mongoose from 'mongoose';
import { env } from './env.js';

export async function connectDB() {
  mongoose.set('strictQuery', true);
  // In production, building indexes on startup can lock up a big collection:
  // indexes are created on purpose with `npm run indexes:sync` instead.
  const conn = await mongoose.connect(env.mongoUri, {
    autoIndex: !env.isProd,
    // hosted tiers (e.g. MongoDB Atlas free) cap total connections across all processes
    maxPoolSize: Number(process.env.MONGO_MAX_POOL_SIZE) || 100,
  });
  console.log(`MongoDB connected: ${conn.connection.host}/${conn.connection.name}`);
  return conn;
}
