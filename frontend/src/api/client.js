const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, "") || "http://localhost:8000";

function parseErrorMessage(rawText, fallback) {
  try {
    const parsed = JSON.parse(rawText);
    if (typeof parsed?.detail === "string") {
      return parsed.detail;
    }
    if (Array.isArray(parsed?.detail) && parsed.detail[0]?.msg) {
      return parsed.detail[0].msg;
    }
  } catch {
    // Ignore non-JSON bodies
  }
  return fallback;
}

export async function getHealth({ signal } = {}) {
  const response = await fetch(`${API_BASE_URL}/api/health`, { signal });
  if (!response.ok) {
    throw new Error("Backend health check failed");
  }
  return response.json();
}

export function uploadDocument(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE_URL}/api/documents`);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && typeof onProgress === "function") {
        const pct = Math.round((event.loaded / event.total) * 100);
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new Error("Invalid JSON response from server."));
        }
      } else {
        reject(
          new Error(
            parseErrorMessage(
              xhr.responseText,
              `Upload failed with status ${xhr.status}.`
            )
          )
        );
      }
    };

    xhr.onerror = () => {
      reject(
        new Error(
          "Could not reach the FastAPI backend. Ensure it is running on port 8000."
        )
      );
    };

    const formData = new FormData();
    formData.append("file", file);
    xhr.send(formData);
  });
}

export async function getDocumentStatus(documentId, { signal } = {}) {
  const response = await fetch(
    `${API_BASE_URL}/api/documents/${documentId}/status`,
    { signal }
  );
  const text = await response.text();
  if (!response.ok) {
    throw new Error(parseErrorMessage(text, "Failed to fetch document status."));
  }
  return JSON.parse(text);
}

export async function listDocuments({ signal } = {}) {
  const response = await fetch(`${API_BASE_URL}/api/documents`, { signal });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(parseErrorMessage(text, "Failed to load documents."));
  }
  return JSON.parse(text);
}

export async function getDocumentPage(documentId, pageNumber, { signal } = {}) {
  const response = await fetch(
    `${API_BASE_URL}/api/documents/${documentId}/pages/${pageNumber}`,
    { signal }
  );
  const text = await response.text();
  if (!response.ok) {
    throw new Error(parseErrorMessage(text, "Failed to load page metadata."));
  }
  return JSON.parse(text);
}

export function getPageImageUrl(documentId, pageNumber, variant = "raw") {
  return `${API_BASE_URL}/api/documents/${documentId}/pages/${pageNumber}/image?variant=${encodeURIComponent(
    variant
  )}`;
}

export async function getDocumentExtraction(documentId, { signal } = {}) {
  const response = await fetch(
    `${API_BASE_URL}/api/documents/${documentId}/extraction`,
    { signal }
  );
  const text = await response.text();
  if (!response.ok) {
    throw new Error(parseErrorMessage(text, "Failed to load extraction results."));
  }
  return JSON.parse(text);
}

export async function reprocessDocument(documentId) {
  const response = await fetch(
    `${API_BASE_URL}/api/documents/${documentId}/reprocess`,
    { method: "POST" }
  );
  const text = await response.text();
  if (!response.ok) {
    throw new Error(parseErrorMessage(text, "Failed to start reprocessing."));
  }
  return JSON.parse(text);
}

export async function getDocumentMessages(documentId, { signal } = {}) {
  const response = await fetch(
    `${API_BASE_URL}/api/documents/${documentId}/messages`,
    { signal }
  );
  const text = await response.text();
  if (!response.ok) {
    throw new Error(parseErrorMessage(text, "Failed to load chat history."));
  }
  return JSON.parse(text);
}

export async function sendChatQuestion(
  documentId,
  question,
  pageNumber = null,
  { signal } = {}
) {
  const body = { document_id: documentId, question };
  if (pageNumber !== null) {
    body.page_number = pageNumber;
  }
  const response = await fetch(`${API_BASE_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const text = await response.text();
  if (!response.ok) {
    const error = new Error(parseErrorMessage(text, "Failed to get an answer."));
    error.status = response.status;
    throw error;
  }
  return JSON.parse(text);
}

