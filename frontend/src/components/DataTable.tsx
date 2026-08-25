import { useState, useRef } from 'react';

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
  editEnabled?: boolean;
  primaryKeyColumns?: string[];
  tableName?: string;
  onRowUpdate?: (
    original: Record<string, unknown>,
    pkValues: Record<string, unknown>,
    updates: Record<string, unknown>,
  ) => Promise<{ rows_affected: number }>;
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

function generatePreviewSQL(
  tableName: string,
  pkValues: Record<string, unknown>,
  updates: Record<string, unknown>,
): string {
  const quote = (s: string) => '"' + s.replace(/"/g, '""') + '"';
  const escVal = (v: unknown): string => {
    if (v === null || v === undefined || v === '') return 'NULL';
    if (typeof v === 'number') return String(v);
    return "'" + String(v).replace(/'/g, "''") + "'";
  };
  const setClause = Object.entries(updates)
    .map(([col, val]) => `${quote(col)} = ${escVal(val)}`)
    .join(', ');
  const whereClause = Object.entries(pkValues)
    .map(([col, val]) => `${quote(col)} = ${escVal(val)}`)
    .join(' AND ');
  return `UPDATE ${quote(tableName)} SET ${setClause} WHERE ${whereClause}`;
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
  editEnabled = false,
  primaryKeyColumns = [],
  tableName = '',
  onRowUpdate,
}: Props) {
  const [copyState, setCopyState] = useState<null | 'csv' | 'json'>(null);
  const copyTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [editingRowIdx, setEditingRowIdx] = useState<number | null>(null);
  const [editBuffer, setEditBuffer] = useState<Record<string, string>>({});
  const [originalBuffer, setOriginalBuffer] = useState<Record<string, string>>({});
  const [confirmState, setConfirmState] = useState<{
    sql: string;
    pkValues: Record<string, unknown>;
    updates: Record<string, unknown>;
    original: Record<string, unknown>;
  } | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'success' | 'error'>('idle');
  const [saveMsg, setSaveMsg] = useState('');
  const toastTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const canEdit = editEnabled && primaryKeyColumns.length > 0 && !!onRowUpdate;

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

  const startEditing = (rowIdx: number) => {
    if (saveStatus === 'saving') return;
    const row = rows[rowIdx];
    const buf: Record<string, string> = {};
    columns.forEach((col) => {
      buf[col] = row[col] === null || row[col] === undefined ? '' : String(row[col]);
    });
    setEditBuffer(buf);
    setOriginalBuffer({ ...buf });
    setEditingRowIdx(rowIdx);
    setConfirmState(null);
  };

  const cancelEditing = () => {
    setEditingRowIdx(null);
    setEditBuffer({});
    setOriginalBuffer({});
    setConfirmState(null);
  };

  const handleSaveClick = () => {
    if (editingRowIdx === null) return;
    const original = rows[editingRowIdx];

    const updates: Record<string, unknown> = {};
    columns.forEach((col) => {
      if (!primaryKeyColumns.includes(col) && editBuffer[col] !== originalBuffer[col]) {
        updates[col] = editBuffer[col] === '' ? null : editBuffer[col];
      }
    });

    if (Object.keys(updates).length === 0) {
      cancelEditing();
      return;
    }

    const pkValues: Record<string, unknown> = {};
    primaryKeyColumns.forEach((pk) => { pkValues[pk] = original[pk]; });

    setConfirmState({
      sql: generatePreviewSQL(tableName, pkValues, updates),
      pkValues,
      updates,
      original,
    });
  };

  const handleConfirmExecute = async () => {
    if (!confirmState || !onRowUpdate) return;
    setSaveStatus('saving');
    try {
      const result = await onRowUpdate(confirmState.original, confirmState.pkValues, confirmState.updates);
      const msg = `${result.rows_affected} row${result.rows_affected !== 1 ? 's' : ''} updated`;
      setSaveStatus('success');
      setSaveMsg(msg);
      setConfirmState(null);
      setEditingRowIdx(null);
      setEditBuffer({});
      setOriginalBuffer({});
      if (toastTimeout.current) clearTimeout(toastTimeout.current);
      toastTimeout.current = setTimeout(() => setSaveStatus('idle'), 2500);
    } catch (e) {
      setSaveStatus('error');
      setSaveMsg(e instanceof Error ? e.message : 'Update failed');
      if (toastTimeout.current) clearTimeout(toastTimeout.current);
      toastTimeout.current = setTimeout(() => setSaveStatus('idle'), 4000);
    }
  };

  return (
    <div className="table-browser">
      <div className="data-table-container">
        <table className={`data-table${canEdit ? ' data-table-editable' : ''}`}>
          <thead>
            <tr>
              {canEdit && <th className="edit-action-th" />}
              {columns.map((col) => (
                <th
                  key={col}
                  className={[
                    onSort ? 'sortable-th' : '',
                    primaryKeyColumns.includes(col) ? 'pk-col-header' : '',
                  ].filter(Boolean).join(' ')}
                  onClick={onSort ? () => onSort(col) : undefined}
                >
                  {primaryKeyColumns.includes(col) && (
                    <span className="pk-badge" title="Primary key">PK</span>
                  )}
                  {col}
                  {onSort && (
                    <span className="sort-arrow">
                      {sortColumn === col ? (sortDirection === 'asc' ? '↑' : '↓') : '⇅'}
                    </span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const isEditing = canEdit && editingRowIdx === i;
              return (
                <tr key={i} className={isEditing ? 'row-editing' : ''}>
                  {canEdit && (
                    <td className="edit-action-cell">
                      {isEditing ? (
                        <div className="row-edit-btns">
                          <button
                            className="row-edit-save-btn"
                            onClick={handleSaveClick}
                            title="Preview & save changes"
                          >
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                          </button>
                          <button
                            className="row-edit-cancel-btn"
                            onClick={cancelEditing}
                            title="Discard changes"
                          >
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                              <line x1="18" y1="6" x2="6" y2="18" />
                              <line x1="6" y1="6" x2="18" y2="18" />
                            </svg>
                          </button>
                        </div>
                      ) : (
                        <button
                          className="row-edit-pencil-btn"
                          onClick={() => startEditing(i)}
                          title="Edit this row"
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                          </svg>
                        </button>
                      )}
                    </td>
                  )}
                  {columns.map((col) => {
                    const val = row[col];
                    const isNull = val === null || val === undefined;
                    const isPk = primaryKeyColumns.includes(col);

                    if (isEditing && !isPk) {
                      const isDirty = editBuffer[col] !== originalBuffer[col];
                      return (
                        <td key={col} className={`editing-cell${isDirty ? ' editing-cell-dirty' : ''}`}>
                          <input
                            className="edit-cell-input"
                            value={editBuffer[col] ?? ''}
                            onChange={(e) =>
                              setEditBuffer((prev) => ({ ...prev, [col]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') cancelEditing();
                              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleSaveClick();
                            }}
                            placeholder={isNull ? 'NULL' : ''}
                          />
                        </td>
                      );
                    }

                    return (
                      <td
                        key={col}
                        className={[
                          isNull ? 'null-value' : '',
                          isEditing && isPk ? 'pk-cell-locked' : '',
                        ].filter(Boolean).join(' ')}
                      >
                        {isNull ? 'NULL' : String(val)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {confirmState && (
        <div className="edit-confirm-bar">
          <div className="edit-confirm-content">
            <span className="edit-confirm-label">SQL preview</span>
            <code className="edit-confirm-code">{confirmState.sql}</code>
          </div>
          <div className="edit-confirm-actions">
            <button
              className="btn btn-sm"
              onClick={() => setConfirmState(null)}
              disabled={saveStatus === 'saving'}
            >
              Cancel
            </button>
            <button
              className="btn btn-sm btn-primary"
              onClick={handleConfirmExecute}
              disabled={saveStatus === 'saving'}
            >
              {saveStatus === 'saving' ? 'Executing…' : 'Execute'}
            </button>
          </div>
        </div>
      )}

      {saveStatus !== 'idle' && !confirmState && (
        <div className={`edit-toast edit-toast-${saveStatus}`}>
          {saveStatus === 'success' && (
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          )}
          {saveStatus === 'error' && (
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          )}
          {saveMsg}
        </div>
      )}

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
