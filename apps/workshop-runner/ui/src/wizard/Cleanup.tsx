import { useState } from "react";

/** Asks before everything the workshop created is deleted. */
export default function Cleanup({
  live,
  creates,
  cancel,
  confirm,
}: {
  live: boolean;
  /** The kinds of objects the workshop creates. */
  creates: string;
  cancel: () => void;
  confirm: (forgetTokens: boolean) => void;
}) {
  const [forget, setForget] = useState(true);
  return (
    <div className="stack">
      <h2>Clean up workshop?</h2>
      <p>
        {live
          ? `This deletes the indexes with their data, the tokens and the ${creates} this workshop created in your Splunk, and resets your progress. Nothing else in Splunk changes.`
          : `This resets the demo and removes workshop indexes, data, HEC token and ${creates} from the simulation. Your Splunk settings won’t change.`}
      </p>
      {live && (
        <>
          <label>
            <input type="checkbox" checked={forget} onChange={() => setForget(!forget)} />
            Forget my Splunk tokens on this computer
          </label>
          <p>
            The token you entered stays valid in Splunk until it expires. Delete it under Settings
            &gt; Tokens.
          </p>
        </>
      )}
      <div className="actions">
        <button className="hollow" onClick={cancel}>
          Cancel
        </button>
        <button className="solid" onClick={() => confirm(forget)}>
          Confirm cleanup
        </button>
      </div>
    </div>
  );
}
