"""Vision Language Model answering service with configurable providers (Phase 5)."""

import base64
import json
import logging
from pathlib import Path
import re
import time
from typing import Any, Dict, List, Optional

import httpx

from app.config import Settings, get_settings

logger = logging.getLogger(__name__)

STRICT_GROUNDING_PROMPT = (
    "Answer only from the provided drawing and evidence. "
    "Cite which labels or detections support the answer. "
    "If unclear or missing, say you are not sure."
)

SYSTEM_PROMPT = (
    f"{STRICT_GROUNDING_PROMPT}\n\n"
    "Respond strictly as a JSON object with this schema:\n"
    "{\n"
    '  "answer": "Clear, concise answer grounded strictly in the drawing and evidence.",\n'
    '  "is_uncertain": false,\n'
    '  "cited_evidence_ids": ["DET-1", "OCR-1", "ASSOC-1"]\n'
    "}\n"
    "Rules:\n"
    "- Inspect both the attached drawing image and the retrieved DET/OCR/ASSOC evidence.\n"
    "- Only cite IDs in cited_evidence_ids that appear in the retrieved evidence list; if answering from clearly legible labels in the image when retrieved evidence is empty, state the visible label directly in the answer.\n"
    "- Set is_uncertain=true if the information is missing, illegible, or ambiguous.\n"
    "- Never invent component IDs, dimensions, or detections."
)

_UNCERTAINTY_PHRASES = (
    "not sure",
    "unsure",
    "unclear",
    "cannot determine",
    "can't determine",
    "unable to determine",
    "missing",
    "not visible",
    "not shown",
    "no evidence",
    "cannot verify",
    "insufficient",
)


class VlmNotConfiguredError(RuntimeError):
    """Raised when VLM API key or provider configuration is missing."""


class VlmServiceError(RuntimeError):
    """Raised when the configured VLM provider returns an error."""


def _post_with_retry(
    url: str,
    *,
    headers: Optional[Dict[str, str]] = None,
    params: Optional[Dict[str, str]] = None,
    json_payload: Dict[str, Any],
    max_retries: int = 2,
) -> httpx.Response:
    """POST JSON to a VLM endpoint with short backoff on transient 429/503/504 errors."""
    retry_statuses = {429, 503, 504}
    last_resp: Optional[httpx.Response] = None
    with httpx.Client(timeout=60.0) as client:
        for attempt in range(max_retries + 1):
            resp = client.post(url, headers=headers, params=params, json=json_payload)
            last_resp = resp
            if resp.status_code not in retry_statuses or attempt == max_retries:
                return resp
            delay = 1.5 * (attempt + 1)
            logger.warning(
                "VLM endpoint returned HTTP %d; retrying in %.1fs (attempt %d/%d)",
                resp.status_code,
                delay,
                attempt + 1,
                max_retries,
            )
            time.sleep(delay)
    assert last_resp is not None
    return last_resp


def _encode_image_base64(image_path: str) -> str:
    """Read a PNG/JPG page image and encode it as base64."""
    path = Path(image_path)
    if not path.is_file():
        raise FileNotFoundError(f"Page image not found at {image_path}")
    return base64.b64encode(path.read_bytes()).decode("ascii")


def _parse_vlm_json(raw_text: str) -> Dict[str, Any]:
    """Parse JSON from VLM output, stripping markdown code fences if present."""
    cleaned = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", cleaned, flags=re.DOTALL)
    if fence_match:
        cleaned = fence_match.group(1)
    else:
        brace_match = re.search(r"(\{.*\})", cleaned, flags=re.DOTALL)
        if brace_match:
            cleaned = brace_match.group(1)

    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict) and "answer" in parsed:
            return parsed
    except Exception:
        pass

    return {
        "answer": raw_text.strip(),
        "is_uncertain": any(p in raw_text.lower() for p in _UNCERTAINTY_PHRASES),
        "cited_evidence_ids": [],
    }


def _resolve_citations(
    cited_ids: List[str],
    evidence_catalog: Dict[str, Dict[str, Any]],
    fallback_answer: str,
) -> tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    Resolve VLM-cited IDs (`DET-1`, `OCR-2`, `ASSOC-1`) into verified
    evidence items and bounding boxes from PostgreSQL.
    """
    evidence_items: List[Dict[str, Any]] = []
    highlight_boxes: List[Dict[str, Any]] = []
    seen_evidence: set[str] = set()
    seen_boxes: set[tuple] = set()

    expanded_ids: List[str] = []
    for raw_id in cited_ids or []:
        cid = str(raw_id).strip().upper()
        if cid in evidence_catalog:
            expanded_ids.append(cid)
            linked = evidence_catalog[cid].get("linked_refs") or []
            for lref in linked:
                if lref in evidence_catalog:
                    expanded_ids.append(lref)

    # Fallback: scan answer text for explicit [DET-1] / OCR-1 references if JSON omitted them
    if not expanded_ids:
        for ref_id in evidence_catalog:
            if ref_id in fallback_answer.upper():
                expanded_ids.append(ref_id)

    for ref_id in expanded_ids:
        if ref_id in seen_evidence:
            continue
        seen_evidence.add(ref_id)
        item = evidence_catalog[ref_id]
        bbox = item.get("bbox")
        evidence_items.append(
            {
                "kind": item["kind"],
                "id": item.get("id"),
                "page_number": item["page_number"],
                "label": f"{ref_id}: {item['label']}",
                "confidence": item.get("confidence"),
                "bbox": bbox,
            }
        )
        if bbox and item["kind"] in ("detection", "ocr"):
            box_key = (
                item["page_number"],
                item["kind"],
                bbox["x1"],
                bbox["y1"],
                bbox["x2"],
                bbox["y2"],
            )
            if box_key not in seen_boxes:
                seen_boxes.add(box_key)
                highlight_boxes.append(
                    {
                        "page_number": item["page_number"],
                        "kind": item["kind"],
                        "label": item["label"],
                        "bbox": bbox,
                    }
                )

    return evidence_items, highlight_boxes


def _call_openai_compatible(
    settings: Settings,
    user_prompt: str,
    image_b64: str,
) -> str:
    """Call OpenAI or any OpenAI-compatible Chat Completions vision endpoint."""
    base_url = (settings.vlm_base_url or "https://api.openai.com/v1").rstrip("/")
    url = f"{base_url}/chat/completions"
    headers = {
        "Authorization": f"Bearer {settings.vlm_api_key}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": settings.vlm_model or "gpt-4o-mini",
        "temperature": 0.1,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": user_prompt},
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:image/png;base64,{image_b64}"},
                    },
                ],
            },
        ],
    }

    resp = _post_with_retry(url, headers=headers, json_payload=payload)
    if resp.status_code >= 400:
        raise VlmServiceError(f"OpenAI/VLM API error ({resp.status_code}): {resp.text}")

    data = resp.json()
    try:
        return str(data["choices"][0]["message"]["content"])
    except (KeyError, IndexError, TypeError) as exc:
        raise VlmServiceError(f"Unexpected VLM response format: {data}") from exc


def _call_gemini(
    settings: Settings,
    user_prompt: str,
    image_b64: str,
) -> str:
    """Call Google Gemini generateContent REST API with image + evidence."""
    model = settings.vlm_model or "gemini-3.5-flash-lite"
    base_url = (
        settings.vlm_base_url or "https://generativelanguage.googleapis.com/v1beta"
    ).rstrip("/")
    url = f"{base_url}/models/{model}:generateContent"
    params = {"key": settings.vlm_api_key}
    payload = {
        "systemInstruction": {"parts": [{"text": SYSTEM_PROMPT}]},
        "contents": [
            {
                "role": "user",
                "parts": [
                    {"text": user_prompt},
                    {"inlineData": {"mimeType": "image/png", "data": image_b64}},
                ],
            }
        ],
        "generationConfig": {"temperature": 0.1},
    }

    resp = _post_with_retry(url, params=params, json_payload=payload)
    if resp.status_code >= 400:
        raise VlmServiceError(f"Gemini API error ({resp.status_code}): {resp.text}")

    data = resp.json()
    try:
        parts = data["candidates"][0]["content"]["parts"]
        return "".join(str(p.get("text", "")) for p in parts)
    except (KeyError, IndexError, TypeError) as exc:
        raise VlmServiceError(f"Unexpected Gemini response format: {data}") from exc


def _call_anthropic(
    settings: Settings,
    user_prompt: str,
    image_b64: str,
) -> str:
    """Call Anthropic Messages API with vision input."""
    base_url = (settings.vlm_base_url or "https://api.anthropic.com").rstrip("/")
    url = f"{base_url}/v1/messages"
    headers = {
        "x-api-key": settings.vlm_api_key,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
    }
    payload = {
        "model": settings.vlm_model or "claude-3-5-sonnet-latest",
        "max_tokens": 1024,
        "temperature": 0.1,
        "system": SYSTEM_PROMPT,
        "messages": [
            {
                "role": "user",
                "content": [
                    {
                        "type": "image",
                        "source": {
                            "type": "base64",
                            "media_type": "image/png",
                            "data": image_b64,
                        },
                    },
                    {"type": "text", "text": user_prompt},
                ],
            }
        ],
    }

    resp = _post_with_retry(url, headers=headers, json_payload=payload)
    if resp.status_code >= 400:
        raise VlmServiceError(f"Anthropic API error ({resp.status_code}): {resp.text}")

    data = resp.json()
    try:
        blocks = data["content"]
        return "".join(
            str(b.get("text", "")) for b in blocks if b.get("type") == "text"
        )
    except (KeyError, TypeError) as exc:
        raise VlmServiceError(f"Unexpected Anthropic response format: {data}") from exc


def answer_with_vlm(
    question: str,
    page_image_path: str,
    evidence_context: Dict[str, Any],
    settings: Optional[Settings] = None,
) -> Dict[str, Any]:
    """
    Send the question, drawing page image, and retrieved evidence to the configured
    VLM provider and return a grounded answer, verified evidence, and highlight boxes.
    """
    cfg = settings or get_settings()
    provider = cfg.vlm_provider.strip().lower()
    api_key = cfg.vlm_api_key.strip()

    if not api_key or "your-vlm" in api_key:
        raise VlmNotConfiguredError(
            "VLM_API_KEY is not configured in .env. Set VLM_PROVIDER, VLM_API_KEY, and VLM_MODEL."
        )

    image_b64 = _encode_image_base64(page_image_path)
    user_prompt = (
        f"Question: {question}\n\n"
        f"Retrieved Drawing Evidence:\n{evidence_context['evidence_text']}"
    )

    if provider in ("openai", "openai_compatible"):
        raw_output = _call_openai_compatible(cfg, user_prompt, image_b64)
    elif provider == "gemini":
        raw_output = _call_gemini(cfg, user_prompt, image_b64)
    elif provider == "anthropic":
        raw_output = _call_anthropic(cfg, user_prompt, image_b64)
    else:
        raise VlmServiceError(
            f"Unsupported VLM_PROVIDER '{cfg.vlm_provider}'. "
            "Supported: openai, openai_compatible, gemini, anthropic."
        )

    parsed = _parse_vlm_json(raw_output)
    answer_text = str(parsed.get("answer") or "").strip()
    if not answer_text:
        answer_text = "I am not sure based on the available drawing evidence."

    cited_ids = parsed.get("cited_evidence_ids") or []
    if not isinstance(cited_ids, list):
        cited_ids = []

    evidence_items, highlight_boxes = _resolve_citations(
        cited_ids=[str(c) for c in cited_ids],
        evidence_catalog=evidence_context.get("evidence_catalog", {}),
        fallback_answer=answer_text,
    )

    is_uncertain = bool(parsed.get("is_uncertain", False)) or any(
        phrase in answer_text.lower() for phrase in _UNCERTAINTY_PHRASES
    )

    logger.info(
        "VLM (%s/%s) answered question (uncertain=%s, citations=%d)",
        provider,
        cfg.vlm_model,
        is_uncertain,
        len(evidence_items),
    )

    return {
        "answer": answer_text,
        "is_uncertain": is_uncertain,
        "evidence": evidence_items,
        "highlight_boxes": highlight_boxes,
    }
