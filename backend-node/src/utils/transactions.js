import mongoose from 'mongoose';

/**
 * Runs a multi-document workflow inside a MongoDB Replica Set transaction.
 * Automatically aborts & rolls back if any operation inside throws.
 */
export async function withTransaction(workFn) {
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      result = await workFn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}
