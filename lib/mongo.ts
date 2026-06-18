import mongoose from 'mongoose'

const MONGO_TOOL_URI = process.env.MONGO_TOOL_URI

if (!MONGO_TOOL_URI) {
  throw new Error('MONGO_TOOL_URI environment variable is not set')
}

// Cache the connection across hot-reloads in development
declare global {
  // eslint-disable-next-line no-var
  var _mongooseCache: { conn: typeof mongoose | null; promise: Promise<typeof mongoose> | null }
}

if (!global._mongooseCache) {
  global._mongooseCache = { conn: null, promise: null }
}

const cache = global._mongooseCache

export async function connectDB(): Promise<typeof mongoose> {
  if (cache.conn) return cache.conn

  if (!cache.promise) {
    cache.promise = mongoose.connect(MONGO_TOOL_URI as string, {
      bufferCommands: false,
    })
  }

  cache.conn = await cache.promise
  return cache.conn
}
