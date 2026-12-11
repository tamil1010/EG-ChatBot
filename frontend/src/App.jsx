import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, FolderOpen, MessageSquareText } from "lucide-react";
import { getHealth, listDocuments } from "./api/client";
import ChatPanel from "./components/ChatPanel";
import DrawingViewer from "./components/DrawingViewer";
import Sidebar from "./components/Sidebar";
import TopBar from "./components/TopBar";
import { useChat } from "./hooks/useChat";
import { useDocumentPolling } from "./hooks/useDocumentPolling";

const MOBILE_TABS = [
  { id: "documents", label: "Documents", icon: FolderOpen },
  { id: "drawing", label: "Drawing", icon: FileText },
  { id: "chat", label: "Chat", icon: MessageSquareText },
];

export default function App() {
  const [healthState, setHealthState] = useState({ status: "checking" });
  const [documents, setDocuments] = useState([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [docsError, setDocsError] = useState("");

  const [selectedDocument, setSelectedDocument] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [highlights, setHighlights] = useState([]);
  const [mobileTab, setMobileTab] = useState("documents");

  const fileInputRef = useRef(null);

  // Check backend health on mount (and every 30s)
  useEffect(() => {
    let cancelled = false;
    let controller = null;

    async function checkHealth() {
      controller?.abort();
      controller = new AbortController();
      try {
        const res = await getHealth({ signal: controller.signal });
        if (!cancelled) {
          setHealthState(res?.status === "ok" ? res : { status: "error" });
        }
      } catch (err) {
        if (!cancelled && err?.name !== "AbortError") {
          setHealthState({ status: "unreachable" });
        }
      }
    }

    checkHealth();
    const timer = setInterval(checkHealth, 30000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      controller?.abort();
    };
  }, []);

  // Load initial document list (newest first)
  const fetchDocuments = useCallback(() => {
    const controller = new AbortController();
    setLoadingDocs(true);
    setDocsError("");

    listDocuments({ signal: controller.signal })
      .then((res) => {
        setDocuments(res?.documents || []);
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          setDocsError(err?.detail || err?.message || "Failed to load drawings.");
        }
      })
      .finally(() => {
        setLoadingDocs(false);
      });

    return () => controller.abort();
  }, []);

  useEffect(() => {
    const cancel = fetchDocuments();
    return cancel;
  }, [fetchDocuments]);

  const handleStatusUpdate = useCallback((statusData) => {
    setSelectedDocument((prev) =>
      prev && prev.id === statusData.id ? { ...prev, ...statusData } : prev
    );
    setDocuments((prev) =>
      prev.map((doc) => (doc.id === statusData.id ? { ...doc, ...statusData } : doc))
    );
  }, []);

  useDocumentPolling(
    selectedDocument?.id,
    selectedDocument?.status,
    handleStatusUpdate
  );

  const handleAnswerHighlights = useCallback((boxes) => {
    setHighlights(boxes || []);
    if (boxes?.length > 0 && boxes[0].page_number) {
      setCurrentPage(boxes[0].page_number);
    }
  }, []);

  const chat = useChat(selectedDocument?.id, handleAnswerHighlights);

  const handleUploaded = useCallback((createdDoc) => {
    setDocuments((prev) => [
      createdDoc,
      ...prev.filter((item) => item.id !== createdDoc.id),
    ]);
    setSelectedDocument(createdDoc);
    setCurrentPage(1);
    setHighlights([]);
    setMobileTab("drawing");
  }, []);

  const handleSelectDocument = useCallback((doc) => {
    setSelectedDocument(doc);
    setCurrentPage(1);
    setHighlights([]);
    setMobileTab("drawing");
  }, []);

  const handleSelectEvidence = useCallback((evidenceItem, fallbackBoxes = []) => {
    if (evidenceItem?.page_number) {
      setCurrentPage(evidenceItem.page_number);
    }
    if (evidenceItem?.bbox) {
      setHighlights([
        {
          page_number: evidenceItem.page_number || 1,
          kind: evidenceItem.kind || "visual",
          label: evidenceItem.label,
          bbox: evidenceItem.bbox,
        },
      ]);
    } else if (fallbackBoxes.length > 0) {
      setHighlights(fallbackBoxes);
    }
    setMobileTab("drawing");
  }, []);

  const handleShowAllHighlights = useCallback((boxes) => {
    setHighlights(boxes || []);
    if (boxes?.length > 0 && boxes[0].page_number) {
      setCurrentPage(boxes[0].page_number);
    }
    setMobileTab("drawing");
  }, []);

  const handleSelectDrawerHighlight = useCallback((box) => {
    if (box?.page_number) {
      setCurrentPage(box.page_number);
    }
    setHighlights(box ? [box] : []);
  }, []);

  const handleTryAnotherFile = useCallback(() => {
    setMobileTab("documents");
    setTimeout(() => {
      fileInputRef.current?.click();
    }, 50);
  }, []);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-surface text-navy">
      <TopBar healthState={healthState} />

      {/* Mobile / Tablet tab bar */}
      <nav
        aria-label="Workspace sections"
        className="flex shrink-0 border-b border-slate-200 bg-white px-3 py-2 lg:hidden"
      >
        <div className="grid w-full grid-cols-3 gap-1.5 rounded-xl bg-surface p-1">
          {MOBILE_TABS.map(({ id, label, icon: Icon }) => {
            const active = mobileTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setMobileTab(id)}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-navy text-white shadow-sm"
                    : "text-slate-600 hover:text-navy"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* 3-column desktop workspace / tabbed mobile workspace */}
      <div className="flex min-h-0 flex-1 gap-4 overflow-hidden p-4">
        <div
          className={`${
            mobileTab === "documents" ? "flex" : "hidden"
          } min-h-0 min-w-0 w-full lg:flex lg:w-72 lg:shrink-0`}
        >
          <Sidebar
            documents={documents}
            selectedDocumentId={selectedDocument?.id}
            loadingDocs={loadingDocs}
            docsError={docsError}
            onUploaded={handleUploaded}
            onSelectDocument={handleSelectDocument}
            onRetryList={fetchDocuments}
            fileInputRef={fileInputRef}
          />
        </div>

        <div
          className={`${
            mobileTab === "drawing" ? "flex" : "hidden"
          } min-h-0 min-w-0 flex-1 overflow-hidden lg:flex`}
        >
          <DrawingViewer
            document={selectedDocument}
            currentPage={currentPage}
            onPageChange={setCurrentPage}
            highlights={highlights}
            onSelectHighlight={handleSelectDrawerHighlight}
            onClearHighlights={() => setHighlights([])}
            onTryAnotherFile={handleTryAnotherFile}
          />
        </div>

        <div
          className={`${
            mobileTab === "chat" ? "flex" : "hidden"
          } min-h-0 min-w-0 w-full lg:flex lg:w-80 xl:w-96 lg:shrink-0`}
        >
          <ChatPanel
            document={selectedDocument}
            currentPage={currentPage}
            messages={chat.messages}
            loadingHistory={chat.loadingHistory}
            sending={chat.sending}
            error={chat.error}
            canRetry={chat.canRetry}
            onAsk={chat.ask}
            onRetry={chat.retry}
            onDismissError={chat.dismissError}
            onSelectEvidence={handleSelectEvidence}
            onShowAllHighlights={handleShowAllHighlights}
          />
        </div>
      </div>
    </div>
  );
}
