"""Authenticated, bounded relay for chat completions and streamed tutoring."""
import os
import time
from collections import deque
import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from auth import get_current_user

router = APIRouter(prefix="/api/ai")
recent = {}
models = {"openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b",
          "meta-llama/llama-4-scout-17b-16e-instruct",
          os.getenv("VITE_GROQ_MODEL", "openai/gpt-oss-120b")}


@router.post("/chat")
async def chat(request: Request, user=Depends(get_current_user)):
    key = os.getenv("GROQ_API_KEY")
    if not key:
        raise HTTPException(503, "AI is not configured on the server.")
    now = time.monotonic()
    for uid, queue in list(recent.items()):
        if queue[-1] <= now - 60:
            del recent[uid]
    queue = recent.setdefault(user.id, deque())
    while queue and queue[0] <= now - 60:
        queue.popleft()
    if len(queue) >= 20:
        raise HTTPException(429, "Try again in a minute.")
    queue.append(now)
    body = bytearray()
    async for part in request.stream():
        body.extend(part)
        if len(body) > 12 * 1024 * 1024:
            raise HTTPException(413, "Upload a smaller image or document.")
    import json
    try:
        data = json.loads(body)
        if not isinstance(data, dict) or data.get("model") not in models:
            raise ValueError
        messages = data.get("messages")
        if not isinstance(messages, list) or not messages:
            raise ValueError
        for msg in messages:
            content = msg["content"]
            if isinstance(content, str):
                continue
            if not isinstance(content, list):
                raise ValueError
            for item in content:
                if item["type"] == "image_url" and item["image_url"]["url"].startswith("data:image/"):
                    continue
                if item["type"] != "text":
                    raise ValueError
    except (KeyError, TypeError, ValueError, AttributeError):
        raise HTTPException(400, "Invalid chat request.")
    payload = {k: data[k] for k in ("model", "messages", "temperature", "response_format", "stream") if k in data}
    payload["max_completion_tokens"] = 12288
    client = httpx.AsyncClient(timeout=httpx.Timeout(100, connect=10))
    try:
        req = client.build_request("POST", "https://api.groq.com/openai/v1/chat/completions",
                                   headers={"Authorization": "Bearer " + key}, json=payload)
        upstream = await client.send(req, stream=True)
    except httpx.HTTPError:
        await client.aclose()
        raise HTTPException(502, "AI provider unreachable. Try again shortly.")

    async def chunks():
        try:
            async for chunk in upstream.aiter_bytes():
                yield chunk
        finally:
            await upstream.aclose()
            await client.aclose()

    if upstream.status_code in (401, 403):
        await upstream.aclose()
        await client.aclose()
        raise HTTPException(503, "AI provider configuration needs attention.")
    return StreamingResponse(chunks(), status_code=upstream.status_code,
                             headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
                             media_type=upstream.headers.get("content-type", "application/json"))
