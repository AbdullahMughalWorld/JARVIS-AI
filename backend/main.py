import os
import platform
import subprocess
import uuid
import webbrowser
import secrets
import hmac
import logging
from pathlib import Path
from datetime import datetime, timezone
from typing import Optional

import httpx
from fastapi import FastAPI, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from dotenv import load_dotenv

load_dotenv()

app = FastAPI(title="JARVIS AI API", version="0.2.0")
logger = logging.getLogger("jarvis")
PENDING_RESULTS: dict[str, dict] = {}
CALLBACK_TOKEN = os.getenv("JARVIS_CALLBACK_TOKEN", "").strip()


def cleanup_pending_results() -> None:
    """Discard in-memory callback results older than 30 minutes."""
    cutoff = datetime.now(timezone.utc).timestamp() - (30 * 60)
    for key, item in list(PENDING_RESULTS.items()):
        try:
            created = datetime.fromisoformat(str(item.get("created_at", "")).replace("Z", "+00:00"))
            if created.timestamp() < cutoff:
                PENDING_RESULTS.pop(key, None)
        except (TypeError, ValueError, OverflowError):
            PENDING_RESULTS.pop(key, None)

allowed_origins = os.getenv(
    "JARVIS_ALLOWED_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173"
).split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in allowed_origins if origin.strip()],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "Authorization"],
)

class CommandRequest(BaseModel):
    command: str = Field(min_length=1, max_length=5000)
    session_id: Optional[str] = Field(default=None, max_length=120)

class CommandResponse(BaseModel):
    request_id: str
    reply: str
    mode: str
    zapier_notified: bool
    created_at: str

def needs_confirmation(command: str) -> bool:
    """Conservative guard for high-impact actions. Expand with a policy engine later."""
    terms = (
        "delete", "remove permanently", "send email", "send message",
        "make payment", "purchase", "buy ", "transfer money",
        "publish", "submit application", "change password"
    )
    lowered = command.lower()
    return any(term in lowered for term in terms)

async def notify_zapier(command: str, request_id: str, session_id: Optional[str]) -> tuple[bool, Optional[dict]]:
    """Send a command to Zapier. Prefer the workflow trigger endpoint, which may
    return its completed output; fall back to the Catch Hook acknowledgement."""
    sync_url = os.getenv("ZAPIER_TRIGGER_URL", "").strip()
    hook = os.getenv("ZAPIER_WEBHOOK_URL", "").strip()
    # Prefer the public Catch Hook; the workflow invoke URL is only a fallback.
    urls = [url for url in (hook, sync_url) if url]
    if not urls:
        return False, None

    payload = {
        "request_id": request_id,
        "session_id": session_id or "default",
        "command": command,
        "source": "jarvis-ai-web",
        "received_at": datetime.now(timezone.utc).isoformat(),
        "callback_url": os.getenv("JARVIS_PUBLIC_CALLBACK_URL", "").strip() + "/api/zapier-callback" if os.getenv("JARVIS_PUBLIC_CALLBACK_URL", "").strip() else "",
        "callback_token": CALLBACK_TOKEN,
    }
    async with httpx.AsyncClient(timeout=45) as client:
        for index, url in enumerate(urls):
            try:
                response = await client.post(url, json=payload)
                response.raise_for_status()
                try:
                    body = response.json()
                except ValueError:
                    body = None
                if isinstance(body, dict):
                    return True, body
                return True, None
            except httpx.HTTPError:
                # If the workflow trigger endpoint is unavailable, try the
                # Catch Hook as a delivery-only fallback.
                if index == len(urls) - 1:
                    return False, None
    return False, None


def extract_zapier_output(data: Optional[dict]) -> dict:
    """Normalize common Zapier response envelopes into the AI result fields."""
    if not isinstance(data, dict):
        return {}
    candidates = [data]
    for key in ("output", "data", "result", "results", "run"):
        value = data.get(key)
        if isinstance(value, dict):
            candidates.insert(0, value)
    for candidate in candidates:
        if isinstance(candidate.get("output"), dict):
            candidates.insert(0, candidate["output"])
        if isinstance(candidate.get("data"), dict):
            candidates.insert(0, candidate["data"])
    for candidate in candidates:
        if any(key in candidate for key in ("response", "plan", "intent", "suggested_action")):
            return candidate
    return {}



def quick_local_reply(command: str) -> Optional[str]:
    """Answer tiny conversational/identity prompts locally without cloud latency."""
    import re
    text = re.sub(r"[^a-z0-9\s']", " ", command.lower()).strip()
    text = " ".join(text.split())

    greetings = {
        "hi", "hello", "hey", "hi jarvis", "hello jarvis", "hey jarvis",
        "good morning", "good afternoon", "good evening", "howdy",
    }
    if text in greetings:
        return "Hello! I'm JARVIS, your personal AI assistant. How can I help you?"

    name_patterns = (
        r"what(?:'s| is) your name\??",
        r"what do i call you\??",
        r"who are you\??",
        r"tell me your name\??",
        r"your name\??",
    )
    if any(re.fullmatch(pattern, text) for pattern in name_patterns):
        return "My name is JARVIS — your personal AI assistant."

    if text in {"how are you", "how are you jarvis", "how are you doing"}:
        return "I'm doing great and ready to help. What would you like to do?"

    if text in {"thank you", "thanks", "thanks jarvis", "thank you jarvis"}:
        return "You're welcome! I'm here whenever you need me."

    if text in {"what can you do", "what can you do jarvis", "your capabilities", "help"}:
        return (
            "I can answer questions, help with research and planning, prepare email briefings, "
            "and run supported local Windows actions. Ask me what you need."
        )
    return None

def run_local_command(command: str) -> Optional[str]:
    """Execute a deliberately small allowlist of safe, local Windows actions.

    Never passes user text to a shell. Unknown commands return None for normal AI routing.
    """
    if platform.system() != "Windows":
        return None

    text = " ".join(command.lower().strip().split())
    folders = {
        "desktop": Path.home() / "Desktop",
        "downloads": Path.home() / "Downloads",
        "documents": Path.home() / "Documents",
        "pictures": Path.home() / "Pictures",
        "music": Path.home() / "Music",
        "videos": Path.home() / "Videos",
    }
    aliases = {
        "desktop": ("open my desktop", "open desktop", "show my desktop", "go to desktop"),
        "downloads": ("open downloads", "open my downloads", "show downloads"),
        "documents": ("open documents", "open my documents", "show documents"),
        "pictures": ("open pictures", "open my pictures"),
        "music": ("open music", "open my music"),
        "videos": ("open videos", "open my videos"),
    }
    for folder, phrases in aliases.items():
        if text in phrases:
            target = folders[folder]
            if not target.exists() and folder == "desktop":
                redirected = Path.home() / "OneDrive" / "Desktop"
                if redirected.exists():
                    target = redirected
            if not target.exists():
                return f"I couldn't find your {folder} folder. Check that the folder exists in your Windows user profile."
            os.startfile(str(target))
            return f"Opened your {folder} folder on this computer."

    apps = {
        "notepad": ("open notepad", "launch notepad", "start notepad"),
        "calculator": ("open calculator", "open calc", "launch calculator", "start calculator"),
        "paint": ("open paint", "launch paint", "start paint"),
    }
    executables = {"notepad": "notepad.exe", "calculator": "calc.exe", "paint": "mspaint.exe"}
    for app_name, phrases in apps.items():
        if text in phrases:
            subprocess.Popen([executables[app_name]], shell=False)
            return f"Opened {app_name.title()} on this computer."

    if text in ("open browser", "open my browser", "launch browser"):
        webbrowser.open("https://www.google.com")
        return "Opened your default browser."

    return None


async def ask_model(command: str) -> Optional[str]:
    api_key = os.getenv("JARVIS_LLM_API_KEY", "").strip()
    base_url = os.getenv("JARVIS_LLM_BASE_URL", "https://api.openai.com/v1").rstrip("/")
    model = os.getenv("JARVIS_LLM_MODEL", "gpt-4o-mini").strip()
    if not api_key:
        return None

    system_prompt = """
You are JARVIS, a precise personal AI assistant. Understand the user's request.
For this foundation build, you may explain, plan, summarize, and draft.
Do not claim that you opened apps, browsed private accounts, sent messages,
changed files, or completed external actions unless a connected tool confirms it.
If a task requires a write action, payment, deletion, submission, or publication,
state that explicit user confirmation and a properly connected tool are required.
Keep replies concise, practical, and honest.
"""
    async with httpx.AsyncClient(timeout=35) as client:
        response = await client.post(
            f"{base_url}/chat/completions",
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            json={
                "model": model,
                "temperature": 0.3,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": command},
                ],
            },
        )
        response.raise_for_status()
        data = response.json()
        return data["choices"][0]["message"]["content"].strip()

@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "service": "jarvis-ai-api",
        "build": "jarvis-fast-replies-2026-12-26-v1",
        "callback_configured": bool(os.getenv("JARVIS_PUBLIC_CALLBACK_URL", "").strip() and CALLBACK_TOKEN),
        "llm_configured": bool(os.getenv("JARVIS_LLM_API_KEY", "").strip()),
        "zapier_configured": bool(os.getenv("ZAPIER_WEBHOOK_URL", "").strip()),
        "zapier_trigger_configured": bool(os.getenv("ZAPIER_TRIGGER_URL", "").strip()),
        "local_computer_control": platform.system() == "Windows",
        "local_actions": ["open desktop", "open downloads", "open documents", "open notepad", "open calculator", "open paint", "open browser"],
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }

@app.post("/api/command", response_model=CommandResponse)
async def process_command(payload: CommandRequest):
    cleanup_pending_results()
    request_id = str(uuid.uuid4())
    command = payload.command.strip()

    # Handle common conversational prompts locally for near-instant responses.
    quick_reply = quick_local_reply(command)
    if quick_reply:
        return CommandResponse(
            request_id=request_id,
            reply=quick_reply,
            mode="local_quick_reply",
            zapier_notified=False,
            created_at=datetime.now(timezone.utc).isoformat(),
        )

    # Execute only explicitly allowlisted local Windows commands. No shell is used.
    try:
        local_reply = run_local_command(command)
    except (OSError, subprocess.SubprocessError) as exc:
        raise HTTPException(status_code=500, detail=f"The local action could not be started: {exc}") from exc
    if local_reply:
        return CommandResponse(
            request_id=request_id,
            reply=local_reply + "\n\nThis was executed locally on your Windows computer.",
            mode="local_action",
            zapier_notified=False,
            created_at=datetime.now(timezone.utc).isoformat(),
        )

    # Forward all other commands so Zapier can classify them. The workflow itself is
    # configured to require approval for sensitive actions and currently has no
    # external write-action tools enabled.
    zapier_notified, zapier_result = await notify_zapier(
        command, request_id, payload.session_id
    )
    zapier_output = extract_zapier_output(zapier_result)
    if zapier_notified and request_id not in PENDING_RESULTS:
        PENDING_RESULTS[request_id] = {"status": "pending", "created_at": datetime.now(timezone.utc).isoformat()}

    # Never execute high-impact actions automatically, even if an AI workflow
    # suggests them. Show the workflow's explanation when it is available.
    if needs_confirmation(command) or str(zapier_output.get("approval_required", "no")).lower() in {"yes", "true", "required"}:
        workflow_reply = str(zapier_output.get("response") or zapier_output.get("plan") or "").strip()
        reply = workflow_reply or (
            "This command needs your explicit approval before any external action. "
            "It has been forwarded for safe classification; nothing has been sent, "
            "deleted, purchased, published, or changed."
        )
        reply += "\n\nApproval is required before any external action. Nothing was executed."
        return CommandResponse(
            request_id=request_id,
            reply=reply,
            mode="guarded",
            zapier_notified=zapier_notified,
            created_at=datetime.now(timezone.utc).isoformat(),
        )

    # When Zapier returns its completed workflow output, surface the AI's own
    # response rather than the generic Catch Hook acknowledgement.
    workflow_reply = str(zapier_output.get("response") or "").strip()
    if zapier_notified and workflow_reply:
        plan = str(zapier_output.get("plan") or "").strip()
        intent = str(zapier_output.get("intent") or "").strip()
        reply = workflow_reply
        if plan and plan.lower() not in workflow_reply.lower():
            reply += f"\n\nPlan: {plan}"
        if intent:
            reply += f"\n\nIntent: {intent}"
        return CommandResponse(
            request_id=request_id,
            reply=reply,
            mode="zapier_ai",
            zapier_notified=True,
            created_at=datetime.now(timezone.utc).isoformat(),
        )

    # A Catch Hook acknowledgement confirms delivery, not completion. Wait for
    # the authenticated callback instead of falling through to the LLM provider.
    if zapier_notified:
        return CommandResponse(
            request_id=request_id,
            reply="Working on it...",
            mode="zapier_pending",
            zapier_notified=True,
            created_at=datetime.now(timezone.utc).isoformat(),
        )

    try:
        model_reply = await ask_model(command)
    except httpx.HTTPStatusError as exc:
        logger.error("AI provider request failed; status_code=%s", exc.response.status_code)
        model_reply = None
    except httpx.HTTPError as exc:
        status_code = getattr(getattr(exc, "response", None), "status_code", None)
        logger.error("AI provider connection failed; status_code=%s; error_type=%s", status_code, type(exc).__name__)
        model_reply = None
    except (KeyError, IndexError, TypeError) as exc:
        logger.error("AI provider returned an unexpected response; error_type=%s", type(exc).__name__)
        model_reply = None
    except Exception as exc:
        logger.error("AI provider failed unexpectedly; error_type=%s", type(exc).__name__)
        model_reply = None

    if model_reply:
        reply, mode = model_reply, "live"
    else:
        reply = (
            "I'm having trouble reaching the AI service right now. Your request was received, "
            "but I couldn't generate a live response. Please check the AI provider configuration "
            "or try again shortly."
        )
        mode = "demo"

    return CommandResponse(
        request_id=request_id,
        reply=reply,
        mode=mode,
        zapier_notified=zapier_notified,
        created_at=datetime.now(timezone.utc).isoformat(),
    )


@app.post("/api/zapier-callback")
async def zapier_callback(payload: dict, authorization: Optional[str] = Header(default=None)):
    supplied = (authorization or "").removeprefix("Bearer ").strip() or str(payload.get("callback_token", ""))
    if not CALLBACK_TOKEN or not hmac.compare_digest(supplied, CALLBACK_TOKEN):
        raise HTTPException(status_code=401, detail="Invalid callback authorization")
    request_id = str(payload.get("request_id", "")).strip()
    response = str(payload.get("response", "")).strip()
    if not request_id or not response:
        raise HTTPException(status_code=400, detail="request_id and response are required")
    cleanup_pending_results()
    PENDING_RESULTS[request_id] = {"status": "completed", "reply": response, "mode": "zapier_ai", "intent": payload.get("intent", ""), "plan": payload.get("plan", ""), "approval_required": payload.get("approval_required", "no"), "created_at": datetime.now(timezone.utc).isoformat()}
    return {"received": True, "request_id": request_id}

@app.get("/api/command-result/{request_id}")
async def command_result(request_id: str):
    cleanup_pending_results()
    result = PENDING_RESULTS.get(request_id)
    if not result:
        return {"status": "not_found"}
    if result.get("status") == "completed":
        return {
            "status": "completed",
            "reply": result.get("reply", ""),
            "mode": result.get("mode", "zapier_ai"),
            "intent": result.get("intent", ""),
            "plan": result.get("plan", ""),
        }
    return {"status": "pending"}
