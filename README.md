# Redis Watcher

[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=rodrigo-ponce_redis-watcher&metric=alert_status)](https://sonarcloud.io/dashboard?id=rodrigo-ponce_redis-watcher)


Redis Watcher is a monitoring tool for Redis clusters, designed to track active and inactive connections, idle times, and more. Built with React for the frontend and Node.js for the backend, this app provides real-time insights into the status of your Redis connections.

## Features

- Monitor active and inactive connections (by idle time) to one or more Redis instances
- Redis Cluster support: connections are aggregated across every node
- TLS (`rediss://`) and ACL users
- Track average age and idle time of connections
- Group connections by client name, IP address or ACL user
- Real-time updates pushed to the browser (Server-Sent Events) from a single shared poll of Redis
- History kept on the server (last hour by default), so charts survive reloads
- Optional basic authentication and a `/health` endpoint
- Dockerized for easy deployment (non-root image with health check)

## Prerequisites

- [Docker](https://www.docker.com/)
- [Node.js](https://nodejs.org/)
- [Redis](https://redis.io/)

## Getting Started

### Cloning the Repository

```bash
git clone https://github.com/rodrigo-ponce/redis-watcher.git

cd redis-watcher

```
### Downloading Docker Image

```bash
docker pull rponcepy/redis-watcher
```

### Running with Docker

```bash
docker run -p 5000:5000 -e REDIS_URL=redis://my-redis:6379 rponcepy/redis-watcher
```

Then open http://localhost:5000.

## Configuration

### Redis instances

Use **one** of these:

- **`REDIS_URL`** for a single instance, e.g. `redis://host:6379` or `rediss://host:6380` for TLS. Optional: `REDIS_NAME`, `REDIS_USERNAME`, `REDIS_PASSWORD`, and `REDIS_CLUSTER=true` for a cluster.
- **A JSON file** in `REDIS_CONFIG_PATH` (default `./redis-config.json`). The original format still works:

  ```json
  { "REDIS_HOST": "localhost", "REDIS_PORT": 6379, "REDIS_PASSWORD": null }
  ```

  To watch several instances, use a list instead. Each one takes `url` or `host` + `port` + `tls`:

  ```json
  {
    "instances": [
      { "name": "cache", "url": "redis://cache:6379" },
      { "name": "sessions", "url": "rediss://sessions:6380", "username": "watcher", "password": "secret" },
      { "name": "orders", "host": "orders-0", "port": 6379, "cluster": true }
    ]
  }
  ```

With a single instance, the `REDIS_PASSWORD` and `REDIS_USERNAME` variables override the file, so the password does not have to be stored on disk.

**Clusters:** with `cluster: true`, the watcher reads `CLUSTER NODES` from the given node and polls every node, so the addresses the cluster announces must be reachable from the watcher.

**TLS with a private CA:** mount the CA certificate and set `NODE_EXTRA_CA_CERTS=/path/to/ca.crt`.

### Other settings

The backend reads these environment variables (or a `.env` file):

| Variable | Default | Description |
|---|---|---|
| `PORT` | `5000` | HTTP port of the backend. |
| `POLL_INTERVAL_MS` | `2000` | How often `CLIENT LIST` is run. One poll is shared by every open browser. |
| `IDLE_THRESHOLD_SECONDS` | `60` | A connection idle for at least this many seconds counts as inactive. |
| `HISTORY_SECONDS` | `3600` | How much history the server keeps in memory for the charts. |
| `GROUP_BY` | `name` | Group connections by `name` (client name prefix), `ip` or `user` (ACL user). |
| `NAME_SEPARATOR` | `:` | With `GROUP_BY=name`, the group is the part of the client name before this separator. |
| `BASIC_AUTH_USER` / `BASIC_AUTH_PASSWORD` | _(unset)_ | When both are set, the UI and the API require HTTP basic authentication. |

The watcher's own connections (named `redis-watcher`) are not counted.

## API

| Endpoint | Description |
|---|---|
| `GET /api/instances` | Configured instances. |
| `GET /api/connections?instance=<name>` | Current summary of an instance (the first one by default). |
| `GET /api/connections/stream` | Server-Sent Events with the summary of every instance after each poll. |
| `GET /api/history?instance=<name>&group=<group>` | Stored history of a group. |
| `GET /health` | Health check. Always public; returns 200 while the server runs, with the status of each instance. |

## Development

```bash
cd backend && npm install && npm test && npm start
cd frontend && npm install && npm test && npm run dev   # http://localhost:3000, proxies /api to :5000
```
