import mongoose from 'mongoose';
import logger from '../utils/logger.js';

let connectionPromise;

export async function connectDB(mongoUri) {
  if (!mongoUri) throw new Error('MONGO_URI not provided');

  if (mongoose.connection.readyState === 1) return;

  if (!connectionPromise) {
    connectionPromise = mongoose.connect(mongoUri)
      .then(() => {
        logger.info('MongoDB connected');
      })
      .catch((error) => {
        connectionPromise = undefined;
        throw error;
      });
  }

  await connectionPromise;
}
