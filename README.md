# Motion Studio MCP

Motion Studio MCP turns a creative brief into an editable motion graphic and a rendered MP4. The connected chat model directs the story, composes the scenes, and reviews rendered frames. A local browser engine handles layout, animation, timeline editing, and export. **The same project remains editable after rendering**, including its layers, transitions, and audio clips.

**Splitly — product launch, 15 seconds**

https://github.com/user-attachments/assets/689c43a0-3627-4959-8e84-ffaeb10ce5ae

**How LLMs Evolved — visual explainer, 38 seconds**

https://github.com/user-attachments/assets/e629c7da-7d67-4e9f-89dd-6a011a024f2f

Both examples were generated with Motion Studio MCP at **1080 × 1920**.

## From brief to finished video

1. **Plan the timeline.** The brief, duration, dimensions, and optional reference images become a scene plan with explicit timing and visual direction.
2. **Compose editable scenes.** The model builds separate text, illustration, and shape layers. The engine resolves their positions, checks text fit and visibility, and validates generated transition and drawing code.
3. **Review the rendered result.** Sampled frames return to the connected chat model. Its review drives targeted repairs and final Studio edits before export.
4. **Render and retain the project.** The browser renders frames; FFmpeg encodes the MP4 and mixes available audio. The library stores the video alongside its editable scene and audio data, so revisions can continue in Studio.

The MCP workflow uses the model already connected to the host chat. An OpenAI-compatible API or model tool can also drive the browser editor.

| Tool | Role |
| :--- | :--- |
| `motion_create` | Starts a video generation job. |
| `motion_answer` | Submits a creative or visual-review response for the current stage. |
| `motion_next` | Retrieves the next stage, current progress, or completed video. |
| `motion_cancel` | Cancels a running job and releases its renderer. |

## Run locally

Install **Node.js 20+**, Google Chrome, and FFmpeg with H.264/AAC support. From the repository root:

```sh
npm --prefix studio ci
node studio/motion-chat-mcp.mjs
```

Connect an MCP client that supports Streamable HTTP using the address printed when the server starts. `MOTION_CHAT_PORT` selects the server port. For stdio, run `node studio/motion-chat-mcp.mjs --stdio` instead. Keep the server running while a video is being generated.

Open the editable library in a second terminal:

```sh
node studio/studio-library-server.js
```

Open the library address printed in the terminal. New exports are saved in `library/`; editable projects and audio sources are kept in `library/.studio-projects/`. `MOTION_CHAT_OUTPUT` changes the storage directory for both services.

On Windows, install PowerShell 7, then run `motion-studio.cmd` after installing the project dependencies.

| Menu option | What it does |
| :--- | :--- |
| **1 — Start Cloudflare Tunnel** | Starts Motion Studio with HTTPS addresses for remote access. Requires `cloudflared`. |
| **2 — Local** | Starts the MCP server and library on your computer. |
| **3 — Open library page** | Opens the library for the selected running mode. |

Copy the displayed MCP address into your MCP client. The launcher also displays the library address. If `cloudflared` is outside your system PATH, set `CLOUDFLARED_PATH` to its executable.

For the standalone browser editor, copy `studio/.env.example` to `studio/.env`, configure the model provider, and run `npm --prefix studio start`. `MOTION_CHROME_PATH` and `FFMPEG_PATH` select alternative executables.

## Audio and model choice

Narration and sound effects are optional and run through separate local services. You can select supported narration models through VoiceStudio and integrate alternative sound-effect generators through the synthesis adapter.

| Audio | Default | How to change it |
| :--- | :--- | :--- |
| Narration | OmniVoice through [VoiceStudio](https://github.com/debpalash/VoiceStudio) | Install the desired model in VoiceStudio, then set `VOICESTUDIO_MODEL` and optionally `VOICESTUDIO_VOICE` in `studio/.env`. The service must support Motion Studio's speech request and return WAV audio. |
| Sound effects and ambience | [TinyAudio-MF](https://github.com/junxi25liu/TinyAudio) through its local ONNX runner | Replace the synthesis backend in `studio/tinyaudio-worker.py`, retaining its JSON job input and WAV response. `studio/sound-design.js` controls cue placement, duration, and mixing levels. |

Motion Studio connects to VoiceStudio running on the same computer; `VOICESTUDIO_URL` configures its local service endpoint. TinyAudio expects its CPU runner in `studio/.tinyaudio/source/cpu`, official ONNX weights in `studio/.tinyaudio/weights`, and a Python environment in `studio/.tinyaudio/venv`. `TINYAUDIO_HOME` and `TINYAUDIO_PYTHON` select an existing installation. Model runtimes and weights are installed separately.


## This project is licensed under the MIT License
