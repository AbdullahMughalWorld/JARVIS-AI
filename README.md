# JARVIS AI — Personal AI Command Center

A React + Vite dashboard with a FastAPI backend and a Zapier command-intelligence workflow. The application supports local allowlisted Windows shortcuts, browser voice input/output, task history, system logs, and asynchronous AI responses returned from Zapier through a secure temporary HTTPS callback tunnel.

## Windows quick start

1. Extract the ZIP to a normal folder.
2. Close older JARVIS windows if they are still using port 8010.
3. Run `START-JARVIS.bat`.
4. Keep the launcher open. It installs Cloudflared locally if needed, starts the backend, creates a temporary HTTPS tunnel, writes the callback URL and secret to `backend/.env`, and restarts the backend to load them.
5. Wait for `SUCCESS: Zapier callback is CONNECTED`.
6. Use the dashboard at `http://127.0.0.1:5173`.

## How the command response works

- The React dashboard sends a command to `POST /api/command`.
- FastAPI sends the command to the Zapier Catch Hook with a unique request ID and the temporary callback URL.
- Zapier interprets the request and POSTs its final response to `/api/zapier-callback`.
- FastAPI validates the callback bearer token, stores the result against the request ID, and the dashboard polls `/api/command-result/{request_id}` until the response arrives.

The callback tunnel URL is temporary and is regenerated when the launcher starts. Keep the launcher and tunnel process running. The backend is restarted after tunnel creation so the callback URL and token are loaded into its process environment.

## Current capabilities and limits

| Capability | Status |
|---|---|
| React command dashboard and crimson NEXO theme | Implemented |
| FastAPI command API | Implemented |
| Zapier command workflow | Published and enabled |
| Zapier final response returned to dashboard | Callback bridge implemented; verify startup reports CONNECTED |
| Local allowlisted Windows actions | Implemented |
| Browser speech input/output | Supported by browser |
| Task history and system logs | Local browser storage |
| Gmail briefing | Read-only Zapier workflow path |
| Direct OpenAI-compatible API | Requires user API key |
| Google Drive / unrestricted browser agent | Not connected |

## Security

- Keep `backend/.env` private; it contains Zapier endpoints and the callback secret.
- The callback token is generated locally and validated by the FastAPI receiver.
- The Cloudflare quick tunnel is temporary and should remain open only while using JARVIS.
- High-impact actions require approval; the workflow must not claim that unsupported external actions were completed.
