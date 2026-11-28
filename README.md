# cache-and-auto-scaling-demo

## Architecture diagram

```text
                        +----------------------------------+
                        |     Client / Load Generator      |
                        |       (curl / autocannon)        |
                        +----------------+-----------------+
                                         |
                                         | HTTP GET /api/data/:id
                                         v
+---------------------------------------------------------------------------------+
|                      Docker Bridge Network (app_net)                            |
|                                                                                 |
|                  +------------------------------------------+                   |
|                  |   Nginx Reverse Proxy & Load Balancer    |                   |
|                  |   Port 8080 -> 80 (DNS: 127.0.0.11, 5s)  |                   |
|                  +--------------------+---------------------+                   |
|                                       |                                         |
|                     +-----------------+-----------------+                       |
|                     |                 |                 | (Dynamic DNS)         |
|                     v                 v                 v                       |
|  +-------------------------------------------------------------------+          |
|  |            Scalable Node.js App Pool (2 to 6 Replicas)            |          |
|  |   +--------------+      +--------------+      +---------------+   |          |
|  |   |    web-1     |      |    web-2     |      | web-N (Scaled)|   |          |
|  |   | Node.js:3000 |      | Node.js:3000 |      |  Node.js:3000 |   |          |
|  |   +--------------+      +--------------+      +---------------+   |          |
|  +-------------------------+-------------------------+---------------+          |
|                            |                         ^                          |
|                            | 1. Check Cache          |                          |
|                            v                         |                          |
|         +------------------------------------+       |                          |
|         |      Cache-Aside Request Flow      |       |                          |
|         |                                    |       |                          |
|         |  [Redis GET data:<id>]             |       |                          |
|         |      |                             |       |                          |
|         |      +--> HIT  --> Return JSON     |       |                          |
|         |      |             (<15ms)         |       |                          |
|         |      |             X-Cache: HIT    |       |                          |
|         |      |                             |       |                          |
|         |      +--> MISS --> 500ms + PBKDF2  |       |                          |
|         |                    --> Redis SET   |       |                          |
|         |                        (EX: 60s)   |       |                          |
|         |                    --> Return JSON |       |                          |
|         |                        (~500ms+)   |       |                          |
|         |                        X-Cache:MISS|       |                          |
|         +-----------------+------------------+       |                          |
|                           |                          |                          |
|                           | GET / SET (60s TTL)      |                          |
|                           v                          |                          |
|         +------------------------------------+       |                          |
|         |       Shared External Redis        |       |                          |
|         |   redis:6379 | 256MB | allkeys-lru |       |                          |
|         +------------------------------------+       |                          |
|                                                      |                          |
+------------------------------------------------------+--------------------------+
                                                       |
                                                       | Reads Avg CPU % (5s)
                                                       | Scales 2 <-> 6 Replicas
                                                       | (Up: 10-20s / Down: 60s)
                                            +----------+-----------+
                                            |     autoscale.sh     |
                                            |   (Host Controller)  |
                                            +----------------------+
```

## How to run

- Boot up docker
- Open a bash terminal

- Build the stack `docker compose up -d --build`
- Verify cache-aside headers
`curl -i http://localhost:8080/api/data/42`
Wait a few seconds
`curl -i http://localhost:8080/api/data/42`
- Open a second terminal
- Start the auto scaler in the second terminal
```text
chmod +x autoscale.sh
./autoscale.sh
```
- Open a third terminal
```text
node load-test.js miss

node load-test.js hit
```
- Tear down
`docker compose down`

## Ai disclosure and analysis

I used Gemini 4 Neon. The prompt was the sample prompt with some changes to direct it towards using Node.js and Docker Compose.

The actual output was somewhat good. The docker and app files were good. However there were a few issues

1. I was still supplied with a kubernetes architecture on top of docker compose despite specifying it to stick to docker compose.
2. The autoscaler lacked any sort of cooldown for scaling up and down of replicas.
3. The load-test lacked sufficient time and simulated load to trigger the scaling function

## QA checklist

- Cache hit and vs miss latency verification

`curl -i -w "\nTotal time: %{time_total}s\n" http://localhost:8080/api/data/qa-test-1`
wait a few seconds
`curl -i -w "\nTotal time: %{time_total}s\n" http://localhost:8080/api/data/qa-test-1`

```text
curl -i http://localhost:8080/api/data/qa-test-1 && \
docker compose exec redis redis-cli KEYS "*" && \
docker compose exec redis redis-cli TTL data:qa-test-1
```
Wait a few seconds
`docker compose exec redis redis-cli TTL data:qa-test-1`

- Synthetic load & auto-scaling trigger test

In terminal 1:
`docker compose ps`

`./autoscale.sh`

In terminal 2:
`node load-test.js miss`

In terminal 3:
`docker compose ps`

- Scale down and cooldown verification

Observe in the autoscaler the load reducing and replicas being removed.
Verify using `docker compose ps` in terminal 3

- Browser console & health check status

Open `http://localhost:8080/api/data/browser-test`
Inspect page and switch to Network view
Open `http://localhost:8080/healthz`

In terminal:
`docker compose logs --tail=100 web redis nginx`