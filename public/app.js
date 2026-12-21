function cellText(row, index) {
  const cell = row.children[index];
  return cell ? cell.textContent.trim().toLowerCase() : "";
}

function sortTable(table, index, direction) {
  const body = table.tBodies[0];
  if (!body) return;
  const rows = [...body.rows].filter((row) => !row.classList.contains("empty"));
  rows.sort((a, b) => {
    const left = cellText(a, index);
    const right = cellText(b, index);
    const leftNum = Number(left.replace(/[^0-9.-]/g, ""));
    const rightNum = Number(right.replace(/[^0-9.-]/g, ""));
    const numeric = left !== "" && right !== "" && !Number.isNaN(leftNum) && !Number.isNaN(rightNum);
    const result = numeric ? leftNum - rightNum : left.localeCompare(right);
    return direction === "descending" ? -result : result;
  });
  rows.forEach((row) => body.appendChild(row));
}

function bindTable(wrap) {
  const table = wrap.querySelector(".data-table");
  if (!table) return;
  const filter = wrap.querySelector("[data-table-filter]");
  if (filter) {
    filter.addEventListener("input", () => {
      const query = filter.value.trim().toLowerCase();
      let visible = 0;
      [...table.tBodies[0].rows].forEach((row) => {
        if (row.classList.contains("empty")) return;
        const match = query === "" || row.textContent.toLowerCase().includes(query);
        row.hidden = !match;
        if (match) visible += 1;
      });
      const emptyFilter = table.querySelector(".filter-empty");
      if (emptyFilter) emptyFilter.hidden = visible !== 0;
    });
  }
  table.querySelectorAll("th[data-sort]").forEach((header) => {
    header.tabIndex = 0;
    const index = [...header.parentElement.children].indexOf(header);
    const activate = () => {
      const next = header.getAttribute("aria-sort") === "ascending" ? "descending" : "ascending";
      table.querySelectorAll("th[data-sort]").forEach((item) => item.removeAttribute("aria-sort"));
      header.setAttribute("aria-sort", next);
      sortTable(table, index, next);
    };
    header.addEventListener("click", activate);
    header.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activate();
      }
    });
  });
}

document.querySelectorAll("[data-table]").forEach(bindTable);
