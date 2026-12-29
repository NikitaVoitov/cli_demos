import { useId, useState, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  GraduationCap,
  Search,
  Terminal,
} from "lucide-react";
import type { Progress } from "../../../shared/types";
import { copyText } from "../copy";
import { formatSpl, searchUrl } from "./spl";

const some = (n: number, one: string) =>
  `${n} ${one}${n === 1 ? "" : one.endsWith("ch") ? "es" : "s"}`;

/** What Claude did in the current step: its searches, skills, and actions, each behind a button. `children` share the buttons' row. */
export default function Activity({
  children,
  progress,
  open: openUrl,
  web,
}: {
  children?: ReactNode;
  progress: Progress;
  open: (url: string) => void;
  web: string;
}) {
  const here = <T extends { step: number }>(all: T[]) => all.filter((x) => x.step === progress.current);
  const [searches, skills, actions] = [here(progress.searches), here(progress.skills), here(progress.actions)];
  const [open, setOpen] = useState("");
  const [copied, setCopied] = useState("");
  const list = useId();
  const groups = [
    {
      id: "searches",
      icon: <Search />,
      label: some(searches.length, "search"),
      count: searches.length,
    },
    {
      id: "skills",
      icon: <GraduationCap />,
      label: some(skills.length, "skill"),
      count: skills.length,
    },
    {
      id: "actions",
      icon: <Terminal />,
      label: some(actions.length, "action"),
      count: actions.length,
    },
  ].filter((g) => g.count > 0);
  if (!groups.length && !children) return null;
  const copyButton = (id: string, text: string, label: string) => (
    <button
      onClick={async () => {
        if (!(await copyText(text))) return;
        setCopied(id);
        setTimeout(() => setCopied(""), 1600);
      }}
    >
      {copied === id ? <Check /> : <Copy />}
      {copied === id ? "Copied" : label}
    </button>
  );
  const linkButton = (url: string, label: string) => (
    <button onClick={() => openUrl(url)}>
      <ExternalLink />
      {label}
    </button>
  );
  const card = (
    key: string,
    title: string | undefined,
    note: string,
    buttons: ReactNode,
    code?: string,
  ) => (
    <li key={key}>
      <div className="row">
        <div>
          {title && <strong>{title}</strong>}
          <span>{note}</span>
        </div>
        {buttons}
      </div>
      {code && <pre tabIndex={0}>{code}</pre>}
    </li>
  );
  return (
    <div className="activity">
      <div className="actions">
        {children}
        {groups.map(({ id, icon, label }) => (
          <button
            key={id}
            aria-expanded={open === id}
            aria-controls={list}
            onClick={() => setOpen(open === id ? "" : id)}
          >
            {icon}
            {label}
            <ChevronDown />
          </button>
        ))}
      </div>
      <ol id={list} hidden={!groups.some((g) => g.id === open)}>
        {open === "searches" &&
          searches.map((search, i) => {
            const spl = formatSpl(search.spl);
            return card(
              `search-${i}`,
              search.title,
              `Splunk MCP Server · ${search.earliest} to ${search.latest}`,
              <>
                {copyButton(`search-${i}`, spl, "Copy SPL")}
                {linkButton(searchUrl(web, search), "Open in Splunk")}
              </>,
              spl,
            );
          })}
        {open === "skills" &&
          skills.map((skill) =>
            card(skill.name, skill.name, skill.summary, linkButton(skill.url, "View on GitHub")),
          )}
        {open === "actions" &&
          actions.map((action, i) =>
            card(
              `action-${i}`,
              action.title,
              action.via,
              action.command && copyButton(`action-${i}`, action.command, "Copy command"),
              action.command,
            ),
          )}
      </ol>
    </div>
  );
}
