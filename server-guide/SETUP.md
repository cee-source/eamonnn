# Run an Eaglercraft server for your friends

Goal: friends open Eaglercraft in a web browser and join **your** Paper server, which runs our
Warrior Diary plugin. Read the whole page first. Some steps need a grown-up.

> **Honest warning (read first).** EaglerXServer's own README says it works best on a proxy
> (BungeeCord/Velocity) and that the maintainers "do not currently maintain Bukkit plugin support
> for versions above 1.17". Our plan below uses Paper **1.20.4**, which is above that. It may not
> work. The official ready-made template uses Paper **1.12.2** instead. See "UNVERIFIED" at the end.

## Ask an adult for these things

| Need | Why |
|---|---|
| A computer that stays on while you play, with about 2 GB of spare RAM | Runs the server |
| Permission to install Java 17+ and download files | Setup |
| Router access, **only if** friends are not on your home Wi-Fi | Port forwarding (see step 8) |
| A decision on hosting (home PC, rented VPS, or a tunnel) and any payment or account | Costs: UNKNOWN, no source gave prices |
| A yes to letting friends connect from the internet | A public server is a risk (see Safety) |
| Their help choosing friends who may join | Whitelist |

Kids should **not** create paid accounts, enter card details, or change router settings alone.

## What you will download (by name; do not put these files in git)

- **Paper 1.20.4** server jar, from PaperMC's official downloads.
- **EaglerXServer** plugin jar, from the official releases of the `lax1dude/eaglerxserver`
  repository on GitHub (also listed on Modrinth, Hangar and CurseForge: UNVERIFIED which build is newest).
- **Our plugin:** `warrior-plugin/dist/warrior-0.2.0.jar` in this repo
  (0.2.0 includes the redsteel sword; check its README for the item list).
- **ViaVersion** (plus ViaBackwards and ViaRewind) from its official page. EaglerXServer's README says
  that in most cases you need these for 1.8 clients. Whether they work with Paper 1.20.4 + EaglerXServer: UNVERIFIED.
- An **Eaglercraft client** for your players (EaglercraftX 1.8 is the one the README names first).
  Where to get it: UNVERIFIED. Ask an adult to pick a source they trust.

URLs I actually opened while researching:
- https://raw.githubusercontent.com/lax1dude/eaglerxserver/main/README.md
- https://raw.githubusercontent.com/lax1dude/eaglerxserver/main/CONFIG.md
- https://raw.githubusercontent.com/Eaglercraft-Templates/Eaglercraft-Server-Paper/main/README.md

## Folder layout

```
my-server/
  paper-1.20.4-<build>.jar        <- you download this
  start.sh                        <- from server-guide/ (macOS/Linux)
  start.bat                       <- from server-guide/ (Windows)
  eula.txt                        <- created on first start; set eula=true (adult reads the EULA)
  server.properties               <- created on first start; edit (see below)
  plugins/
    EaglercraftXServer-<ver>.jar  <- EaglerXServer
    ViaVersion-<ver>.jar          <- optional, see UNVERIFIED
    ViaBackwards-<ver>.jar        <- optional
    ViaRewind-<ver>.jar           <- optional
    warrior-0.2.0.jar             <- our plugin
```

After the first start, EaglerXServer makes its own config folder under `plugins/`. The README names
the files `settings` and `listener` with an extension of `.yaml`, `.toml` or `.gson` (which one
Paper uses: UNVERIFIED). The exact folder name: UNVERIFIED.

## Steps

1. **Install Java 17 or newer** (EaglerXServer README requirement). Check: `java -version`.
2. **Make the folder** `my-server/` and copy `start.sh` and `start.bat` into it.
3. **Put the Paper 1.20.4 jar** in it, named like `paper-1.20.4-123.jar`.
4. **First start** to create files, then stop:
   - macOS/Linux: `sh start.sh`   (same as `java -Xmx2G -jar paper-1.20.4-*.jar nogui`)
   - Windows: double-click `start.bat`, or `java -Xmx2G -jar paper-1.20.4-<build>.jar nogui`
   It will stop and ask you to agree to the Minecraft EULA. An adult should read it, then set
   `eula=true` in `eula.txt`. Note: `*` in the command is a wildcard on macOS/Linux; on Windows
   `start.bat` fills in the name for you.
5. **Edit `server.properties`** (sample below).
6. **Copy the plugin jars** into `plugins/` (see layout). Start again. Watch the console for errors
   mentioning EaglercraftXServer or WarriorDiary.
7. **Whitelist your friends.** In the server console: `whitelist add FriendName`.
8. **Make it reachable.**
   - *Same Wi-Fi only:* friends use your computer's local IP address. Easiest and safest.
   - *Over the internet:* an adult must choose: (a) port forwarding on the router for the server
     port (the template says Eaglercraft and Java players share one port, 25565), (b) a tunnel
     service, or (c) a rented VPS. Which tunnel services carry WebSockets: UNKNOWN.
9. **Friends join** (see below).

## Sample server.properties

```properties
# Eaglercraft browser players have no Mojang account, so check how login works
# before you rely on this. See UNVERIFIED #3.
online-mode=false
white-list=true
enforce-whitelist=true
# Real seed of the "Diary of an 8-Bit Warrior" book world: none exists or was found.
# Leave blank for a random world, or choose any seed you like.
level-seed=
difficulty=normal
pvp=false
# EaglerXServer README: big view distance can cause "End of stream" errors
view-distance=6
```

`online-mode=false` means the server does not check Mojang accounts, so **anyone** who reaches it can
claim any name. That is why the whitelist matters. The README's AuthMe-style note: the official
template ships AuthMeReloaded for passwords; our guide does not set it up (UNVERIFIED).

## How friends join

EaglerXServer's README says to use "the same IP address and port as you would on Java edition".

1. Open the Eaglercraft client page in a browser.
2. Click **Multiplayer**.
3. Click **Add Server** (or **Direct Connect**).
4. Type a name, and the address: `ws://<host>:25565` (plain) or `wss://<host>` (encrypted).
5. Click **Done**, select it, click **Join Server**.

**ws:// vs wss:// (important).** Browsers normally refuse an insecure `ws://` connection from a page
loaded over `https://` ("mixed content"). That is general browser behaviour, not stated in the
EaglerXServer docs I read. So: a client page on `https://` needs `wss://`; a client `.html` file
opened from your own disk may be able to use `ws://` (UNVERIFIED). EaglerXServer can do TLS itself
(`tls_config` > `enable_tls`, default false, needs a certificate and key you provide) but its CONFIG.md
says HTTPS is normally done by nginx or Caddy in front. Getting a certificate needs an adult.

## Our plugin commands

| Command | What it does |
|---|---|
| `/stats` | Opens your warrior stat screen |
| `/abilities` | Opens the ability screen |
| `/quest` | Shows your current quest |
| `/ability <dash\|heal\|slam\|rage>` | Use an ability |
| `/warrior give <id>` | Give yourself a custom item (admin) |
| `/warrior items` | List the item ids |

The `redsteel_sword` item arrives with warrior-plugin 0.2.0 (the jar in dist/). On older jars
`/warrior items` will not list it.

## Safety

- Keep **white-list=true**. Add only friends your parents know.
- Never post your home IP address publicly. Tell friends the address privately.
- Use nicknames, no real names, school, address or photos. Don't share passwords.
- Get an adult's OK before any friend connects from outside your house.
- A public server will be found and joined by strangers; EaglerXServer's CONFIG.md itself talks
  about rate limits and abuse of voice chat. Don't run it public. Keep voice chat off (default false).

## Troubleshooting

- **"Unsupported Java version" / plugin won't load:** install Java 17+.
- **Plugin errors on Paper 1.20.4:** EaglerXServer Bukkit support above 1.17 is unmaintained. Try the
  proxy setup (Velocity/BungeeCord, README) or the 1.12.2 template. Then our plugin's `api-version: 1.20`
  may not load on 1.12.2: UNVERIFIED.
- **Browser says connection failed:** check ws:// vs wss://, the port, and that the server is running.
- **Works on `https` page but not `ws://`:** mixed content, use `wss://` or a local `.html`.
- **"End of stream" errors:** lower `view-distance`.
- **"You are not white-listed":** `whitelist add Name`.
- **Friends outside your house can't connect:** router forwarding, firewall, or ISP blocks: ask an adult.
- **Old 1.5.2 clients:** need EaglerXRewind (README).

## UNVERIFIED (I could not confirm from primary sources)

1. Whether EaglerXServer works on Paper 1.20.4 at all. README: not maintained above 1.17. A Hangar
   listing (search result, not opened) lists Paper 1.8-1.21.11; a search summary said another source
   caps Paper at 1.12.2. Sources conflict.
2. Whether ViaVersion + EaglerXServer work together on 1.20.4, and any known issues. The README only
   says Via plugins are needed "in most cases"; CONFIG.md says the `isEaglerPlayer` property "has
   also caused plugins like ViaVersion to crash" (there is a setting to turn it off).
3. How authentication works with `online-mode=true` for browser players. The README says the plugin
   does not change auth settings. The Eagler client has its own auth/cookie system. Exact steps: UNKNOWN.
4. Default port: the template says 25565 shared with Java. A separate Eagler-only port: UNKNOWN.
5. Exact config folder and file extension on Paper.
6. Which Eaglercraft client builds join: README says EaglercraftX 1.8, Eaglercraft 1.12.2 and 1.5.2
   (1.5.2 via EaglerXRewind). The default `max_minecraft_protocol` is 340 (1.12.2). Joining 1.20.4 with
   older clients through ViaVersion: UNKNOWN.
7. Mixed-content behaviour with a locally opened `.html`.
8. Hosting: managed Minecraft hosts and whether they allow custom plugins/websocket ports: UNKNOWN.
   **Aternos: UNKNOWN**, no source I could read says it can run EaglerXServer. Costs: UNKNOWN.
9. Whether the Warrior Diary plugin runs together with EaglerXServer.
10. Where to get an Eaglercraft client safely.
