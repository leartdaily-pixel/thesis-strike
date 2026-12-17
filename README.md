# Thesis Strike: 5v5 tactical shooter on the "Anh Ho Master Thesis" model

A browser FPS built with three.js. Two sides, **Attackers (T)** and **Defenders (CT)**, up to **5 v 5** per room.
The map is your thesis FBX (converted to `public/map.glb`, scale mm → m). The ground floor, the ramps and
four upper levels of the building are all walkable.

## Run it (host)

Requires Node.js 18+ (https://nodejs.org).

```bash
npm install
npm start
```

Open http://localhost:3000, type a name, pick a team.

## Play with friends

Everyone opens the same address and the same **room code** (default `main`). Share the link
`http://<address>/?room=yourcode`. Several rooms can run on one server at the same time.

* **Same Wi-Fi / LAN:** friends open `http://<your-computer's-local-IP>:3000` (e.g. `http://192.168.1.23:3000`).
  Allow Node through your firewall if Windows asks.
* **Over the internet, from your own PC (no account needed):** install Cloudflare's free `cloudflared`
  (https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/), keep `npm start` running, then:
  ```bash
  cloudflared tunnel --url http://localhost:3000
  ```
  It prints an `https://something.trycloudflare.com` address. Send that (plus `?room=yourcode`) to your friends.
* **Always-on hosting:** push this folder to a GitHub repo and create a free *Web Service* on Render.com
  (it picks up `render.yaml`, which puts the server in Singapore), or any host that runs Node and allows WebSockets (Railway, Fly.io, a VPS).

## Bots

The first person in a room is the room owner. Press Esc and use **+ Bot T / + Bot CT** (and − to remove). Attacker bots head for a site and plant; defender bots hold the sites and defuse. They have human reaction times, short bursts and miss more on the move. Nav data: `data/nav.json` (rebuild with `node tools/build-nav.mjs` after changing the map).

## Rules

* Warmup until each team has at least one player: free buys, instant respawn. Match starts 10 s later.
* Each round: 6 s freeze (buy time 20 s, press **B**), then 1:55 to play.
* One Attacker carries the charge. Plant on site **A** (ground floor inside the main block) or **B** (4th floor, about 15 m up) by holding **E** (3.2 s).
  Defenders defuse by holding **E** next to it (7 s, 3.5 s with a kit). The charge detonates after 40 s.
* Win a round by eliminating the other side, detonation (T) / defusal or time running out (CT). First to **8** wins the match.
* Grenades (buy menu): HE ($300, damage through open air only), Flashbang ($200, max 2, blinds anyone looking at it), Smoke ($300, 16 s cloud that blocks sight and radar spotting).
* Economy: $800 start, $3250 per round win, $1400+ for a loss (grows with loss streak), kill rewards per weapon.

## Controls

| Key | Action | Key | Action |
|---|---|---|---|
| WASD | Move | Mouse | Aim / shoot |
| Space | Jump | Right mouse | Scope (sniper), switch spectator target |
| Ctrl / C | Crouch | Shift | Walk (silent footsteps) |
| 1 2 3 / wheel | Primary / pistol / knife | 4 | Grenades (press again to cycle) |
| Left / right mouse with a grenade | Throw / short lob | Q | Last weapon |
| R | Reload | B | Buy menu |
| E (hold) | Plant / defuse | G | Drop the charge |
| Tab | Scoreboard | Enter / Y | Chat |
| M | Change team | Esc | Release mouse, settings |

## Changing the layout

All gameplay placement is in `shared/config.js` → `MAP`: spawn points, bomb sites (x, y, z, radius) and the
play-area bounds (metres; y is up, ground is 0). Weapon stats, prices and round timers are in the same file.

To rebuild the map from an updated FBX:

```bash
npm run build-map -- "path/to/your.fbx" public/map.glb
```

## Notes

* Hit detection runs on the shooter's machine and the server validates it (team, alive, range, fire rate).
  Good for friends; not hardened against cheaters.
* Map surfaces are textured in `public/js/textures.js` (`MATERIAL_MAP`: FBX material name → brick, board-formed concrete, aluminium, dark steel, copper, paving, grass, glass). Thin beams/frames are split out as dark steel when the map is built.
* All models other than the map (soldiers, guns) and all sounds are generated in code, so there are no extra assets.
* Shadows can be turned off in the main menu if a laptop struggles.
