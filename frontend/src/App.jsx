import { useEffect, useState } from "react";
import { getHealth } from "./api/client";
import Navbar from "./components/Navbar";
import UploadScreen from "./components/UploadScreen";
import ChatScreen from "./components/ChatScreen";
import HistoryScreen from "./components/HistoryScreen";

export default function App() {
  const [activeTab, setActiveTab] = useState("upload");
  const [selectedDocument, setSelectedDocument] = useState(null);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const [health, setHealth] = useState(null);

  useEffect(() => {
    getHealth()
      .then(setHealth)
      .catch(() => setHealth({ status: "offline" }));
  }, []);

  function handleDocumentUploaded(doc) {
    setSelectedDocument(doc);
    setHistoryRefreshKey((k) => k + 1);
  }

  function handleOpenChat(doc) {
    setSelectedDocument(doc);
    setActiveTab("chat");
  }

  return (
    <div className="min-h-screen bg-surface text-navy">
      <Navbar activeTab={activeTab} onSelectTab={setActiveTab} health={health} />

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {activeTab === "upload" && (
          <UploadScreen
            onDocumentUploaded={handleDocumentUploaded}
            onOpenChat={handleOpenChat}
          />
        )}
        {activeTab === "chat" && (
          <ChatScreen
            selectedDocument={selectedDocument}
            onDocumentUpdated={handleDocumentUploaded}
            onGoToUpload={() => setActiveTab("upload")}
          />
        )}
        {activeTab === "history" && (
          <HistoryScreen
            refreshSignal={historyRefreshKey}
            onSelectDocument={handleOpenChat}
          />
        )}
      </main>
    </div>
  );
}

