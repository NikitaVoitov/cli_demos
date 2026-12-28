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
import type { ActionRecord, SearchRecord, SkillRecord } from "../../../shared/types";
import { copyText } from "../copy";

/** Puts each command of a search on its own line, the way Splunk formats SPL. Pipes in quotes or brackets stay. */
export function formatSpl(spl: string): string {
  let quote = "";
  let depth = 0;
  let out = "";
  for (let i = 0; i < spl.length; i++) {
    const c = spl[i];
    if (c === "\\") {
      out += c + (spl[++i] ?? "");
      continue;
    }
    if (quote) quote = c === quote ? "" : quote;
    else if (c === '"' || c === "'") quote = c;
    else if (c === "[") depth++;
    else if (c === "]") depth--;
    else if (c === "|" && !depth && out.trim()) out = `${out.trimEnd()}\n`;
    out += c;
  }
  // An odd quote means the search was read wrongly, so it stays as it is.
  return quote || depth ? spl : out.trim();
}

/** The search in Splunk Web, with its time range. */
export function searchUrl(web: string, { spl, earliest, latest, app }: SearchRecord): string {
  const q = /^\s*(\||search\s)/i.test(spl) ? spl : `search ${spl}`;
  return `${web.replace(/\/+$/, "")}/en-US/app/${encodeURIComponent(app)}/search?${new URLSearchParams({ q, earliest, latest })}`;
}

const some = (n: number, one: string) =>
  `${n} ${one}${n === 1 ? "" : one.endsWith("ch") ? "es" : "s"}`;

/** What Claude did in the step: its searches, skills, and actions, each behind a button. `children` share the buttons' row. */
export default function Activity({
  children,
  searches,
  skills,
  actions,
  open: openUrl,
  web,
}: {
  children?: ReactNode;
  searches: SearchRecord[];
  skills: SkillRecord[];
  actions: ActionRecord[];
  open: (url: string) => void;
  web: string;
}) {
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
