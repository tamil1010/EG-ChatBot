import UploadCard from "./UploadCard";
import DocumentList from "./DocumentList";

export default function Sidebar({
  documents,
  selectedDocumentId,
  loadingDocs,
  docsError,
  onUploaded,
  onSelectDocument,
  onRetryList,
  fileInputRef,
}) {
  return (
    <aside className="flex h-full w-full flex-col gap-4 lg:w-72 lg:shrink-0">
      <UploadCard onUploaded={onUploaded} fileInputRef={fileInputRef} />
      <DocumentList
        documents={documents}
        selectedDocumentId={selectedDocumentId}
        loading={loadingDocs}
        error={docsError}
        onSelect={onSelectDocument}
        onRetry={onRetryList}
      />
    </aside>
  );
}
