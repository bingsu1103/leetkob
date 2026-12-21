import { useCallback, useState, type FormEvent } from "react";

import { readOperationsBudget, type OperationsBudget } from "./api.js";
import {
  OperationRequestFeedback,
  OperationsDenied,
  OperationsNavigation,
  operationUsd,
  useOperationRequest,
} from "./OperationsPage.js";
import { canReadOperations, type Session } from "./session.js";
import { Title } from "./ui.js";

function Budget({ data }: { data: OperationsBudget }) {
  const unsure = Object.entries(data.unsureByReason);
  return (
    <section className="stack" aria-label="Ngân sách lab">
      <dl>
        <dt>Đang giữ chỗ</dt>
        <dd>{operationUsd(data.reserved)}</dd>
        <dt>Đã chi</dt>
        <dd>{operationUsd(data.spent)}</dd>
        <dt>Giới hạn</dt>
        <dd>{operationUsd(data.cap)}</dd>
      </dl>
      <h2>Lý do checker chưa chắc chắn</h2>
      {unsure.length === 0 ? (
        <p>Chưa ghi nhận trường hợp nào.</p>
      ) : (
        <dl>
          {unsure.map(([reason, count]) => (
            <div key={reason}>
              <dt>{reason}</dt>
              <dd>{count}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

export function GradingMetricsPage({
  session,
  labId,
}: {
  session: Session;
  labId?: string | undefined;
}) {
  const [input, setInput] = useState("");
  const [selected, setSelected] = useState("");
  const lab = labId ?? selected;
  const canView =
    canReadOperations(session) || (session.role === "ta" && Boolean(labId));
  const read = useCallback(
    (token: string, signal: AbortSignal) =>
      readOperationsBudget(token, lab, signal),
    [lab],
  );
  const { state, refresh } = useOperationRequest(session, read, {
    enabled: canView && Boolean(lab),
    resource: lab,
  });
  const title = "Ngân sách lab";
  if (!canView) return <OperationsDenied title={title} />;

  function showBudget(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = input.trim();
    if (!next) return;
    if (next === selected) refresh();
    else setSelected(next);
  }

  return (
    <main className="narrow stack">
      <Title>{title}</Title>
      {canReadOperations(session) ? (
        <OperationsNavigation />
      ) : (
        <a href={`#/labs/${encodeURIComponent(lab)}`}>Về lab</a>
      )}
      {!labId && (
        <form className="stack" onSubmit={showBudget}>
          <label htmlFor="ops-budget-lab">Mã lab</label>
          <div className="go">
            <input
              id="ops-budget-lab"
              value={input}
              required
              maxLength={200}
              onChange={(event) => setInput(event.target.value)}
            />
            <button className="primary">Xem ngân sách</button>
          </div>
        </form>
      )}
      {lab && (
        <>
          <p>
            Lab <code className="statement">{lab}</code>
          </p>
          <OperationRequestFeedback state={state} retry={refresh} />
          {state?.data && <Budget data={state.data} />}
        </>
      )}
    </main>
  );
}
