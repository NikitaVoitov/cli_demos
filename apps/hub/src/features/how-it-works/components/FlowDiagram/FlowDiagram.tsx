interface BoxProps {
  x: number
  y: number
  w: number
  h: number
  title: string
  sub: string
  stroke: string
  dashed?: boolean
  note?: string
}

function Box({ x, y, w, h, title, sub, stroke, dashed, note }: BoxProps) {
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={8}
        fill="var(--surface-card)"
        stroke={stroke}
        strokeWidth={1.3}
        strokeDasharray={dashed ? '4 3' : undefined}
      />
      <text x={x + 14} y={y + 25} fontSize={13.5} fontWeight={600} fill="var(--text-primary)">
        {title}
      </text>
      <text x={x + 14} y={y + 44} fontSize={11.5} fill="var(--text-secondary)">
        {sub}
      </text>
      {note && (
        <text x={x + 14} y={y + 62} fontSize={11} fill="var(--status-warning)">
          {note}
        </text>
      )}
    </g>
  )
}

function Label({ x, y, children, warn }: { x: number; y: number; children: string; warn?: boolean }) {
  return (
    <text x={x} y={y} fontSize={11} textAnchor="middle" fill={warn ? 'var(--status-warning)' : 'var(--text-muted)'}>
      {children}
    </text>
  )
}

// Columns: You 0–116 · agent 180–350 · tools 410–670 · Splunk 750–890. Tool boxes are 260 wide so the
// splunkctl note fits; widen a column before lengthening any label in it.
export function FlowDiagram({
  browser = true,
  mcp = 'MCP · sourcetypes, SPL',
  agent = 'Cursor CLI',
}: {
  browser?: boolean
  mcp?: string
  agent?: string
}) {
  return (
    <svg viewBox={`0 0 900 ${browser ? 300 : 204}`} className="h-auto w-full font-sans" role="img" aria-labelledby="flow-title flow-desc">
      <title id="flow-title">How the pieces fit together</title>
      <desc id="flow-desc">
        You prompt {agent}, guided by Agent Skills. {agent} uses splunkctl over REST port 8089, where writes stop at
        CONFIRMATION_REQUIRED and {agent === 'Cursor CLI' ? 'Cursor' : agent} asks you first{browser ? '; Splunk MCP for sourcetypes and SPL; and Playwright CLI to open the dashboard in Splunk Web' : ', and Splunk MCP to run searches'}.
      </desc>
      <defs>
        <marker id="flow-arrow" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
          <path d="M0 0L8 4L0 8z" fill="var(--text-muted)" />
        </marker>
        <marker id="flow-arrow-warn" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
          <path d="M0 0L8 4L0 8z" fill="var(--status-warning)" />
        </marker>
      </defs>
      <Box x={0} y={112} w={116} h={76} title="You" sub="prompt, approve" stroke="var(--border-strong)" />
      <Box x={180} y={18} w={170} h={58} title="Agent Skills" sub="how to search and build" stroke="var(--border-default)" dashed />
      <Box x={180} y={112} w={170} h={76} title={agent} sub="the agent" stroke="var(--text-primary)" />
      <Box
        x={410}
        y={18}
        w={260}
        h={76}
        title="splunkctl"
        sub="Shell"
        stroke="var(--status-success)"
        note="writes stop at CONFIRMATION_REQUIRED"
      />
      <Box x={410} y={116} w={260} h={68} title="Splunk MCP" sub={mcp} stroke="var(--action-primary)" />
      {browser && (
        <Box x={410} y={206} w={260} h={68} title="Playwright CLI" sub="Shell · open, check panels" stroke="var(--status-info)" />
      )}
      <Box x={750} y={18} w={140} h={166} title="Splunk Cloud" sub="REST and MCP" stroke="var(--border-strong)" />
      {browser && <Box x={750} y={206} w={140} h={68} title="Splunk Web" sub="the dashboard" stroke="var(--border-strong)" />}
      <g stroke="var(--text-muted)" strokeWidth={1.3} fill="none" markerEnd="url(#flow-arrow)">
        <path d="M116 138H178" />
        <path d="M265 76V110" />
        <path d="M350 150C380 150 380 56 408 56" />
        <path d="M350 150H408" />
        {browser && <path d="M350 150C380 150 380 240 408 240" />}
        <path d="M670 56H748" />
        <path d="M670 150H748" />
        {browser && <path d="M670 240H748" />}
      </g>
      <path d="M178 164H118" stroke="var(--status-warning)" strokeWidth={1.3} strokeDasharray="4 3" fill="none" markerEnd="url(#flow-arrow-warn)" />
      <Label x={147} y={130}>prompt</Label>
      <Label x={147} y={182} warn>
        asks first
      </Label>
      <text x={273} y={97} fontSize={11} fill="var(--text-muted)">
        guides
      </text>
      <Label x={709} y={48}>REST :8089</Label>
      <Label x={709} y={142}>MCP</Label>
      {browser && <Label x={709} y={232}>HTTPS</Label>}
    </svg>
  )
}

/** Setting up the Splunk MCP Server: an admin configures it in Splunk Web, then an agent reaches Splunk through it. */
export function McpSetupFlowDiagram() {
  return (
    <svg viewBox="0 0 900 214" className="h-auto w-full font-sans" role="img" aria-labelledby="mcp-setup-title mcp-setup-desc">
      <title id="mcp-setup-title">How an agent reaches Splunk through the MCP Server</title>
      <desc id="mcp-setup-desc">
        In Splunk Web, an admin chooses the tools and creates a token for one user. The AI agent sends its requests with
        that token to the Splunk MCP Server, which runs only the active tools in Splunk, with that user's access.
      </desc>
      <defs>
        <marker id="mcp-setup-arrow" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
          <path d="M0 0L8 4L0 8z" fill="var(--text-muted)" />
        </marker>
      </defs>
      <Box x={2} y={18} w={196} h={64} title="Admin" sub="sets it up in Splunk Web" stroke="var(--border-strong)" />
      <Box x={2} y={128} w={196} h={68} title="AI agent" sub="any MCP client" stroke="var(--text-primary)" />
      <Box x={340} y={128} w={240} h={68} title="Splunk MCP Server" sub="active tools, time and row limits" stroke="var(--action-primary)" />
      <Box x={700} y={128} w={198} h={68} title="Splunk" sub="indexes and searches" stroke="var(--border-strong)" />
      <g stroke="var(--text-muted)" strokeWidth={1.3} fill="none" markerEnd="url(#mcp-setup-arrow)">
        <path d="M198 50H460V126" />
        <path d="M100 82V126" />
        <path d="M198 162H338" />
        <path d="M580 162H698" />
      </g>
      <Label x={330} y={42}>chooses tools</Label>
      <text x={110} y={109} fontSize={11} fill="var(--text-muted)">
        address and token
      </text>
      <Label x={268} y={154}>MCP + token</Label>
      <Label x={639} y={154}>user's access</Label>
    </svg>
  )
}

export function SaiaFlowDiagram() {
  return (
    <svg viewBox="0 0 900 234" className="h-auto w-full font-sans" role="img" aria-labelledby="saia-flow-title saia-flow-desc">
      <title id="saia-flow-title">SPL2 optimization architecture</title>
      <desc id="saia-flow-desc">
        You prompt GitHub Copilot CLI. The search-performance-optimizer skill guides the comparison. Copilot asks Splunk
        AI Assistant for an SPL2 rewrite through the Splunk MCP Server. Separately, it uses splunkctl over REST to run
        the original and rewritten searches on Splunk Cloud and compare runtimes and result rows. No approval or
        configuration change is needed.
      </desc>
      <defs>
        <marker id="saia-flow-arrow" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
          <path d="M0 0L8 4L0 8z" fill="var(--text-muted)" />
        </marker>
      </defs>
      <Box x={2} y={106} w={96} h={64} title="You" sub="prompt" stroke="var(--border-strong)" />
      <Box x={146} y={18} w={208} h={58} title="Splunk Agent Skills" sub="search-performance-optimizer" stroke="var(--border-default)" dashed />
      <Box x={146} y={106} w={208} h={64} title="GitHub Copilot CLI" sub="measure, optimize, compare" stroke="var(--text-primary)" />
      <Box x={416} y={66} w={184} h={64} title="Splunk MCP Server" sub="saia_generate_spl" stroke="var(--action-primary)" />
      <Box x={416} y={146} w={184} h={64} title="splunkctl" sub="read-only SPL2 jobs" stroke="var(--status-success)" />
      <Box x={660} y={8} w={238} h={220} title="Splunk Cloud" sub="sample sign-ins in demo_soc" stroke="var(--border-strong)" />
      <Box x={676} y={66} w={206} h={64} title="Splunk AI Assistant" sub="returns the SPL2 rewrite" stroke="var(--action-primary)" />
      <Box x={676} y={146} w={206} h={64} title="Search jobs" sub="return runtime and result rows" stroke="var(--border-strong)" />
      <g stroke="var(--text-muted)" strokeWidth={1.3} fill="none" markerEnd="url(#saia-flow-arrow)">
        <path d="M98 138H144" />
        <path d="M250 76V104" />
        <path d="M354 138C385 138 385 98 414 98" />
        <path d="M354 138C385 138 385 178 414 178" />
        <path d="M600 98H674" />
        <path d="M600 178H674" />
      </g>
      <Label x={630} y={90}>MCP</Label>
      <Label x={630} y={170}>REST</Label>
    </svg>
  )
}

// Same columns as FlowDiagram, one more row. The loop: Splunk finds the threat, n8n acts after approval and writes
// its audit records back to Splunk, Slack tells you, and the same agent proves the fix in Splunk.
/** The closed-loop phishing story: Outlook report, Agent Launchpad triage, approved n8n containment, Slack, verify. */
export function PhishingFlowDiagram({ agent = 'Cursor CLI' }: { agent?: string }) {
  return (
    <svg viewBox="0 0 900 380" className="h-auto w-full font-sans" role="img" aria-labelledby="phish-flow-title phish-flow-desc">
      <title id="phish-flow-title">How the pieces fit together</title>
      <desc id="phish-flow-desc">
        You prompt {agent}. It reads the reported email from Outlook through the Outlook MCP, and runs the Agent Launchpad
        triage agent in Splunk Cloud with splunkctl. Containment goes through n8n-contain, which stops at
        CONFIRMATION_REQUIRED, so {agent === 'Cursor CLI' ? 'Cursor' : agent} asks you first. After approval, n8n purges the email and blocks the domain, writes
        the audit records to Splunk over HEC, and tells you in Slack. The same agent then verifies the containment in Splunk.
      </desc>
      <defs>
        <marker id="phish-flow-arrow" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
          <path d="M0 0L8 4L0 8z" fill="var(--text-muted)" />
        </marker>
        <marker id="phish-flow-arrow-warn" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
          <path d="M0 0L8 4L0 8z" fill="var(--status-warning)" />
        </marker>
      </defs>
      <Box x={0} y={112} w={116} h={76} title="You" sub="prompt, approve" stroke="var(--border-strong)" />
      <Box x={180} y={112} w={170} h={76} title={agent} sub="the agent" stroke="var(--text-primary)" />
      <Box x={410} y={18} w={260} h={68} title="Outlook MCP" sub="read the reported email" stroke="var(--status-info)" />
      <Box x={410} y={112} w={260} h={76} title="splunkctl" sub="Shell · run the Launchpad agent" stroke="var(--action-primary)" />
      <Box
        x={410}
        y={214}
        w={260}
        h={76}
        title="n8n-contain"
        sub="Shell · start containment"
        stroke="var(--status-success)"
        note="stops at CONFIRMATION_REQUIRED"
      />
      <Box x={750} y={18} w={140} h={68} title="Outlook" sub="Phishing reports" stroke="var(--border-strong)" />
      <Box x={750} y={112} w={140} h={76} title="Splunk Cloud" sub="Agent Launchpad" stroke="var(--border-strong)" note="triage, verify" />
      <Box x={750} y={214} w={140} h={76} title="n8n" sub="purge, block" stroke="var(--border-strong)" />
      <Box x={750} y={314} w={140} h={56} title="Slack" sub="#phishing-response" stroke="var(--border-strong)" />
      <g stroke="var(--text-muted)" strokeWidth={1.3} fill="none" markerEnd="url(#phish-flow-arrow)">
        <path d="M116 138H178" />
        <path d="M350 150C380 150 380 52 408 52" />
        <path d="M350 150H408" />
        <path d="M350 150C380 150 380 252 408 252" />
        <path d="M670 52H748" />
        <path d="M670 150H748" />
        <path d="M670 252H748" />
        <path d="M820 214V190" />
        <path d="M820 290V312" />
        <path d="M750 342H58V190" />
      </g>
      <path d="M178 164H118" stroke="var(--status-warning)" strokeWidth={1.3} strokeDasharray="4 3" fill="none" markerEnd="url(#phish-flow-arrow-warn)" />
      <Label x={147} y={130}>prompt</Label>
      <Label x={147} y={182} warn>
        asks first
      </Label>
      <Label x={709} y={44}>MCP</Label>
      <Label x={709} y={142}>aiagent</Label>
      <Label x={709} y={244}>webhook</Label>
      <text x={828} y={206} fontSize={11} fill="var(--text-muted)">
        audit (HEC)
      </text>
      <Label x={404} y={334}>tells you it's done</Label>
    </svg>
  )
}

// Same columns as FlowDiagram. Jira writes go through acli, which holds them for approval; both MCP servers only read.
/** The Jira hand-off story: alerts come from Jira, evidence from Splunk, and the follow-up ticket waits for you. */
export function JiraFlowDiagram({
  mcp = 'searches, saved ML models',
  agent = 'Cursor CLI',
}: {
  mcp?: string
  agent?: string
}) {
  return (
    <svg viewBox="0 0 900 300" className="h-auto w-full font-sans" role="img" aria-labelledby="jira-flow-title jira-flow-desc">
      <title id="jira-flow-title">How the pieces fit together</title>
      <desc id="jira-flow-desc">
        You prompt {agent}. It reads alerts from Jira Cloud through the Atlassian MCP, and searches Splunk Cloud and applies
        AI Toolkit models through Splunk MCP. Its only way to write to Jira is acli, which stops at CONFIRMATION_REQUIRED, so
        {agent === 'Cursor CLI' ? 'Cursor' : agent} asks you first.
      </desc>
      <defs>
        <marker id="jira-flow-arrow" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
          <path d="M0 0L8 4L0 8z" fill="var(--text-muted)" />
        </marker>
        <marker id="jira-flow-arrow-warn" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
          <path d="M0 0L8 4L0 8z" fill="var(--status-warning)" />
        </marker>
      </defs>
      <Box x={0} y={112} w={116} h={76} title="You" sub="prompt, approve" stroke="var(--border-strong)" />
      <Box x={180} y={112} w={170} h={76} title={agent} sub="the agent" stroke="var(--text-primary)" />
      <Box
        x={410}
        y={18}
        w={260}
        h={76}
        title="acli"
        sub="Shell · the follow-up ticket"
        stroke="var(--status-success)"
        note="writes stop at CONFIRMATION_REQUIRED"
      />
      <Box x={410} y={116} w={260} h={68} title="Atlassian MCP" sub="read alerts" stroke="var(--status-info)" />
      <Box x={410} y={206} w={260} h={68} title="Splunk MCP" sub={mcp} stroke="var(--action-primary)" />
      <Box x={750} y={18} w={140} h={166} title="Jira Cloud" sub="alerts and tickets" stroke="var(--border-strong)" />
      <Box x={750} y={206} w={140} h={68} title="Splunk Cloud" sub="AI Toolkit" stroke="var(--border-strong)" />
      <g stroke="var(--text-muted)" strokeWidth={1.3} fill="none" markerEnd="url(#jira-flow-arrow)">
        <path d="M116 138H178" />
        <path d="M350 150C380 150 380 56 408 56" />
        <path d="M350 150H408" />
        <path d="M350 150C380 150 380 240 408 240" />
        <path d="M670 56H748" />
        <path d="M670 150H748" />
        <path d="M670 240H748" />
      </g>
      <path d="M178 164H118" stroke="var(--status-warning)" strokeWidth={1.3} strokeDasharray="4 3" fill="none" markerEnd="url(#jira-flow-arrow-warn)" />
      <Label x={147} y={130}>prompt</Label>
      <Label x={147} y={182} warn>
        asks first
      </Label>
      <Label x={709} y={48}>REST</Label>
      <Label x={709} y={142}>MCP</Label>
      <Label x={709} y={232}>MCP</Label>
    </svg>
  )
}

// Columns: You 0–100 · Cursor CLI 164–280 · tools 330–580 · Splunk Cloud 640–900, with the AI Toolkit inside it and the
// self-hosted model below. Tool boxes are 250 wide so the splunkctl note fits.
/** The CDTSM story: the agent runs the AI Toolkit's CDTSM through Splunk MCP, and the model is served from Azure. */
export function CdtsmFlowDiagram({
  mcp = 'search, apply CDTSM',
  agent = 'Cursor CLI',
}: {
  mcp?: string
  agent?: string
}) {
  return (
    <svg viewBox="0 0 900 300" className="h-auto w-full font-sans" role="img" aria-labelledby="cdtsm-flow-title cdtsm-flow-desc">
      <title id="cdtsm-flow-title">How the pieces fit together</title>
      <desc id="cdtsm-flow-desc">
        You prompt {agent}. It searches Splunk Cloud through Splunk MCP and runs apply CDTSM, the Splunk AI Toolkit command that
        sends each time series to the Cisco Deep Time Series Model, self-hosted on Azure Container Apps. It creates the alert with
        splunkctl over REST port 8089, where the write stops at CONFIRMATION_REQUIRED and {agent === 'Cursor CLI' ? 'Cursor' : agent} asks you first.
      </desc>
      <defs>
        <marker id="cdtsm-flow-arrow" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
          <path d="M0 0L8 4L0 8z" fill="var(--text-muted)" />
        </marker>
        <marker id="cdtsm-flow-arrow-warn" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
          <path d="M0 0L8 4L0 8z" fill="var(--status-warning)" />
        </marker>
      </defs>
      <Box x={0} y={112} w={100} h={76} title="You" sub="prompt, approve" stroke="var(--border-strong)" />
      <Box x={164} y={112} w={116} h={76} title={agent} sub="the agent" stroke="var(--text-primary)" />
      <Box
        x={330}
        y={18}
        w={250}
        h={76}
        title="splunkctl"
        sub="Shell · create the alert"
        stroke="var(--status-success)"
        note="writes stop at CONFIRMATION_REQUIRED"
      />
      <Box x={330} y={116} w={250} h={68} title="Splunk MCP" sub={mcp} stroke="var(--action-primary)" />
      <Box x={640} y={18} w={260} h={166} title="Splunk Cloud" sub="REST :8089 and MCP" stroke="var(--border-strong)" />
      <Box x={656} y={96} w={228} h={72} title="Splunk AI Toolkit" sub="apply CDTSM, the alert search" stroke="var(--action-primary)" />
      <Box
        x={640}
        y={214}
        w={260}
        h={72}
        title="Cisco Deep Time Series Model"
        sub="CDTSM · Azure Container Apps"
        stroke="var(--status-info)"
        dashed
      />
      <g stroke="var(--text-muted)" strokeWidth={1.3} fill="none" markerEnd="url(#cdtsm-flow-arrow)">
        <path d="M100 138H162" />
        <path d="M280 150C305 150 305 56 328 56" />
        <path d="M280 150H328" />
        <path d="M580 56H638" />
        <path d="M580 150H654" />
        <path d="M770 168V212" />
      </g>
      <path d="M162 164H102" stroke="var(--status-warning)" strokeWidth={1.3} strokeDasharray="4 3" fill="none" markerEnd="url(#cdtsm-flow-arrow-warn)" />
      <Label x={132} y={130}>prompt</Label>
      <Label x={132} y={182} warn>
        asks first
      </Label>
      <Label x={609} y={48}>REST</Label>
      <Label x={609} y={142}>MCP</Label>
      <text x={780} y={195} fontSize={11} fill="var(--text-muted)">
        HTTPS · bearer token
      </text>
    </svg>
  )
}

// Columns: You 0–100 · agent 164–280 · tools 330–580 · Splunk Cloud 640–900, with the fraud indexes and the AI Toolkit
// inside it and Splunk Web below. Tool boxes are 250 wide so the splunkctl note fits.
/** The fraud investigation story (SO-12): every search goes through Splunk MCP; only the dashboard deploy needs approval. */
export function FraudFlowDiagram({ mcp = 'search, fit DensityFunction', agent = 'Claude Code' }: { mcp?: string; agent?: string }) {
  return (
    <svg viewBox="0 0 900 300" className="h-auto w-full font-sans" role="img" aria-labelledby="fraud-flow-title fraud-flow-desc">
      <title id="fraud-flow-title">How the pieces fit together</title>
      <desc id="fraud-flow-desc">
        You prompt {agent}. It searches the fraud, identity, MFA, device, and network indexes in Splunk Cloud through Splunk
        MCP, and runs the Splunk AI Toolkit&apos;s fit DensityFunction to confirm the outlier days. It deploys the Dashboard
        Studio dashboard with splunkctl over REST port 8089, where the write stops at CONFIRMATION_REQUIRED and the agent
        asks you first. The dashboard then renders in Splunk Web.
      </desc>
      <defs>
        <marker id="fraud-flow-arrow" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
          <path d="M0 0L8 4L0 8z" fill="var(--text-muted)" />
        </marker>
        <marker id="fraud-flow-arrow-warn" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
          <path d="M0 0L8 4L0 8z" fill="var(--status-warning)" />
        </marker>
      </defs>
      <Box x={0} y={112} w={100} h={76} title="You" sub="prompt, approve" stroke="var(--border-strong)" />
      <Box x={164} y={112} w={116} h={76} title={agent} sub="the agent" stroke="var(--text-primary)" />
      <Box
        x={330}
        y={18}
        w={250}
        h={76}
        title="splunkctl"
        sub="Shell · deploy the dashboard"
        stroke="var(--status-success)"
        note="writes stop at CONFIRMATION_REQUIRED"
      />
      <Box x={330} y={116} w={250} h={68} title="Splunk MCP" sub={mcp} stroke="var(--action-primary)" />
      <Box x={640} y={18} w={260} h={170} title="Splunk Cloud" sub="REST :8089 and MCP" stroke="var(--border-strong)" />
      <Box x={656} y={72} w={228} h={50} title="Fraud indexes" sub="KPI, disbursements, identity" stroke="var(--border-default)" />
      <Box x={656} y={128} w={228} h={50} title="Splunk AI Toolkit" sub="fit DensityFunction" stroke="var(--action-primary)" />
      <Box x={640} y={216} w={260} h={68} title="Splunk Web" sub="the deployed dashboard" stroke="var(--status-info)" />
      <g stroke="var(--text-muted)" strokeWidth={1.3} fill="none" markerEnd="url(#fraud-flow-arrow)">
        <path d="M100 138H162" />
        <path d="M280 150C305 150 305 56 328 56" />
        <path d="M280 150H328" />
        <path d="M580 56H638" />
        <path d="M580 150C614 150 614 97 654 97" />
        <path d="M580 153H654" />
        <path d="M770 188V214" />
      </g>
      <path d="M162 164H102" stroke="var(--status-warning)" strokeWidth={1.3} strokeDasharray="4 3" fill="none" markerEnd="url(#fraud-flow-arrow-warn)" />
      <Label x={132} y={130}>prompt</Label>
      <Label x={132} y={182} warn>
        asks first
      </Label>
      <Label x={609} y={48}>REST</Label>
      <Label x={617} y={172}>MCP</Label>
      <text x={780} y={205} fontSize={11} fill="var(--text-muted)">
        Dashboard Studio
      </text>
    </svg>
  )
}

// Columns: You 0–100 · Cursor CLI 140–280 · agent.py 320–490 · model and tools 540–720 · Splunk 770–900.
/** The Agentic SDK story: Cursor writes a script, and the script is the agent. No splunkctl, no approval. */
export function SdkFlowDiagram({
  mcp = '2 allowlisted tools',
  agent = 'Cursor CLI',
}: {
  mcp?: string
  agent?: string
}) {
  return (
    <svg viewBox="0 0 900 204" className="h-auto w-full font-sans" role="img" aria-labelledby="sdk-flow-title sdk-flow-desc">
      <title id="sdk-flow-title">How the pieces fit together</title>
      <desc id="sdk-flow-desc">
        You prompt {agent}, which writes and runs agent.py. The script uses the Splunk Agentic SDK to send the question to a
        Gemini model on Vertex AI, which can call only the allowlisted Splunk MCP Server tools. Those tools read from Splunk Cloud,
        and the script prints structured output.
      </desc>
      <defs>
        <marker id="sdk-flow-arrow" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
          <path d="M0 0L8 4L0 8z" fill="var(--text-muted)" />
        </marker>
      </defs>
      <Box x={0} y={112} w={100} h={76} title="You" sub="prompt" stroke="var(--border-strong)" />
      <Box x={140} y={112} w={140} h={76} title={agent} sub="writes and runs" stroke="var(--text-primary)" />
      <Box x={320} y={112} w={170} h={76} title="agent.py" sub="Agentic SDK · ~30 lines" stroke="var(--status-success)" />
      <Box x={540} y={18} w={180} h={76} title="Gemini" sub="model · Vertex AI" stroke="var(--status-info)" />
      <Box x={540} y={112} w={180} h={76} title="Splunk MCP Server" sub={mcp} stroke="var(--action-primary)" />
      <Box x={770} y={112} w={130} h={76} title="Splunk Cloud" sub="REST :8089" stroke="var(--border-strong)" />
      <g stroke="var(--text-muted)" strokeWidth={1.3} fill="none" markerEnd="url(#sdk-flow-arrow)">
        <path d="M100 150H138" />
        <path d="M280 150H318" />
        <path d="M490 150C515 150 515 56 538 56" />
        <path d="M490 150H538" />
        <path d="M720 150H768" />
      </g>
      <Label x={119} y={142}>prompt</Label>
      <Label x={299} y={142}>file</Label>
      <Label x={745} y={142}>read</Label>
    </svg>
  )
}

// Columns: You 0–100 · the agent 150–280 · tools 330–570 · Splunk Cloud 610–900, with the hot index and the Machine
// Data Lake inside it. The agent searches the index through MCP; the notebook's kernel reads the lake two ways.
/** The notebook story: Splunk MCP triages the hot index, then jpterm runs a hunt notebook whose lake cells need approval. */
export function NotebookFlowDiagram({ mcp = 'hot index, triage', agent = 'Cursor CLI' }: { mcp?: string; agent?: string }) {
  return (
    <svg viewBox="0 0 900 400" className="h-auto w-full font-sans" role="img" aria-labelledby="nb-flow-title nb-flow-desc">
      <title id="nb-flow-title">How the pieces fit together</title>
      <desc id="nb-flow-desc">
        You prompt {agent}. It triages the 14-day index demo_auth through Splunk MCP, then runs the hunt notebook one cell
        at a time with jpterm. The three cells that read the Machine Data Lake stop at CONFIRMATION_REQUIRED, so the agent
        asks you first. The notebook&apos;s Jupyter kernel searches the 120-day raw table with an SPL2 search job, and
        loads the 90-day analytics table, promoted from the raw table, through Open Sharing (Delta Sharing) into pandas.
      </desc>
      <defs>
        <marker id="nb-flow-arrow" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
          <path d="M0 0L8 4L0 8z" fill="var(--text-muted)" />
        </marker>
        <marker id="nb-flow-arrow-warn" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
          <path d="M0 0L8 4L0 8z" fill="var(--status-warning)" />
        </marker>
      </defs>
      <Box x={0} y={150} w={100} h={76} title="You" sub="prompt, approve" stroke="var(--border-strong)" />
      <Box x={150} y={150} w={130} h={76} title={agent} sub="the agent" stroke="var(--text-primary)" />
      <Box x={330} y={30} w={240} h={64} title="Splunk MCP" sub={mcp} stroke="var(--action-primary)" />
      <Box
        x={330}
        y={130}
        w={240}
        h={76}
        title="jpterm"
        sub="Shell · run notebook cells"
        stroke="var(--status-success)"
        note="lake cells: CONFIRMATION_REQUIRED"
      />
      <Box x={330} y={240} w={240} h={76} title="Jupyter kernel" sub="hunt.ipynb · Python, pandas" stroke="var(--status-info)" />
      <Box
        x={610}
        y={10}
        w={290}
        h={385}
        title="Splunk Cloud"
        sub="HEC lands sign-ins in the index and the lake"
        stroke="var(--border-strong)"
      />
      <Box x={626} y={66} w={258} h={56} title="Index demo_auth" sub="last 14 days" stroke="var(--border-strong)" />
      <Box x={626} y={140} w={258} h={245} title="Machine Data Lake" sub="cheap to keep, slow to search" stroke="var(--action-primary)" />
      <Box x={642} y={196} w={226} h={56} title="Raw table" sub="demo_auth_raw · 120 days, raw" stroke="var(--border-strong)" />
      <Box x={642} y={304} w={226} h={64} title="Analytics table" sub="demo_auth_hunt_90d · 5 columns" stroke="var(--border-strong)" />
      <g stroke="var(--text-muted)" strokeWidth={1.3} fill="none" markerEnd="url(#nb-flow-arrow)">
        <path d="M100 176H148" />
        <path d="M280 176C305 176 305 62 328 62" />
        <path d="M280 184C305 184 305 168 328 168" />
        <path d="M450 206V238" />
        <path d="M570 62C596 62 596 94 624 94" />
        <path d="M570 266C600 266 600 224 640 224" />
        <path d="M570 296C600 296 600 336 640 336" />
        <path d="M755 252V302" />
      </g>
      <path d="M148 202H102" stroke="var(--status-warning)" strokeWidth={1.3} strokeDasharray="4 3" fill="none" markerEnd="url(#nb-flow-arrow-warn)" />
      <Label x={125} y={168}>prompt</Label>
      <Label x={125} y={244} warn>
        asks first
      </Label>
      <Label x={592} y={56}>SPL</Label>
      <Label x={598} y={228}>SPL2</Label>
      <Label x={604} y={346}>Sharing</Label>
      <Label x={808} y={281}>promote 90 days</Label>
    </svg>
  )
}

// Detections as code (SO-05). Left to right: you, the agent, its three tools; on the right Splunk Cloud (top) and
// GitHub (bottom). The agent never writes to Splunk: changes reach ES only through the merged pull request and CI.
export function DacFlowDiagram({ mcp = 'ES detections, searches', agent = 'Copilot CLI' }: { mcp?: string; agent?: string }) {
  return (
    <svg viewBox="0 0 1000 380" className="h-auto w-full font-sans" role="img" aria-labelledby="dac-flow-title dac-flow-desc">
      <title id="dac-flow-title">How the pieces fit together</title>
      <desc id="dac-flow-desc">
        You prompt {agent}. It reads Enterprise Security detections through Splunk MCP, converts a SigmaHQ rule and builds
        the detection with sigma-cli and contentctl, and opens a pull request with git and gh. On the pull request, the
        validate workflow replays the test events into a test index, checks a week of endpoint data for noise, and has
        Splunk AI Toolkit triage the noise; it posts its report on the pull request. Merging stops at
        CONFIRMATION_REQUIRED, so the agent asks you first. After the merge, the deploy workflow installs the detection in
        Enterprise Security over the REST API.
      </desc>
      <defs>
        <marker id="dac-flow-arrow" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
          <path d="M0 0L8 4L0 8z" fill="var(--text-muted)" />
        </marker>
        <marker id="dac-flow-arrow-warn" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
          <path d="M0 0L8 4L0 8z" fill="var(--status-warning)" />
        </marker>
      </defs>
      <Box x={0} y={160} w={100} h={76} title="You" sub="prompt, approve" stroke="var(--border-strong)" />
      <Box x={134} y={160} w={118} h={76} title={agent} sub="the agent" stroke="var(--text-primary)" />
      <Box x={283} y={40} w={215} h={64} title="Splunk MCP" sub={mcp} stroke="var(--action-primary)" />
      <Box x={283} y={160} w={215} h={76} title="sigma-cli, contentctl" sub="Shell · convert, build" stroke="var(--status-info)" />
      <Box
        x={283}
        y={280}
        w={215}
        h={76}
        title="git, gh"
        sub="Shell · branch, pull request"
        stroke="var(--status-success)"
        note="merge: CONFIRMATION_REQUIRED"
      />
      <Box x={525} y={8} w={473} h={160} title="Splunk Cloud" sub="Enterprise Security search head" stroke="var(--border-strong)" />
      <Box x={537} y={58} w={143} h={92} title="ES detections" sub="ESCU, ACME SOC" stroke="var(--action-primary)" />
      <Box x={692} y={58} w={143} h={92} title="Test indexes" sub="dac_ci, demo_endpoint" stroke="var(--border-strong)" />
      <Box x={847} y={58} w={143} h={92} title="AI Toolkit" sub="ai · Azure OpenAI" stroke="var(--status-info)" />
      <Box x={525} y={210} w={473} h={162} title="GitHub" sub="the team's detections repo" stroke="var(--border-strong)" />
      <Box x={537} y={262} w={143} h={92} title="Repository" sub="Sigma, YAML, tests" stroke="var(--border-strong)" />
      <Box x={692} y={262} w={143} h={92} title="validate" sub="on pull request" stroke="var(--status-success)" />
      <Box x={847} y={262} w={143} h={92} title="deploy" sub="on merge to main" stroke="var(--status-success)" />
      <g stroke="var(--text-muted)" strokeWidth={1.3} fill="none" markerEnd="url(#dac-flow-arrow)">
        <path d="M100 186H132" />
        <path d="M252 188C267 188 267 72 281 72" />
        <path d="M252 198H281" />
        <path d="M252 208C267 208 267 318 281 318" />
        <path d="M498 72C518 72 518 104 535 104" />
        <path d="M498 318C518 318 518 308 535 308" />
        <path d="M680 308H690" />
        <path d="M765 262V152" />
        <path d="M795 262C805 215 885 215 905 152" />
        <path d="M920 262V189H610V152" />
      </g>
      <path d="M132 214H102" stroke="var(--status-warning)" strokeWidth={1.3} strokeDasharray="4 3" fill="none" markerEnd="url(#dac-flow-arrow-warn)" />
      <Label x={116} y={178}>prompt</Label>
      <Label x={116} y={252} warn>
        asks first
      </Label>
      <Label x={517} y={60}>read</Label>
      <Label x={517} y={300}>PR</Label>
      <text x={759} y={240} fontSize={11} textAnchor="end" fill="var(--text-muted)">
        replay, search
      </text>
      <text x={862} y={226} fontSize={11} fill="var(--text-muted)">
        triage
      </text>
      <text x={616} y={184} fontSize={11} fill="var(--text-muted)">
        REST install
      </text>
      <text x={692} y={367} fontSize={11} fill="var(--text-muted)">
        validate posts its report on the pull request
      </text>
    </svg>
  )
}
