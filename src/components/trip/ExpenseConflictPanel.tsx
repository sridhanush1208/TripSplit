import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui";
import { formatMoney } from "@/domain/money";
import { formatDateTime } from "@/domain/time";
import type { ExpenseDoc } from "@/lib/types";
import { useTrip } from "./TripProvider";

interface ExpenseConflictPanelProps {
  expense: ExpenseDoc;
  onUseLatest: () => void;
  onKeepDraft: () => void;
}

export function ExpenseConflictPanel({ expense, onUseLatest, onKeepDraft }: ExpenseConflictPanelProps) {
  const { currency, memberById, tz } = useTrip();

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
      <p className="flex items-center gap-1.5 font-bold text-amber-800">
        <TriangleAlert className="h-4 w-4" /> Someone else saved this expense while you were editing
      </p>
      <p className="mt-1 text-amber-900">
        Latest saved: <b>{expense.title}</b> · {formatMoney(expense.amountMinor, currency)} paid by {memberById.get(expense.paidBy)?.displayName} · split among{" "}
        {expense.participants.map((id) => memberById.get(id)?.displayName).join(", ")} · {formatDateTime(expense.occurredAt, tz)}
      </p>
      <p className="mt-1 text-xs text-amber-800">Your draft is kept below. Nothing has been overwritten.</p>
      <div className="mt-2 flex gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={onUseLatest}
        >
          Use their version
        </Button>
        <Button
          size="sm"
          onClick={onKeepDraft}
        >
          Keep my draft
        </Button>
      </div>
    </div>
  );
}
