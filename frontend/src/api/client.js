export const API_ENDPOINTS = {
  HEALTH: "/api/health",
  DOCUMENTS: "/api/documents",
  DOCUMENT: (id) => `/api/documents/${encodeURIComponent(id)}`,
  STATUS: (id) => `/api/documents/${encodeURIComponent(id)}/status`,
  PAGE: (id, pageNumber) =>
    `/api/documents/${encodeURIComponent(id)}/pages/${encodeURIComponent(pageNumber)}`,
  EXTRACTION: (id) => `/api/documents/${encodeURIComponent(id)}/extraction`,
  MESSAGES: (id) => `/api/documents/${encodeURIComponent(id)}/messages`,
  CHAT: "/api/chat",
};

export class ApiError extends Error {
  constructor(message, status, detail = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail ?? message;
  }
}

function extractDetail(payload, fallback) {
  if (!payload || typeof payload !== "object") {
    return fallback;
  }
  if (typeof payload.detail === "string" && payload.detail.trim()) {
    return payload.detail;
  }
  if (Array.isArray(payload.detail) && payload.detail.length > 0) {
    const first = payload.detail[0];
    if (typeof first?.msg === "string") {
      return first.msg;
    }
  }
  if (typeof payload.message === "string" && payload.message.trim()) {
    return payload.message;
  }
  return fallback;
}

async function request(url, options = {}) {
  let response;
  try {
    response = await fetch(url, options);
  } catch (err) {
    if (err?.name === "AbortError") {
      throw err;
    }
    throw new ApiError(
      "Could not reach the backend server. Ensure FastAPI is running.",
      0
    );
  }

  const rawText = await response.text();
  let parsed = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const fallback = `Request failed (${response.status} ${response.statusText || ""})`.trim();
    const detail = extractDetail(parsed, rawText || fallback);
    throw new ApiError(`${detail} (HTTP ${response.status})`, response.status, detail);
  }

  return parsed;
}

export function health(options = {}) {
  return request(API_ENDPOINTS.HEALTH, options);
}

export function uploadDocument(file, options = {}) {
  const formData = new FormData();
  formData.append("file", file);
  return request(API_ENDPOINTS.DOCUMENTS, {
    method: "POST",
    body: formData,
    signal: options.signal,
  });
}

export function listDocuments(options = {}) {
  return request(API_ENDPOINTS.DOCUMENTS, options);
}

export function getDocument(id, options = {}) {
  return request(API_ENDPOINTS.DOCUMENT(id), options);
}

export function getStatus(id, options = {}) {
  return request(API_ENDPOINTS.STATUS(id), options);
}

export function getPage(id, pageNumber, options = {}) {
  return request(API_ENDPOINTS.PAGE(id, pageNumber), options);
}

export function getExtraction(id, options = {}) {
  return request(API_ENDPOINTS.EXTRACTION(id), options);
}

export function getMessages(id, options = {}) {
  return request(API_ENDPOINTS.MESSAGES(id), options);
}

export function sendQuestion({ document_id, question, page_number }, options = {}) {
  const payload = { document_id, question };
  if (page_number !== null && page_number !== undefined) {
    payload.page_number = page_number;
  }
  return request(API_ENDPOINTS.CHAT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}
