import type { AgreementDraft } from "@stellar-trust/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Send, X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { AI_COMPANY, type AiProvider, api, type AppConfig } from "./api.ts";
import { Button, cx, inputClass, Notice, useRefresh } from "./ui.tsx";

interface Message { role: "user" | "assistant"; content: string; draft?: AgreementDraft; actions?: string[]; by?: AiProvider }
const IDEAS = ["Draft a supplier agreement worth 2,000 XLM: 500 when the order is confirmed, 700 after production, 800 after delivery.", "What is waiting on me?", "How much can my agents still spend?"];

export function Assistant({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const refresh = useRefresh();
  const cfg = useQuery({ queryKey: ["config"], queryFn: () => api<AppConfig>("/config"), staleTime: Infinity });
  const ai = cfg.data?.ai;
  const [log, setLog] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const m = useMutation({
    mutationFn: (messages: Message[]) => api<{ reply: string; draft?: AgreementDraft; actions: string[]; by: AiProvider }>("/ai/chat", { messages: messages.slice(-21).map(({ role, content }) => ({ role, content })) }),
    onSuccess: (r) => {
      setLog((l) => [...l, { role: "assistant", content: r.reply || "Done.", draft: r.draft, actions: r.actions, by: r.by }]);
      if (r.actions.length) void refresh();
    },
  });
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [log, m.isPending, open]);
  function ask(content: string) {
    if (!content.trim() || m.isPending) return;
    // After a failure the last message is still yours, so it is replaced.
    const next: Message[] = [...(log.at(-1)?.role === "user" ? log.slice(0, -1) : log), { role: "user", content }];
    setLog(next);
    setText("");
    m.mutate(next);
  }
  if (!open) return null;
  return (
    <aside aria-label="Stellar Trust AI" className="fixed inset-y-0 right-0 z-30 flex w-full max-w-md flex-col border-l border-line bg-surface shadow-2xl">
      <header className="flex items-center justify-between border-b border-line px-5 pb-4 pt-[calc(1rem+env(safe-area-inset-top))]">
        <div><h2 className="font-semibold">Stellar Trust AI</h2><p className="text-xs text-muted">Can draft, read and ask. Only you can approve or sign.</p></div>
        <button type="button" aria-label="Close" onClick={onClose} className="rounded p-2 text-muted hover:text-ink"><X className="size-5" /></button>
      </header>
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5 text-[15px]" aria-live="polite">
        {ai && !log.length && <p className="text-sm text-muted">{ai.provider === "rules" ? "No AI is connected, so these are built-in answers from your own records." : `Your messages, and the records needed to answer them, go to ${AI_COMPANY[ai.provider]}. Don't enter anything confidential.`}</p>}
        {!log.length && IDEAS.map((i) => <button key={i} type="button" onClick={() => ask(i)} className="block w-full rounded-md border border-line p-3 text-left text-sm hover:bg-canvas">{i}</button>)}
        {log.map((x, i) => (
          <div key={i} className={cx("whitespace-pre-wrap break-words", x.role === "user" && "ml-8 rounded-lg bg-canvas px-4 py-2.5")}>
            {x.content}
            {x.by === "rules" && ai && ai.provider !== "rules" && <p className="mt-2 text-xs text-muted">Built-in answer. {AI_COMPANY[ai.provider]} is not available right now.</p>}
            {!!x.actions?.length && <p className="mt-2 text-xs text-muted">{x.actions.join(". ")}.</p>}
            {x.draft && <Button variant="secondary" className="mt-3" onClick={() => { onClose(); nav("/agreements/new", { state: { draft: x.draft } }); }}>Review draft</Button>}
          </div>
        ))}
        {m.isPending && <p className="text-muted">Working…</p>}
        {m.error && <Notice tone="bad">{m.error.message}</Notice>}
        <div ref={end} />
      </div>
      <form className="flex gap-2 border-t border-line p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]" onSubmit={(e: FormEvent) => { e.preventDefault(); ask(text); }}>
        <input aria-label="Message" className={inputClass} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about an agreement or agent" />
        <Button type="submit" aria-label="Send" disabled={!text.trim() || m.isPending}><Send className="size-4" /></Button>
      </form>
    </aside>
  );
}
