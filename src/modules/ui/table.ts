import { escapeHtml } from "./escape";

export type TableCell = string | number | null | undefined | { html: string };

export type TableColumn = {
  key: string;
  label: string;
  sortable?: boolean;
};

export type DataTableOptions = {
  columns: TableColumn[];
  rows: TableCell[][];
  empty: string;
  filterPlaceholder?: string;
};

export function dataTable(options: DataTableOptions): string {
  const filter = options.filterPlaceholder
    ? `<div class="table-toolbar"><input data-table-filter type="search" placeholder="${escapeHtml(options.filterPlaceholder)}" aria-label="${escapeHtml(options.filterPlaceholder)}"></div>`
    : "";
  const head = options.columns
    .map((column) => {
      const sortable = column.sortable === false ? "" : ` data-sort="${escapeHtml(column.key)}"`;
      return `<th${sortable}>${escapeHtml(column.label)}</th>`;
    })
    .join("");
  const body = options.rows.length
    ? options.rows
        .map((row) => `<tr>${row.map((cell) => `<td>${renderCell(cell)}</td>`).join("")}</tr>`)
        .join("")
    : `<tr class="empty"><td colspan="${options.columns.length}">${escapeHtml(options.empty)}</td></tr>`;
  const filteredEmpty = options.rows.length
    ? `<tr class="empty filter-empty" hidden><td colspan="${options.columns.length}">No matching rows.</td></tr>`
    : "";

  return `<div class="table-wrap" data-table>
    ${filter}
    <table class="data-table">
      <thead><tr>${head}</tr></thead>
      <tbody>${body}${filteredEmpty}</tbody>
    </table>
  </div>`;
}

function renderCell(cell: TableCell): string {
  if (cell && typeof cell === "object" && "html" in cell) return cell.html;
  return escapeHtml(cell ?? "");
}
