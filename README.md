# Media Hub

Search for movies and TV shows, add them to Radarr/Sonarr, and watch downloads. Files land in the folders Radarr/Sonarr manage on your ZimaOS box (e.g. `/DATA/Media/Movies`, `/DATA/Media/TV`).

## Install on ZimaOS
1. Get the API keys: Sonarr/Radarr -> Settings -> General -> API Key.
2. Edit `docker-compose.yml` with your ZimaOS IP and keys.
3. ZimaOS -> Apps -> **+** -> Install a customized app -> Docker Compose, paste it (or `docker compose up -d` over SSH).
4. Open `http://<zima-ip>:8686`.

Radarr/Sonarr root folders must already be set up (Settings -> Media Management). Downloads need a configured download client and indexer in each. Set `APP_PASSWORD` if the box is reachable beyond your LAN.

Run locally: `SONARR_URL=... SONARR_API_KEY=... RADARR_URL=... RADARR_API_KEY=... node server.js` (Node 18+, no dependencies).
