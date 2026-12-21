# OpenChamber Agents — StreamDock / MiraBox plugin

A StreamDock plugin that shows which **OpenCode / OpenChamber** sessions are currently
working, what each agent is doing, how long it has been running, and which sessions are
waiting for your reply.

## Actions

| Action | UUID | On screen | Press | Dial |
|---|---|---|---|---|
| Agent (session) | `com.openchamber.agents.session` | Project, model, status (`WORK`/`IDLE`/`ASK`/`PAUSE`/`OFF`), current action and elapsed time; animated GIF while working | Switch OpenChamber to this session | Select session |
| All agents | `com.openchamber.agents.all` | Up to 4 sessions as rows / tiles / a `N/M busy` counter | Refresh | Change layout |
| Needs attention | `com.openchamber.agents.attention` | Number of sessions waiting for a reply (red frame) | Jump to the first one | — |

- Designs: `neon`, `terminal`, `radar`, `minimal`, `split`, `cyberpunk`.
- Layouts for "All agents": rows (`rows`), grid (`grid`), counter (`big`).
- States: **WORK** (blue), **IDLE** (green), **ASK** (amber), **PAUSE** (grey — session
  reports `busy` but is not actually active), **ERROR** (red), **OFFLINE** (dark grey).
- Property Inspector: session picker (or "Auto — most active"), design and layout.

## Requirements

- **Windows 10/11 x64**, .NET 10 Runtime.
- A running **OpenChamber** desktop app with an active OpenCode server.
- The OpenChamber API port is auto-discovered (`tasklist` + `netstat` + `/health`);
  it can also be set explicitly via the `OPENCHAMBER_API` environment variable.

## Installation

Clone this repository into the Stream Dock plugins directory named
`com.openchamber.agents.sdPlugin`, then restart Stream Dock.

```powershell
git clone https://github.com/gravity-ds/mirabox-openchamber-agents.git "$env:APPDATA\HotSpot\StreamDock\plugins\com.openchamber.agents.sdPlugin"
```

After restarting, the **OpenChamber** category appears in the actions list.

## How it works

- `plugin/index.js` — Stream Dock WebSocket, OpenChamber API discovery, polling
  `GET /api/sessions/snapshot`, `GET /api/session/active`, SSE `/api/event`, and session
  switching via `POST /api/sessions/:id/view`.
- "Working / paused" is derived from a combination of `busy`, presence in `active`, and
  the freshness of `lastUpdateAt`; a stale `busy` session is shown as `PAUSE`.
- `plugin/bin/oc-render.exe` — native renderer (C# + GDI+ + ImageSharp): takes JSON on
  stdin and returns a base64 GIF 144×144 (8 frames for a working agent, 1 frame for
  other states).
- No token is needed: the plugin talks to the local loopback OpenChamber API.

## Building the renderer

```powershell
dotnet build src\oc-render.csproj -c Release -o plugin\bin
```

Diagnostics:

```powershell
plugin\bin\oc-render.exe --once   # writes demo-*.gif for different states
```

## Structure

```
manifest.json / package.json / ru.json / en.json
images/                      # action icons 72/144, plugin 128, category 48
plugin/
  index.js                   # WebSocket + API/SSE + key logic
  bin/                       # oc-render.exe + .NET 10 dependencies (ImageSharp, System.Drawing.Common)
propertyInspector/           # session, design and layout picker
src/                         # renderer sources (C#): Program.cs, oc-render.csproj
```

`plugin/bin` also bundles third-party libraries SixLabors.ImageSharp and
System.Drawing.Common — their own licenses apply to those files.
