const autocannon = require('autocannon');

const mode = process.argv[2] || 'miss'; // 'miss' or 'hit'
const targetBase = process.env.TARGET_URL || 'http://localhost:8080';

let counter = 0;

const instance = autocannon(
  {
    url: targetBase,
    connections: 100,
    duration: 90,
    requests: [
      {
        method: 'GET',
        setupRequest: (req) => {
          const id = mode === 'hit' ? `hot-item-${counter % 5}` : `cold-item-${Date.now()}-${counter}`;
          counter++;
          req.path = `/api/data/${id}`;
          return req;
        }
      }
    ]
  },
  (err, result) => {
    if (err) {
      console.error('Load test failed:', err);
      process.exit(1);
    }
    console.log(`\nMode: ${mode.toUpperCase()} | Avg Req/sec: ${result.requests.average} | p99 Latency: ${result.latency.p99}ms`);
  }
);

autocannon.track(instance, { renderProgressBar: true });