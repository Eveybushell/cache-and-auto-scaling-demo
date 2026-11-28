const express = require('express');
const os = require('os');
const crypto = require('crypto');
const { createClient } = require('redis');

const app = express();
const PORT = process.env.PORT || 3000;
const REDIS_URL = process.env.REDIS_URL || 'redis://redis:6379';
const CACHE_TTL_SECONDS = 60;

const redisClient = createClient({ url: REDIS_URL });
redisClient.on('error', (err) => console.error('Redis Client Error:', err));

// Simulates an expensive DB query (500ms latency) + CPU-bound serialization/hashing
async function simulateExpensiveOperation(id) {
  await new Promise((resolve) => setTimeout(resolve, 500));

  // Light CPU work to make cache-miss storms visible to CPU-based autoscalers
  const hash = crypto.pbkdf2Sync(id, 'salt', 25000, 32, 'sha256').toString('hex');

  return {
    id,
    computedHash: hash,
    generatedAt: new Date().toISOString(),
    servedBy: os.hostname()
  };
}

app.get('/healthz', (req, res) => {
  res.status(200).json({ status: 'ok', host: os.hostname() });
});

app.get('/api/data/:id', async (req, res) => {
  const { id } = req.params;
  const cacheKey = `data:${id}`;

  try {
    // 1. Check external Redis cache
    const cached = await redisClient.get(cacheKey);

    if (cached) {
      res.set('X-Cache', 'HIT');
      res.set('X-Served-By', os.hostname());
      return res.json(JSON.parse(cached));
    }

    // 2. Cache Miss: run expensive operation
    const result = await simulateExpensiveOperation(id);

    // 3. Populate Redis with a 60-second TTL
    await redisClient.set(cacheKey, JSON.stringify(result), {
      EX: CACHE_TTL_SECONDS
    });

    res.set('X-Cache', 'MISS');
    res.set('X-Served-By', os.hostname());
    return res.json(result);
  } catch (err) {
    console.error('Request error:', err);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
});

async function start() {
  await redisClient.connect();
  const server = app.listen(PORT, () => {
    console.log(`Server listening on port ${PORT} (host: ${os.hostname()})`);
  });

  // Graceful shutdown for container scale-down
  process.on('SIGTERM', async () => {
    console.log('SIGTERM received. Closing connections...');
    server.close(async () => {
      await redisClient.quit();
      process.exit(0);
    });
  });
}

start();