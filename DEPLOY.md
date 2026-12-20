# CodeCollab deployment guide

## Start on Windows

Double-click `Start-CodeCollab.cmd` in the repository root. The launcher installs missing dependencies, builds the app, and starts it at [http://127.0.0.1:3190](http://127.0.0.1:3190). Leave the terminal open. Use Ctrl+C to stop it. If port 3190 is already in use by CodeCollab, open the running app instead.

To start an existing build from PowerShell, run these commands from the project root.

```powershell
cd .\frontend
npm.cmd start
```

The default address is local to your computer. Test with two browser windows. After deployment, use **Copy link** in the editor to invite your team through the deployed domain.

## Create your first project

1. Choose **Sign in** and **Create account**. Pick a unique username and a password of at least 10 characters. The profile button lets you edit your display name and sign out. There is no password reset or email verification.
2. Create a room with **Private** checked. Your collaborators need accounts on the same server. Use **Manage access** to add their registered usernames, choose each role and share the URL with **Copy link**. Invited members can also find it under **My private rooms**.
3. Use **New file** in Explorer. Enter a path such as `src/utils.js` to create a nested folder. Use **Rename file** to move it. Tabs and Explorer select the active file locally. File contents, paths and language changes synchronize with everyone. Deleting a file affects everyone and has no undo. The last file is protected.
4. Use the palette button to preview and select Midnight, Daylight, Evergreen, Amethyst, High contrast or Follow system. Account preferences are stored on this server. Guest preferences stay in this browser.
5. Run JavaScript in the active file. The runner does not resolve imports between files. Other languages support editing and downloading.

| Role | Access in private rooms |
| --- | --- |
| Owner | Edit files, participate in chat, grant or revoke access and change roles |
| Editor | Create, edit, rename, move and delete files and use chat |
| Viewer | Read, download, run local JavaScript and use chat |

Role changes apply to open sessions. Revoking access disconnects the user. Copies they already obtained remain with them. Guest rooms and rooms created before this update remain editable by anyone with the code. To move existing work into a private room, create one and copy the files.

## Deploy a single instance

Use a tagged checkout or extract the CodeCollab ZIP from [GitHub Releases](https://github.com/memohitprasad/collaborative-code-editor/releases). Choose a long-running host with WebSocket support and persistent disk. A static site host cannot run the server.

### Node host

1. Set the working directory to `frontend` and select Node.js 24 or newer.
2. Set the build command to `npm ci --include=dev && npm run build` and the start command to `npm start`.
3. Set the environment variables below. Attach a writable persistent disk at the path you choose for `DATA_DIR`. Keep it outside `dist`.
4. Set the health check path to `/healthz` and the replica count to one. Enable HTTPS for your domain and set `PUBLIC_ORIGIN` to its HTTPS origin so session cookies use the Secure flag.

| Variable | Deployment value |
| --- | --- |
| `HOST` | `0.0.0.0` on a managed host. Leave the loopback default when proxying locally. |
| `PORT` | Use the host's assigned port. Defaults to `3190`. |
| `DATA_DIR` | Absolute path to persistent storage, for example `/data`. Local default is `frontend/data` when started via npm. |
| `PUBLIC_ORIGIN` | Exact browser origin, for example `https://code.example.com`. Leave unset for local testing. |
| `NODE_ENV` | `production` at runtime. Install development dependencies during the build. |

### Docker on a server

Use the **root Dockerfile**. The existing `frontend/Dockerfile` and the original Compose files belong to the Spring stack. From the repository root on the server, replace the example origin with your domain.

```sh
PUBLIC_ORIGIN=https://code.example.com docker compose -f compose.standalone.yml up -d --build
docker compose -f compose.standalone.yml ps
curl -f http://127.0.0.1:3190/healthz
```

This publishes on loopback with a named volume at `/data`. Point DNS at your server and configure a TLS reverse proxy on the same host. For example, this Caddyfile serves the app at the domain root.

```caddyfile
code.example.com {
    reverse_proxy 127.0.0.1:3190
}
```

Pass through WebSocket upgrades on `/ws/` and allow idle times above 25 seconds. Preserve the browser origin. Put a team login or other access control in front of the entire site, including the API and WebSocket paths, before sharing sensitive work. Apply per-client limits at the proxy. Avoid recording room URLs in access logs.

## Verify and maintain

- Open the deployed HTTPS URL in two separate browsers. Create a room, copy its link and join. Confirm both participants appear, edits arrive in both directions and chat works. Refresh to check persistence.
- Back up the SQLite database with SQLite's online backup command or stop the server and copy the entire data directory, including any WAL files. Retain the volume when updating. Rooms remain stored until an operator removes them. Chat and cursors are transient.
- Registration is open. Use this release for trusted teams. Passwords use salted scrypt hashes. Sessions expire after seven days. Signing out invalidates the current session. The SQLite volume contains accounts, hashed session tokens, permissions and source code. Keep it out of public directories and deployment archives.
- The sign-in and signup routes share a 30-request per minute limit per connecting IP address. Behind a proxy this may be the proxy address for all users. Configure per-client limiting at the edge.
- The server supports 2–20 simultaneous participants per room and up to 200 sockets total. There is a global limit of 60 new rooms per minute. Actual capacity depends on document size, hardware and editing activity. Each room holds up to 32 files, each limited to 262,144 UTF-16 units, with a 1 MiB Yjs snapshot limit across the project and a cap of 256 tracked file IDs including deleted files. History counts toward this size. Download your file before moving to a fresh room if you hit the limit.
- Editing works for JavaScript, Python, Java, C++, Go and Rust. **Run** evaluates the selected JavaScript file in a QuickJS browser worker with a five-second timeout, a 32 MiB runtime limit and bounded console output. Use `console.log` to print results. Node APIs, browser APIs and external packages are unavailable there. Download other languages to run in your own development environment.
- For local development, run `npm start` and `npm run dev` in separate terminals under `frontend`. Use the Vite URL for hot reload. Keep `PUBLIC_ORIGIN` unset.

## Automated checks

Run these commands from `frontend`. Tests launch isolated servers on ports 4317 and 4318 with temporary databases.

```sh
npm ci
npm run lint
npm run build
npx playwright install chromium
npm test
```

With Chrome already installed, skip the browser installation and use `$env:BROWSER_CHANNEL='chrome'; npm.cmd test` in PowerShell.
