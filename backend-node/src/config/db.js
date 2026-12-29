import mongoose from 'mongoose';

export async function connectDb(mongoUri) {
  mongoose.set('strictQuery', true);
  mongoose.set('sanitizeFilter', false); // We validate strictly with Zod & explicit field picks
  await mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 8000,
    autoIndex: true,
  });
  return mongoose.connection;
}

export async function disconnectDb() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
