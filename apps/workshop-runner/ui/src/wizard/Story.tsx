import {
  ArrowRight,
  BookOpen,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  MessagesSquare,
  Plug,
  PanelsTopLeft,
  UserRound,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import type { ObjectiveIcon, WorkshopManifest } from "../../../shared/types";

type Overview = WorkshopManifest["overview"];

const ICONS: Record<ObjectiveIcon, LucideIcon> = {
  mcp: Plug,
  chat: MessagesSquare,
  chart: ChartNoAxesCombined,
  dashboard: PanelsTopLeft,
};

/** What Claude says. A blank line starts a new paragraph. */
export function Claude({ children }: { children: string }) {
  return (
    <div className="narrator">
      <strong>
        <svg aria-hidden="true" viewBox="0 0 32 32" width="24" height="24">
          {Array.from({ length: 13 }, (_, i) => (
            <path
              key={i}
              transform={`rotate(${(i * 360) / 13} 16 16)`}
              fill="currentColor"
              d={`M15 17 L14 ${i % 3 === 1 ? 4 : 1} L17 ${i % 2 ? 2 : 0} L17 17Z`}
            />
          ))}
        </svg>
        Claude
      </strong>
      {children.split(/\n\s*\n/).map((paragraph, i) => (
        <p key={i}>{paragraph}</p>
      ))}
    </div>
  );
}

export function Learning({
  objectives,
  complete = false,
}: {
  objectives: Overview["objectives"];
  complete?: boolean;
}) {
  return (
    <div className="learning">
      <h3>{complete ? "What you practiced" : "What you’ll learn"}</h3>
      <ul>
        {objectives.map(({ icon, goal, result }) => {
          const Icon = ICONS[icon];
          return (
            <li key={goal}>
              {complete ? (
                <Check className="success" />
              ) : (
                <span>
                  <Icon />
                </span>
              )}
              {complete ? result : goal}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function Story({
  overview,
  open,
  toggle,
  begin,
}: {
  overview: Overview;
  open: boolean;
  toggle: () => void;
  begin?: () => void;
}) {
  return (
    <section className="panel story">
      <button
        className="storyToggle"
        aria-expanded={open}
        aria-controls="overview"
        onClick={toggle}
      >
        <BookOpen />
        Workshop overview{!open && <span>Scenario & learning objectives</span>}
        <ChevronDown />
      </button>
      <div id="overview" hidden={!open}>
        <div className="brief">
          <div className="scenario">
            <Claude>{overview.scenario}</Claude>
            <dl>
              <div>
                <dt>
                  <UserRound />
                  Your role
                </dt>
                <dd>{overview.role}</dd>
              </div>
              <div>
                <dt>
                  <Sparkles />
                  Your partner
                </dt>
                <dd>Claude, AI copilot</dd>
              </div>
            </dl>
          </div>
          <Learning objectives={overview.objectives} />
        </div>
        {begin && (
          <button className="solid" onClick={begin}>
            Get started <ArrowRight />
          </button>
        )}
      </div>
    </section>
  );
}
