import { Euro } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';

const euro = (amount: number) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(amount);

export interface ToMarkPaid {
  id: string;
  name: string;
  amountEur: number;
}

/**
 * Asks once before several reimbursements are marked as paid: who, how much in total, and
 * that each of them gets the "you have been paid" email. Only approved reimbursements are in
 * the list; `leftOut` says how many of a selection are not (not approved yet, or paid already).
 */
export function MarkPaidModal({
  people,
  leftOut,
  loading,
  onConfirm,
  onClose,
}: {
  people: ToMarkPaid[];
  leftOut: number;
  loading: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const total = people.reduce((sum, p) => sum + p.amountEur, 0);
  const many = people.length !== 1;
  return (
    <Modal isOpen onClose={onClose} title={`Mark ${people.length} participant${many ? 's' : ''} as paid`}>
      <div className="space-y-4" data-mark-paid-modal>
        <p className="text-gray-600">
          Use this when the money has been sent. {many ? 'Each of them' : 'The participant'} gets an email that the reimbursement has been paid.
        </p>
        <div className="max-h-56 overflow-y-auto rounded-xl border border-gray-200 divide-y divide-gray-100">
          {people.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <span className="text-gray-800 truncate">{p.name}</span>
              <span className="text-gray-700 font-medium flex-shrink-0">{euro(p.amountEur)}</span>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between text-sm font-semibold text-gray-900 px-1">
          <span>Total</span>
          <span data-mark-paid-total>{euro(total)}</span>
        </div>
        {leftOut > 0 && (
          <p className="text-sm text-gray-500">
            {leftOut} selected participant{leftOut !== 1 ? 's are' : ' is'} not approved yet or already paid, and stay{leftOut !== 1 ? '' : 's'} as {leftOut !== 1 ? 'they are' : 'it is'}.
          </p>
        )}
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={onConfirm} loading={loading}>
            <Euro className="w-4 h-4 mr-2" />
            Mark {people.length} as paid
          </Button>
        </div>
      </div>
    </Modal>
  );
}
