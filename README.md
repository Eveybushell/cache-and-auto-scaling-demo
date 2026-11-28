# cache-and-auto-scaling-demo

flowchart TB
    Client["Client / Load Generator<br/>(curl / autocannon)"]

    subgraph DockerNetwork["Docker Bridge Network (app_net)"]
        Nginx["Nginx Reverse Proxy & Load Balancer<br/>Port 8080 -> 80<br/>(Docker DNS: 127.0.0.11, valid=5s)"]

        subgraph AppPool["Scalable Node.js App Pool (2 to 6 Replicas)"]
            Web1["web-1<br/>Node.js :3000"]
            Web2["web-2<br/>Node.js :3000"]
            WebN["web-N (Auto-Scaled)<br/>Node.js :3000"]
        end

        subgraph CacheAside["Cache-Aside Logic (Per Request)"]
            Check{"1. Redis GET<br/>data:&lt;id&gt;"}
            Hit["Cache HIT<br/>Return JSON (&lt;15ms)<br/>Header: X-Cache: HIT"]
            Miss["Cache MISS<br/>500ms Delay + PBKDF2"]
            Write["2. Redis SET<br/>EX: 60s TTL"]
            MissReturn["Return JSON (~500ms+)<br/>Header: X-Cache: MISS"]
        end

        Redis[("Shared External Redis<br/>redis:6379<br/>256MB | allkeys-lru")]
    end

    Scaler["autoscale.sh<br/>Polls docker stats (5s)<br/>Cooldowns: Up 10-20s / Down 60s"]

    %% Traffic Flow
    Client -->|"HTTP GET /api/data/:id"| Nginx
    Nginx -->|"Round-Robin"| Web1
    Nginx -->|"Round-Robin"| Web2
    Nginx -.->|"Dynamic DNS Discovery"| WebN

    %% Cache-Aside Flow
    AppPool --> Check
    Check <-->|"Lookup"| Redis
    Check -->|"Key Found"| Hit
    Check -->|"Key Not Found"| Miss
    Miss --> Write
    Write -->|"Store Result"| Redis
    Write --> MissReturn

    %% Auto-Scaling Control Loop
    Scaler -.->|"Reads Avg CPU %"| AppPool
    Scaler ==>|"docker compose up -d --scale"| AppPool