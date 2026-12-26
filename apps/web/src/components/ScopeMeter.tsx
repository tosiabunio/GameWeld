import type { ScopeSummary } from '@gameweld/domain';
import { tj } from '../i18n/index.ts';
import { CardIcon } from './CardIcon.tsx';

export function ScopeMeter({ board, change }: { board: ScopeSummary; change: -1 | 0 | 1 }) {
  const count = board.counts.scopeItems;
  return (
    <div className="scope-meter">
      <CardIcon name="board" size={16} />
      <span className="scope-meter-label">
        {tj(
          'Scope of “<1>{board}</1>”',
          { board: board.name },
          { 1: (name) => <strong>{name}</strong> },
        )}
      </span>
      {change !== 0 && (
        <>
          <span className="scope-old">
            {count}/{board.scopeLimit}
          </span>
          <CardIcon name="arrow" size={15} />
        </>
      )}
      <strong className="scope-new">
        {count + change}/{board.scopeLimit}
      </strong>
    </div>
  );
}
