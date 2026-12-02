import { useEffect, useState, type FormEvent } from "react";

import {
  ApiError,
  errorMessage,
  listRubricRevisions,
  reviseRubric,
  type RubricRevision,
} from "./api.js";
import type { Session } from "./session.js";
import { ErrorText, formatTime, points } from "./ui.js";

export function LabRubricHistory({
  labId,
  session,
  published,
  onChange,
}: {
  labId: string;
  session: Session;
  published: boolean;
  onChange?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<RubricRevision[]>();
  const [rule, setRule] = useState("");
  const [reason, setReason] = useState("");
  const [amount, setAmount] = useState("");
  const [explanation, setExplanation] = useState("");
  const [remove, setRemove] = useState(false);
  const [problem, setProblem] = useState("");
  const [pending, setPending] = useState(false);
  const current = items?.at(-1);
  const selected = current?.constraints.find((item) => item.id === rule);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void listRubricRevisions(session.token, labId, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) {
          setItems(result.items);
          setProblem("");
        }
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) setProblem(errorMessage(failure));
      },
    );
    return () => controller.abort();
  }, [open, session.token, labId]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!current || !selected || !reason.trim()) return;
    setPending(true);
    setProblem("");
    try {
      const updated = await reviseRubric(session.token, labId, {
        expectedVersion: current.version,
        reason: reason.trim(),
        changes: [
          {
            constraintId: selected.id,
            ...(remove
              ? { remove: true }
              : {
                  ...(amount === "" ? {} : { deduction: Number(amount) }),
                  ...(explanation.trim()
                    ? { clarification: explanation.trim() }
                    : {}),
                }),
          },
        ],
      });
      setItems([...(items ?? []), updated]);
      setRule("");
      setReason("");
      setAmount("");
      setExplanation("");
      setRemove(false);
      onChange?.();
    } catch (failure) {
      setProblem(errorMessage(failure));
      if (failure instanceof ApiError && failure.status === 409) {
        try {
          const latest = await listRubricRevisions(session.token, labId);
          setItems(latest.items);
        } catch (refreshFailure) {
          setProblem(
            `${errorMessage(failure)} ${errorMessage(refreshFailure)}`,
          );
        }
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>Lịch sử ràng buộc</summary>
      {problem && <ErrorText>{problem}</ErrorText>}
      {open && !items && !problem && <p role="status">Đang tải phiên bản…</p>}
      {items?.toReversed().map((revision) => (
        <section key={revision.version} className="stack">
          <h3>
            Phiên bản {revision.version}
            {revision.changedAt ? ` · ${formatTime(revision.changedAt)}` : ""}
          </h3>
          {revision.reason && <p>{revision.reason}</p>}
          <ul>
            {revision.constraints.map((entry) => (
              <li key={entry.id}>
                {entry.text} · −{points(entry.deduction)}
                {entry.clarification && <p>{entry.clarification}</p>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {session.role === "ta" &&
        !published &&
        (current?.constraints.length ?? 0) > 0 && (
          <form
            className="stack"
            onSubmit={(event) => {
              void save(event);
            }}
          >
            <label>
              Ràng buộc cần sửa{" "}
              <select
                value={rule}
                required
                onChange={(event) => {
                  setRule(event.target.value);
                  setAmount("");
                  setExplanation("");
                  setRemove(false);
                }}
              >
                <option value="">Chọn ràng buộc</option>
                {current?.constraints.map((entry) => (
                  <option value={entry.id} key={entry.id}>
                    {entry.id} · {entry.text}
                  </option>
                ))}
              </select>
            </label>
            {selected && (
              <>
                <label>
                  <input
                    type="checkbox"
                    checked={remove}
                    onChange={(event) => setRemove(event.target.checked)}
                  />{" "}
                  Gỡ ràng buộc
                </label>
                {!remove && (
                  <>
                    <label>
                      Mức trừ mới{" "}
                      <input
                        type="number"
                        min={0}
                        max={selected.deduction}
                        step="any"
                        value={amount}
                        onChange={(event) => setAmount(event.target.value)}
                      />
                    </label>
                    <label>
                      Lời giải thích bổ sung{" "}
                      <textarea
                        value={explanation}
                        onChange={(event) => setExplanation(event.target.value)}
                      />
                    </label>
                  </>
                )}
                <label>
                  Lý do cập nhật{" "}
                  <textarea
                    required
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </label>
                <div className="actions">
                  <button
                    className="primary"
                    disabled={
                      pending || (!remove && !amount && !explanation.trim())
                    }
                  >
                    Lưu phiên bản
                  </button>
                </div>
              </>
            )}
          </form>
        )}
    </details>
  );
}
