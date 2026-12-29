import { useState } from "react";
import { Minimize2, Send, X } from "lucide-react";

/** What went wrong with the visitor's last click. */
export function Notice({ text, close }: { text: string; close: () => void }) {
  return (
    <div className="notice stack">
      <div className="row">
        <span>{text}</span>
        <button aria-label="Close message" onClick={close}>
          <X />
        </button>
      </div>
    </div>
  );
}

/** Prototype only: stands in for the chat that a prompt is sent to. */
export function ChatPreview({
  draft,
  answer,
  close,
  viewCard,
}: {
  draft: string;
  answer?: string;
  close: () => void;
  viewCard?: () => void;
}) {
  const [text, setText] = useState(draft);
  const [sent, setSent] = useState(false);
  return (
    <div className="notice stack">
      <div className="row">
        <strong>Claude chat · Preview</strong>
        <button aria-label="Close chat" onClick={close}>
          <X />
        </button>
      </div>
      {sent ? (
        <>
          <p>{text}</p>
          <strong>Claude</strong>
          <p>{answer}</p>
          {viewCard && (
            <button className="hollow" onClick={viewCard}>
              <Minimize2 />
              View step card
            </button>
          )}
        </>
      ) : (
        <>
          <textarea
            aria-label="Chat draft"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button className="solid" disabled={!text.trim()} onClick={() => setSent(true)}>
            Send to Claude <Send />
          </button>
        </>
      )}
    </div>
  );
}
