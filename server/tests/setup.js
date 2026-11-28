import mongoose from 'mongoose';
import { MongoMemoryServer, MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../app.js';
import request from 'supertest';
import User from '../models/User.js';
import CommercePolicy from '../models/CommercePolicy.js';

let mongoServer;

export async function setupTestDB({ replicaSet = false } = {}) {
  mongoServer = replicaSet
    ? await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } })
    : await MongoMemoryServer.create({ instance: { storageEngine: 'wiredTiger' } });
  const uri = mongoServer.getUri();
  process.env.MONGO_URI = uri; // ensure code uses this in tests
  await mongoose.connect(uri);
  await CommercePolicy.create({ version: 'isolated-test-policy', operationalApproved: true, serviceablePincodes: ['100001', '560064'] });
}

export async function teardownTestDB() {
  await mongoose.disconnect();
  await mongoServer.stop();
}

export async function createAdminAndGetToken() {
  const email = 'admin@test.com';
  const password = 'password123';
  const bcrypt = await import('bcryptjs');
  const existing = await User.findOne({ email });
  if (!existing) {
    await User.create({ name: 'Admin', email, password: await bcrypt.hash(password, 10), role: 'admin' });
  }
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return res.body.token;
}

export default app;
