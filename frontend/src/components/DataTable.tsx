import { useState, useRef, useEffect } from 'react';

interface Props {
  columns: string[];
  rows: Record<string, unknown>[];
  total?: number;
  limit?: number;
  offset?: number;
  onPageChange?: (offset: number) => void;
  exportFilename?: string;
  sortColumn?: string;
  sortDirection?: 'asc' | 'desc';
  onSort?: (column: string) => void;
  pkColumns?: string[];
  onCellUpdate?: (
    row: Record<string, unknown>,
    column: string,
    newValue: string | null,
  ) => Promise<void>;
}

interface EditCell {
  rowIndex: number;
  column: string;
  originalValue: unknown;
  draft: string;
}

function toCSV(columns: string[], rows: Record<string, unknown>[]): string {
  const escape = (val: unknown): string => {
    if (val === null || val === undefined) return '';
    const s = String(val);
    if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  };
  const lines = [
    columns.map(escape).join(','),
    ...rows.map((row) => columns.map((col) => escape(row[col])).join(',')),
  ];
  return lines.join('\n');
}

function toJSON(columns: string[], rows: Record<string, unknown>[]): string {
  const objects = rows.map((row) => {
    const obj: Record<string, unknown> = {};
    columns.forEach((col) => { obj[col] = row[col] ?? null; });
    return obj;
  });
  return JSON.stringify(objects, null, 2);
}

function downloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function DataTable({
  columns,
  rows,
  total,
  limit = 100,
  offset = 0,
  onPageChange,
  exportFilename = 'export',
  sortColumn,
  sortDirection,
  onSort,
  pkColumns,
  onCellUpdate,
}: Props) {
  const [copyState, setCopyState] = useState<null | 'csv' | 'json'>(null);
  const copyTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [editCell, setEditCell] = useState<EditCell | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [flashCell, setFlashCell] = useState<{ rowIndex: number; column: string; type: 'success' | 'error' } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const isEditable = !!(pkColumns && pkColumns.length > 0 && onCellUpdate);

  useEffect(() => {
    if (editCell && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editCell]);

  const startEdit = (rowIndex: number, column: string) => {
    if (!isEditable || pkColumns!.includes(column)) return;
    const originalValue = rows[rowIndex][column];
    setEditCell({
      rowIndex,
      column,
      originalValue,
      draft: originalValue === null || originalValue === undefined ? '' : String(originalValue),
    });
    setEditError(null);
  };

  const cancelEdit = () => {
    setEditCell(null);
    setEditError(null);
  };

  const commitEdit = async () => {
    if (!editCell || !onCellUpdate || editSaving) return;

    const row = rows[editCell.rowIndex];
    const originalStr = editCell.originalValue === null || editCell.originalValue === undefined
      ? ''
      : String(editCell.originalValue);

    if (editCell.draft === originalStr) {
      cancelEdit();
      return;
    }

    const newValue = editCell.draft === '' ? null : editCell.draft;
    setEditSaving(true);
    setEditError(null);

    try {
      await onCellUpdate(row, editCell.column, newValue);
      const { rowIndex, column } = editCell;
      setEditCell(null);
      setFlashCell({ rowIndex, column, type: 'success' });
      setTimeout(() => setFlashCell(null), 900);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Update failed';
      setEditError(msg);
      setFlashCell({ rowIndex: editCell.rowIndex, column: editCell.column, type: 'error' });
      setTimeout(() => setFlashCell(null), 1200);
    } finally {
      setEditSaving(false);
    }
  };

  if (columns.length === 0) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">{'{ }'}</div>
        <div className="empty-state-title">No results</div>
        <div className="empty-state-text">Run a query to see results here.</div>
      </div>
    );
  }

  const hasPagination = total !== undefined && total > limit;
  const page = Math.floor(offset / limit) + 1;
  const totalPages = total ? Math.ceil(total / limit) : 1;

  const triggerCopy = (type: 'csv' | 'json', text: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopyState(type);
      if (copyTimeout.current) clearTimeout(copyTimeout.current);
      copyTimeout.current = setTimeout(() => setCopyState(null), 1800);
    });
  };

  const handleDownloadCSV = () =>
    downloadFile(`${exportFilename}.csv`, toCSV(columns, rows), 'text/csv;charset=utf-8;');
  const handleCopyCSV = () => triggerCopy('csv', toCSV(columns, rows));
  const handleCopyJSON = () => triggerCopy('json', toJSON(columns, rows));

  return (
    <div className="table-browser">
      {editError && (
        <div className="cell-edit-error-bar">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          {editError}
          <button className="cell-edit-error-close" onClick={() => setEditError(null)}>×</button>
        </div>
      )}
      <div className="data-table-container">
        <table className="data-table">
          <thead>
            <tr>
              {columns.map((col) => {
                const isPk = pkColumns?.includes(col);
                return (
                  <th
                    key={col}
                    className={[
                      onSort ? 'sortable-th' : '',
                      isPk ? 'col-pk' : '',
                    ].join(' ').trim()}
                    onClick={onSort ? () => onSort(col) : undefined}
                  >
                    {isPk && <span className="th-pk-icon" title="Primary key">🔑</span>}
                    {col}
                    {onSort && (
                      <span className="sort-arrow">
                        {sortColumn === col ? (sortDirection === 'asc' ? '↑' : '↓') : '⇅'}
                      </span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {columns.map((col) => {
                  const val = row[col];
                  const isNull = val === null || val === undefined;
                  const isPk = pkColumns?.includes(col);
                  const isEditing = editCell?.rowIndex === rowIndex && editCell?.column === col;
                  const flash = flashCell?.rowIndex === rowIndex && flashCell?.column === col ? flashCell.type : null;

                  const cellClass = [
                    isNull && !isEditing ? 'null-value' : '',
                    isEditable && !isPk ? 'editable-cell' : '',
                    isPk ? 'pk-cell' : '',
                    flash === 'success' ? 'cell-flash-success' : '',
                    flash === 'error' ? 'cell-flash-error' : '',
                  ].filter(Boolean).join(' ');

                  return (
                    <td
                      key={col}
                      className={cellClass}
                      onClick={() => {
                        if (isEditable && !isPk && !isEditing) startEdit(rowIndex, col);
                      }}
                      title={isEditable && !isPk ? 'Click to edit' : undefined}
                    >
                      {isEditing ? (
                        <input
                          ref={inputRef}
                          className="cell-edit-input"
                          value={editCell.draft}
                          onChange={(e) => setEditCell((prev) => prev ? { ...prev, draft: e.target.value } : null)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') { e.preventDefault(); commitEdit(); }
                            if (e.key === 'Escape') cancelEdit();
                          }}
                          onBlur={() => {
                            if (!editSaving) commitEdit();
                          }}
                          disabled={editSaving}
                          placeholder="NULL"
                        />
                      ) : (
                        <span className={isNull ? 'cell-null-text' : ''}>
                          {isNull ? 'NULL' : String(val)}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="table-footer">
        <div className="table-footer-left">
          {hasPagination && onPageChange ? (
            <>
              <button
                className="btn btn-sm"
                disabled={offset === 0}
                onClick={() => onPageChange(Math.max(0, offset - limit))}
              >
                Previous
              </button>
              <span className="table-footer-page">
                Page {page} of {totalPages}
              </span>
              <button
                className="btn btn-sm"
                disabled={offset + limit >= total!}
                onClick={() => onPageChange(offset + limit)}
              >
                Next
              </button>
              <span className="table-footer-info">
                {offset + 1}–{Math.min(offset + limit, total!)} of {total!.toLocaleString()} rows
              </span>
            </>
          ) : (
            <span className="table-footer-info">
              {rows.length} row{rows.length !== 1 ? 's' : ''}
              {total !== undefined && total > rows.length && ` of ${total.toLocaleString()} total`}
            </span>
          )}
          {isEditable && (
            <span className="table-footer-edit-hint">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
              </svg>
              Click a cell to edit
            </span>
          )}
        </div>

        <div className="table-footer-right">
          <button
            className="btn btn-sm"
            onClick={handleDownloadCSV}
            title="Download visible rows as a CSV file"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            Download CSV
          </button>
          <button
            className={`btn btn-sm${copyState === 'csv' ? ' btn-copy-success' : ''}`}
            onClick={handleCopyCSV}
            title="Copy as CSV to clipboard"
          >
            {copyState === 'csv' ? (
              <>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                Copied!
              </>
            ) : 'Copy CSV'}
          </button>
          <button
            className={`btn btn-sm${copyState === 'json' ? ' btn-copy-success' : ''}`}
            onClick={handleCopyJSON}
            title="Copy as JSON array to clipboard"
          >
            {copyState === 'json' ? (
              <>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                Copied!
              </>
            ) : 'Copy JSON'}
          </button>
        </div>
      </div>
    </div>
  );
}
