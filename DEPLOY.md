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

## Room tools

### Team review

1. Select code or put the cursor on a nonempty line. Right-click **Start review**, press **Ctrl+Alt+M** (**Cmd+Option+M** on Mac), or open **Review → New thread**.
2. Add a comment. Optionally enable **Suggest an edit** and change the replacement text. An empty replacement proposes deletion. Use **Hand off** to choose a teammate, then **Post review**. Everyone with room access can see the discussion and quoted code.
3. **Open** lists outstanding threads across files. **Mine** shows open assignments for you. Click a file and line to jump there, or click the colored mark beside a line to open its thread. Expand a thread to reply or compare the original with a suggestion.
4. Editors and owners can reassign, resolve, reopen a resolved discussion or confirm a suggestion. Viewers can start threads, propose changes and reply. Applying a suggestion edits the shared file immediately, records a timeline revision and closes the thread. Applied changes cannot be applied a second time. To reverse one, edit the live file.
5. Comments move as surrounding code changes. If the selected text changes, the server blocks the outdated suggestion. Resolve it and create a fresh one. Check **Closed** for earlier discussions.

Private rooms list member usernames for assignment, including offline members. On the home page, **My private rooms** shows how many reviews await you when you load the list. Open rooms use current participant names, which can be reused. Assignments are visible in the app. No email is sent.

Reviews persist in SQLite. Renaming a file keeps its reviews and deleting it removes them. Earlier code can remain visible in a thread after an edit. Each room retains 80 threads with up to 12 replies each. At the limit, a new thread replaces the oldest closed thread by creation date. If all are open, resolve one first. Comments and replies allow 700 characters each. Selections and replacements allow 1,500 each.

### Collaboration board

In a room, choose **Board** beside **Workspace**. The view is yours to switch, so your teammates can keep coding. The number on Board shows how many people are there. Audio and video calls stay connected in either view. On small screens, switching can close the call panel to make space. Reopen **In call** for controls.

- Drag with the pen, rectangle or arrow. Choose an ink color before drawing. The team sees a preview while you draw. Release to save.
- Choose **Sticky note**, click a location and write up to 160 characters. Use **Select and move** to drag items. The eraser removes an item for everyone.
- Choose a file in Workspace, switch to Board, then choose **Pin active file** and click a location. Click its label with **Select and move** to jump to the file. The link follows renames. A deleted file leaves a placeholder.
- Use **+** and **−** to zoom and click the percentage to fit the board. Each room holds up to 300 items on one shared canvas. Remove an item to free space.

Everyone in the room can see this board, including people outside the call. Owners and editors can draw and erase. Viewers can read and open pinned files. Completed items are stored in the room server's SQLite database separately from source code and revisions. Board editing pauses on disconnect. Do not place secrets on a shared board.

### Calls

Click **Call** and choose audio or video. Allow the microphone and, for video, the camera. Mute or switch video in the call panel. Closing the panel keeps the call running. **Leave call** or the hang-up icon ends it. Up to six participants can join. Media travels over peer connections. The app stores no recordings. Calls can expose network addresses to other participants.

Local testing works on loopback. For remote users serve HTTPS and configure the server environment variable `ICE_SERVERS` with a JSON array of RTCIceServer objects. The default is an empty array. Use STUN for address discovery and TURN for networks that block direct connections. Provide your own relay credentials. The array is visible to call participants, so use limited, expiring credentials. For Compose, pass this variable into the service. Test from separate networks before relying on calls.

### Timeline

Choose a file, then **Timeline**. Drag the slider or play revisions at 0.5× to 4×. **Save copy** downloads the displayed revision as text without editing the room. Reopen to refresh. The timeline is available to everyone with room access, including viewers. Changes from one person are grouped into short typing bursts. Earlier contents, including text removed from the live file, can remain visible in revisions. Avoid pasting secrets.

SQLite retains up to 240 revisions and 8 MiB of compressed revision data per room. The viewer loads the latest two million characters per file at most. Renaming preserves the history. Deleting a file removes its replay history. Pre-upgrade files begin with the contents present at the first new edit.

### Local model library

Open **Assistant → Local model library**. No model is required to code or collaborate. Each participant can approve a different model. Model files selected on your device are never uploaded to the room server.

1. **Choose files** opens local GGUF files without copying them. In browsers with **Choose folder**, grant access to a folder to list GGUF files at its top level. Subfolders are skipped. Selections last for the room session in this tab.
2. **Download another model** accepts a direct HTTPS file link ending in `.gguf`. **Review download** shows the filename and host. Only **Confirm download** starts the transfer. The source and its redirect hosts can see your request. Choose a trusted model and check its license. Downloads go into this browser's private storage for this site. They can be evicted or cleared by the browser. If cross-origin downloads are blocked, save the file separately and use **Choose files**.
3. Check the selected name, size and source. **Allow and use model** starts local inference. Approving a download alone leaves the model inactive. **Change model** disconnects AI and turns off translation. Choose and approve another model to continue. There is no automatic switch to cloud inference.
4. Choose the trash icon and confirm. This deletes a library download from this site's browser storage. For files you picked, it drops the reference. For a previously installed native model, it hides the entry in this browser. Your original files stay on disk. **Scan configured folder** restores hidden entries.
5. The browser engine uses a bundled WebAssembly runtime. Start with a small quantized chat or instruct model in a single GGUF v2 or v3 file. The header check does not guarantee runtime support. Hardware, available memory, browser features and model architecture matter. Multi-part weights and other formats are outside this picker. Use HTTPS or localhost.

Local inference and room visibility are separate. Project files, reviews and board items still sync to the room server. An assistant reply stays in your tab unless you share it. Existing remote endpoints and MCP tools are optional connections and send requests directly to the selected service.

### Assistant and translation

Connections are per room and tab. Keys are kept in memory and sent directly to the endpoint you enter. Disconnect using **Change model**. Leaving the room, reloading or losing the room connection clears the connection. No model is invoked by default.

- **Native llama.cpp** is available on a loopback-only server with no `PUBLIC_ORIGIN` and a local configuration. Put a file named `local-ai.json` inside the server's private data directory and restart. Use absolute paths to your trusted llama.cpp server and preferred GGUF chat model. Example for Windows with a compatible CUDA build of llama.cpp and an installed Qwen 3.5 9B model

```json
{
  "server": "C:/local-ai/bin/llama-server.exe",
  "model": "C:/local-ai/models/Qwen3.5-9B-Q4_K_M.gguf"
}
```

  **Scan configured folder** checks the directory containing the configured model. You can specify a separate absolute `modelDir` in the JSON or use it in place of `model`. The IDE lists names and sizes from that directory only on request. Keep it limited to trusted files. Larger models such as the example above are best used through the installed native server.

  The first approved request starts a private process on a free loopback port. It stops after three idle minutes. Only one generation runs at a time. Do not expose this configuration through a reverse proxy. Keep the executable, weights and configuration outside source control.

- **Browser Qwen 3.5** uses an optional 0.8B model. Allow download and use to fetch roughly 570 MB of model data from Hugging Face on first use. The browser may cache weights. The application serves the inference worker and WebAssembly runtime. WebGPU is preferred. CPU fallback may be slow. Use **Remove browser Qwen cache** in this option to remove its cached files.
- **AI API endpoint** accepts the full Chat Completions URL, model ID and optional bearer token. Use an endpoint that supports browser CORS, JSON replies and non-streaming requests.
- **MCP server** accepts a Streamable HTTP URL and optional bearer token. Choose the handshake option for older servers. List tools and select a trusted text-generation tool and its string prompt argument. Only that argument is supplied. Tools requiring other parameters, stdio servers and OAuth flows need a separate adapter. The server must allow CORS and any required MCP headers, including exposing session IDs for legacy connections. Only choose tools you trust to run without side effects.

Remote connections require HTTPS except for localhost. The question is sent to the selected service when you ask. **Include file** adds up to 6,000 characters. Replies remain private unless you choose to share the question and reply. Review generated code before use.

Choose a target language in **Chat** to send new incoming messages to the selected model for automatic translation. Obtain teammates' permission before using external services. Shared AI answers and earlier messages are excluded. Originals remain visible. Select **Original only** to turn translation off.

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
- Back up the SQLite database with SQLite's online backup command or stop the server and copy the entire data directory, including any WAL files. Retain the volume when updating. Rooms remain stored until an operator removes them. Review threads and handoffs persist. Chat and cursors are transient.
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

The default suite uses simulated camera and microphone streams, mock endpoints, a tiny generated test model for browser inference and no external model downloads. To additionally test an installed local Qwen configuration with sample text, set `CC_TEST_INSTALLED=1` before testing.

With Chrome already installed, skip the browser installation and use `$env:BROWSER_CHANNEL='chrome'; npm.cmd test` in PowerShell.
