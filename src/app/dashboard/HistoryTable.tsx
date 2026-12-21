import { formatDateTime, formatRub, operationLabel } from "../../lib/format";
import type { Operation } from "../../server/wallet";

type HistoryTableProps = {
  operations: Operation[];
  isFirstPage: boolean;
};

export function HistoryTable({ operations, isFirstPage }: HistoryTableProps) {
  if (operations.length === 0) {
    return (
      <p className="hint">{isFirstPage ? "Операций пока нет" : "Более ранних операций нет"}</p>
    );
  }

  return (
    <div className="table-scroll">
      <table className="history">
        <thead>
          <tr>
            <th>Дата</th>
            <th>Тип</th>
            <th>Сумма</th>
            <th>Пометка</th>
          </tr>
        </thead>
        <tbody>
          {operations.map((op) => (
            <tr key={op.id}>
              <td>{formatDateTime(op.createdAt)}</td>
              <td>{operationLabel(op.kind)}</td>
              <td className="amount">+{formatRub(op.amountKop)}</td>
              <td>{op.note ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
