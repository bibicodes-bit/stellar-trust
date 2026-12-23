import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { api, type Agreement, type Evidence } from "../api.ts";
import { Badge, Card, Empty, Notice, Page, short, when } from "../ui.tsx";

export function EvidencePage() {
  const ev = useQuery({ queryKey: ["evidence"], queryFn: () => api<Evidence[]>("/evidence") });
  const ag = useQuery({ queryKey: ["agreements"], queryFn: () => api<Agreement[]>("/agreements") });
  return (
    <Page title="Evidence" lead="Documents from sellers and reports bought by agents, each linked to a milestone. They support a decision; they do not prove delivery.">
      {ev.error && <Notice tone="bad">{ev.error.message}</Notice>}
      {ev.data && !ev.data.length && <Empty picture={2} title="No evidence yet">Sellers add documents on the agreement page once it is funded.</Empty>}
      {!!ev.data?.length && (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {ev.data.map((e) => {
              const a = ag.data?.find((x) => x.id === e.agreementId);
              return (
                <li key={e.id}>
                  <Link to={`/agreements/${e.agreementId}`} className="flex flex-wrap items-center gap-x-5 gap-y-1 px-5 py-4 text-sm hover:bg-canvas">
                    <span className="min-w-0 flex-1 basis-64">
                      <span className="block font-medium">{e.title}</span>
                      <span className="block text-muted">{a ? `${a.title}, ${a.milestones[e.milestoneIndex]?.title}` : ""}</span>
                    </span>
                    <Badge tone={e.source === "agent" ? "agent" : "neutral"}>{e.source === "agent" ? "Agent report" : "From seller"}</Badge>
                    <span className="text-muted" title={e.contentHash}>SHA-256 {short(e.contentHash, 4)}</span>
                    <span className="text-muted">{when(e.createdAt)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </Page>
  );
}
