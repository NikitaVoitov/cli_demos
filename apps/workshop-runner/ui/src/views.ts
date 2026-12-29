import type { Shown } from "../../shared/types";

/** The step card stays in the chat next to the guide, so each kind has its own newest view. */
export type Kind = "guide" | "card";
type Announcement = Pick<Shown, "workshop" | "openedAt"> & { id: string; kind: Kind; ask: boolean };

export interface Standing {
  /** A newer view of the same kind is open. */
  superseded: boolean;
  /** A newer view of any kind is open, and that one tells Claude what the visitor sees. */
  quiet: boolean;
}

/**
 * The chat keeps every view it has opened, and each one is alive. They find each other on a shared channel, and only the
 * newest stays active: https://claude.com/docs/connectors/building/mcp-apps/instance-supersession
 */
export function joinViews(kind: Kind, own: { workshop: string; openedAt: number }, changed: (standing: Standing) => void) {
  const id = Math.random().toString(36).slice(2);
  const others = new Map<string, Announcement>();
  const channel = new BroadcastChannel("workshop-views");
  const announce = (ask: boolean) => channel.postMessage({ id, kind, ask, workshop: own.workshop, openedAt: own.openedAt } satisfies Announcement);
  const update = () => {
    const newer = [...others.values()].filter((view) => view.openedAt > own.openedAt);
    changed({ superseded: newer.some((view) => view.kind === kind), quiet: newer.length > 0 });
  };
  channel.onmessage = ({ data }: MessageEvent<Announcement>) => {
    if (data.workshop !== own.workshop) return;
    others.set(data.id, data);
    if (data.ask) announce(false);
    update();
  };
  announce(true);
  return {
    /** Makes this view the newest one, when the visitor chooses to go on in it. */
    takeOver() {
      own.openedAt = Math.max(own.openedAt, ...[...others.values()].map((view) => view.openedAt)) + 1;
      announce(true);
      update();
    },
  };
}
