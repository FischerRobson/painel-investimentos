import type { TableHTMLAttributes } from "react";

export function Table({ className, ...props }: TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div className="table-wrap">
      <table {...props} className={className ? "w-table " + className : "w-table"} />
    </div>
  );
}
