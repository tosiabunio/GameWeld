import type { ComponentProps } from 'react';

/** Keep the native table semantics and let keyboard users scroll wide columns independently. */
export function ScrollableTable({ label, ...props }: ComponentProps<'table'> & { label: string }) {
  return (
    <div className="table-scroll" role="group" aria-label={label} tabIndex={0}>
      <table className="table" {...props} />
    </div>
  );
}
