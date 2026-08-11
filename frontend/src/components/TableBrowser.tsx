import { useState, useEffect, useCallback, useRef } from 'react';
import { api, type FilterRule, type FilterOp, type Column } from '../api';
import DataTable from './DataTable';
import ColumnProfilePanel from './ColumnProfilePanel';

interface Props {
  dbId: string;
  tableName: string;
  columnDefs: Column[];
}

interface SortState {
  column: string;
  direction: 'asc' | 'desc';
}

const OP_LABELS: Record<FilterOp, string> = {
  contains: 'contains',
  equals: '=',
  not_equals: '≠',
  starts_with: 'starts with',
  gt: '>',
  lt: '<',
  gte: '≥',
  lte: '≤',
  is_null: 'is null',
  is_not_null: 'is not null',
};

const VALUE_OPS: FilterOp[] = ['contains', 'equals', 'not_equals', 'starts_with', 'gt', 'lt', 'gte', 'lte'];

const LIMIT = 100;

export default function TableBrowser({ dbId, tableName, columnDefs }: Props) {
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [columns, setColumns] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sort, setSort] = useState<SortState | null>(null);
  const [filters, setFilters] = useState<FilterRule[]>([]);

  const [showAddFilter, setShowAddFilter] = useState(false);
  const [newCol, setNewCol] = useState('');
  const [newOp, setNewOp] = useState<FilterOp>('contains');
  const [newVal, setNewVal] = useState('');

  const [showProfile, setShowProfile] = useState(false);

  // ── Edit mode ──
  const [editMode, setEditMode] = useState(false);
  const [pkColumns, setPkColumns] = useState<string[]>([]);
  const [pkLoading, setPkLoading] = useState(false);

  const [editingRowIdx, setEditingRowIdx] = useState<number | null>(null);
  const [editingValues, setEditingValues] = useState<Record<string, string>>({});
  const [originalRow, setOriginalRow] = useState<Record<string, unknown> | null>(null);
  const [savingRow, setSavingRow] = useState(false);

  const [deletingRowIdx, setDeletingRowIdx] = useState<number | null>(null);

  const [showAddRow, setShowAddRow] = useState(false);
  const [newRowValues, setNewRowValues] = useState<Record<string, string>>({});
  const [insertingSaving, setInsertingSaving] = useState(false);

  const [mutationMsg, setMutationMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const mutationMsgTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const addFilterRef = useRef<HTMLDivElement>(null);
  const colNames = columnDefs.map((c) => c.name);

  const showMutation = (type: 'success' | 'error', text: string) => {
    setMutationMsg({ type, text });
    if (mutationMsgTimeout.current) clearTimeout(mutationMsgTimeout.current);
    if (type === 'success') {
      mutationMsgTimeout.current = setTimeout(() => setMutationMsg(null), 3000);
    }
  };

  const loadData = useCallback(async (nextOffset: number, currentSort: SortState | null, currentFilters: FilterRule[]) => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.getTableData(
        dbId,
        tableName,
        LIMIT,
        nextOffset,
        currentSort?.column,
        currentSort?.direction,
        currentFilters,
      );
      setColumns(result.columns);
      setRows(result.rows);
      setTotal(result.total);
      setOffset(nextOffset);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }, [dbId, tableName]);

  // Reload from page 1 whenever sort or filters change
  useEffect(() => {
    loadData(0, sort, filters);
  }, [dbId, tableName, sort, filters, loadData]);

  // Reset edit state when table changes
  useEffect(() => {
    setEditMode(false);
    setEditingRowIdx(null);
    setShowAddRow(false);
    setMutationMsg(null);
    setPkColumns([]);
  }, [dbId, tableName]);

  // Close add-filter popover on outside click
  useEffect(() => {
    if (!showAddFilter) return;
    const handler = (e: MouseEvent) => {
      if (addFilterRef.current && !addFilterRef.current.contains(e.target as Node)) {
        setShowAddFilter(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showAddFilter]);

  const handleSort = (column: string) => {
    setSort((prev) => {
      if (!prev || prev.column !== column) return { column, direction: 'asc' };
      if (prev.direction === 'asc') return { column, direction: 'desc' };
      return null;
    });
  };

  const openAddFilter = () => {
    setNewCol(colNames[0] ?? '');
    setNewOp('contains');
    setNewVal('');
    setShowAddFilter(true);
  };

  const commitAddFilter = () => {
    if (!newCol) return;
    const rule: FilterRule = {
      id: `${Date.now()}-${Math.random()}`,
      column: newCol,
      op: newOp,
      value: newVal,
    };
    setFilters((prev) => [...prev, rule]);
    setShowAddFilter(false);
  };

  const removeFilter = (id: string) => setFilters((prev) => prev.filter((f) => f.id !== id));

  const clearAll = () => {
    setFilters([]);
    setSort(null);
  };

  // ── Edit mode handlers ──

  const enableEditMode = async () => {
    setPkLoading(true);
    try {
      const result = await api.getTablePkColumns(dbId, tableName);
      setPkColumns(result.pk_columns);
    } catch {
      setPkColumns([]);
    } finally {
      setPkLoading(false);
    }
    setEditMode(true);
    setMutationMsg(null);
  };

  const disableEditMode = () => {
    setEditMode(false);
    setEditingRowIdx(null);
    setShowAddRow(false);
    setMutationMsg(null);
  };

  const startEditRow = (rowIdx: number) => {
    setOriginalRow(rows[rowIdx]);
    setEditingValues(
      Object.fromEntries(
        columns.map((col) => {
          const v = rows[rowIdx][col];
          return [col, v === null || v === undefined ? '' : String(v)];
        }),
      ),
    );
    setEditingRowIdx(rowIdx);
    setShowAddRow(false);
    setMutationMsg(null);
  };

  const cancelEditRow = () => {
    setEditingRowIdx(null);
    setOriginalRow(null);
  };

  const saveEditRow = async () => {
    if (editingRowIdx === null || !originalRow) return;
    setSavingRow(true);
    setMutationMsg(null);
    try {
      const pkValues: Record<string, unknown> = {};
      for (const pk of pkColumns) {
        pkValues[pk] = originalRow[pk];
      }

      const updates: Record<string, unknown> = {};
      for (const col of columns) {
        const origVal = originalRow[col];
        const editedStr = editingValues[col] ?? '';
        const origStr = origVal === null || origVal === undefined ? '' : String(origVal);
        if (editedStr !== origStr) {
          updates[col] = editedStr === '' ? null : editedStr;
        }
      }

      if (Object.keys(updates).length === 0) {
        setEditingRowIdx(null);
        return;
      }

      await api.updateRow(dbId, tableName, pkValues, updates);
      showMutation('success', 'Row updated successfully');
      setEditingRowIdx(null);
      loadData(offset, sort, filters);
    } catch (e) {
      showMutation('error', e instanceof Error ? e.message : 'Failed to update row');
    } finally {
      setSavingRow(false);
    }
  };

  const handleDeleteRow = async (rowIdx: number) => {
    setDeletingRowIdx(rowIdx);
    setMutationMsg(null);
    try {
      const row = rows[rowIdx];
      const pkValues: Record<string, unknown> = {};
      for (const pk of pkColumns) {
        pkValues[pk] = row[pk];
      }
      await api.deleteRow(dbId, tableName, pkValues);
      showMutation('success', 'Row deleted');
      setEditingRowIdx(null);
      loadData(offset, sort, filters);
    } catch (e) {
      showMutation('error', e instanceof Error ? e.message : 'Failed to delete row');
    } finally {
      setDeletingRowIdx(null);
    }
  };

  const openAddRow = () => {
    setNewRowValues(Object.fromEntries(columns.map((col) => [col, ''])));
    setShowAddRow(true);
    setEditingRowIdx(null);
    setMutationMsg(null);
  };

  const cancelAddRow = () => {
    setShowAddRow(false);
    setNewRowValues({});
  };

  const saveNewRow = async () => {
    setInsertingSaving(true);
    setMutationMsg(null);
    try {
      const values: Record<string, unknown> = {};
      for (const col of columns) {
        const v = newRowValues[col] ?? '';
        values[col] = v === '' ? null : v;
      }
      await api.insertRow(dbId, tableName, values);
      showMutation('success', 'Row inserted successfully');
      setShowAddRow(false);
      setNewRowValues({});
      loadData(0, sort, filters);
    } catch (e) {
      showMutation('error', e instanceof Error ? e.message : 'Failed to insert row');
    } finally {
      setInsertingSaving(false);
    }
  };

  const hasActiveState = filters.length > 0 || sort !== null;
  const needsValueInput = VALUE_OPS.includes(newOp);
  const hasPk = pkColumns.length > 0;

  // ── Editable table (rendered in edit mode instead of DataTable) ──
  const renderEditableTable = () => {
    const hasPagination = total > LIMIT;
    const page = Math.floor(offset / LIMIT) + 1;
    const totalPages = Math.ceil(total / LIMIT);

    return (
      <div className="table-browser">
        <div className="data-table-container">
          <table className="data-table editable-table">
            <thead>
              <tr>
                <th className="row-actions-th" />
                {columns.map((col) => (
                  <th key={col}>
                    {col}
                    {pkColumns.includes(col) && <span className="pk-badge">PK</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {/* Add row form at the top when active */}
              {showAddRow && (
                <tr className="add-row-row">
                  <td className="row-actions-td">
                    <button
                      className="row-action-btn row-save-btn"
                      title="Save new row"
                      onClick={saveNewRow}
                      disabled={insertingSaving}
                    >
                      {insertingSaving ? (
                        <span className="row-action-spinner" />
                      ) : (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                    </button>
                    <button
                      className="row-action-btn row-cancel-btn"
                      title="Cancel"
                      onClick={cancelAddRow}
                      disabled={insertingSaving}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  </td>
                  {columns.map((col) => (
                    <td key={col} className="editable-cell">
                      <input
                        className="cell-input"
                        type="text"
                        value={newRowValues[col] ?? ''}
                        onChange={(e) => setNewRowValues((prev) => ({ ...prev, [col]: e.target.value }))}
                        placeholder="NULL"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') saveNewRow();
                          if (e.key === 'Escape') cancelAddRow();
                        }}
                      />
                    </td>
                  ))}
                </tr>
              )}

              {rows.map((row, rowIdx) => {
                const isEditing = editingRowIdx === rowIdx;
                const isDeleting = deletingRowIdx === rowIdx;

                return (
                  <tr key={rowIdx} className={isEditing ? 'editing-row' : ''}>
                    <td className="row-actions-td">
                      {isEditing ? (
                        <>
                          <button
                            className="row-action-btn row-save-btn"
                            title="Save changes"
                            onClick={saveEditRow}
                            disabled={savingRow}
                          >
                            {savingRow ? (
                              <span className="row-action-spinner" />
                            ) : (
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            )}
                          </button>
                          <button
                            className="row-action-btn row-cancel-btn"
                            title="Cancel edit"
                            onClick={cancelEditRow}
                            disabled={savingRow}
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                            </svg>
                          </button>
                        </>
                      ) : (
                        <>
                          {hasPk && (
                            <button
                              className="row-action-btn row-edit-btn"
                              title="Edit row"
                              onClick={() => startEditRow(rowIdx)}
                              disabled={isDeleting || editingRowIdx !== null || showAddRow}
                            >
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                              </svg>
                            </button>
                          )}
                          {hasPk && (
                            <button
                              className="row-action-btn row-delete-btn"
                              title="Delete row"
                              onClick={() => handleDeleteRow(rowIdx)}
                              disabled={isDeleting || editingRowIdx !== null || showAddRow}
                            >
                              {isDeleting ? (
                                <span className="row-action-spinner" />
                              ) : (
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="3 6 5 6 21 6" />
                                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                                  <path d="M10 11v6M14 11v6" />
                                  <path d="M9 6V4h6v2" />
                                </svg>
                              )}
                            </button>
                          )}
                        </>
                      )}
                    </td>
                    {columns.map((col) => {
                      const val = row[col];
                      const isNull = val === null || val === undefined;
                      if (isEditing) {
                        return (
                          <td key={col} className="editable-cell">
                            <input
                              className="cell-input"
                              type="text"
                              value={editingValues[col] ?? ''}
                              onChange={(e) =>
                                setEditingValues((prev) => ({ ...prev, [col]: e.target.value }))
                              }
                              placeholder="NULL"
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') saveEditRow();
                                if (e.key === 'Escape') cancelEditRow();
                              }}
                            />
                          </td>
                        );
                      }
                      return (
                        <td key={col} className={isNull ? 'null-value' : ''}>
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

        <div className="table-footer">
          <div className="table-footer-left">
            {hasPagination ? (
              <>
                <button
                  className="btn btn-sm"
                  disabled={offset === 0}
                  onClick={() => loadData(Math.max(0, offset - LIMIT), sort, filters)}
                >
                  Previous
                </button>
                <span className="table-footer-page">Page {page} of {totalPages}</span>
                <button
                  className="btn btn-sm"
                  disabled={offset + LIMIT >= total}
                  onClick={() => loadData(offset + LIMIT, sort, filters)}
                >
                  Next
                </button>
                <span className="table-footer-info">
                  {offset + 1}–{Math.min(offset + LIMIT, total)} of {total.toLocaleString()} rows
                </span>
              </>
            ) : (
              <span className="table-footer-info">
                {rows.length} row{rows.length !== 1 ? 's' : ''}
                {total > rows.length && ` of ${total.toLocaleString()} total`}
              </span>
            )}
          </div>
          <div className="table-footer-right">
            <button
              className="btn btn-sm btn-add-row"
              onClick={openAddRow}
              disabled={showAddRow || editingRowIdx !== null}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              Add Row
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className={`table-browser-wrapper${showProfile ? ' profile-open' : ''}`}>
      <div className="table-browser-main">
      {/* ── Toolbar ── */}
      <div className="filter-toolbar">
        <div className="filter-toolbar-controls">
          <div className="filter-toolbar-left">
            {!editMode && (
              <button
                className={`btn btn-sm${showAddFilter ? ' active' : ''}`}
                onClick={openAddFilter}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                Filter
                {filters.length > 0 && <span className="filter-count-badge">{filters.length}</span>}
              </button>
            )}

            {/* Active filter chips */}
            {!editMode && filters.map((f) => (
              <div key={f.id} className="filter-chip">
                <span className="filter-chip-text">
                  <span className="filter-chip-col">{f.column}</span>
                  <span className="filter-chip-op">{OP_LABELS[f.op]}</span>
                  {VALUE_OPS.includes(f.op) && f.value && (
                    <span className="filter-chip-val">&ldquo;{f.value}&rdquo;</span>
                  )}
                </span>
                <button className="filter-chip-remove" onClick={() => removeFilter(f.id)} title="Remove filter">
                  ×
                </button>
              </div>
            ))}

            {/* Active sort chip */}
            {!editMode && sort && (
              <div className="filter-chip sort-chip">
                <span className="filter-chip-text">
                  <span className="filter-chip-col">{sort.column}</span>
                  <span className="filter-chip-op">{sort.direction === 'asc' ? '↑ asc' : '↓ desc'}</span>
                </span>
                <button className="filter-chip-remove" onClick={() => setSort(null)} title="Remove sort">
                  ×
                </button>
              </div>
            )}

            {!editMode && hasActiveState && (
              <button className="btn btn-sm btn-ghost-muted" onClick={clearAll}>
                Clear all
              </button>
            )}

            {editMode && !hasPk && (
              <span className="edit-no-pk-notice">
                No primary key — only row insertion is available
              </span>
            )}
          </div>

          <div className="filter-toolbar-right">
            {loading && <span className="filter-loading-indicator">Loading…</span>}
            {!editMode && (
              <span className="filter-row-count">
                {total.toLocaleString()} {hasActiveState ? 'matching ' : ''}row{total !== 1 ? 's' : ''}
              </span>
            )}
            {!editMode && (
              <button
                className={`btn btn-sm${showProfile ? ' btn-profile-active' : ''}`}
                onClick={() => setShowProfile((v) => !v)}
                title="Show column profile"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <path d="M3 9h18M3 15h18M9 3v18" />
                </svg>
                Profile
              </button>
            )}
            <button
              className={`btn btn-sm${editMode ? ' btn-edit-mode-active' : ''}`}
              onClick={editMode ? disableEditMode : enableEditMode}
              disabled={pkLoading}
              title={editMode ? 'Exit edit mode' : 'Edit table data'}
            >
              {pkLoading ? (
                <span className="row-action-spinner" />
              ) : (
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                  <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                </svg>
              )}
              {editMode ? 'Done Editing' : 'Edit'}
            </button>
          </div>
        </div>

        {/* ── Add-filter inline form ── */}
        {!editMode && showAddFilter && (
          <div className="add-filter-form" ref={addFilterRef}>
            <select
              className="filter-select"
              value={newCol}
              onChange={(e) => setNewCol(e.target.value)}
            >
              {colNames.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>

            <select
              className="filter-select"
              value={newOp}
              onChange={(e) => {
                const op = e.target.value as FilterOp;
                setNewOp(op);
                if (!VALUE_OPS.includes(op)) setNewVal('');
              }}
            >
              <option value="contains">contains</option>
              <option value="equals">equals</option>
              <option value="not_equals">not equals</option>
              <option value="starts_with">starts with</option>
              <option value="gt">&gt; greater than</option>
              <option value="lt">&lt; less than</option>
              <option value="gte">≥ at least</option>
              <option value="lte">≤ at most</option>
              <option value="is_null">is null</option>
              <option value="is_not_null">is not null</option>
            </select>

            {needsValueInput && (
              <input
                className="filter-value-input"
                type="text"
                placeholder="value…"
                value={newVal}
                onChange={(e) => setNewVal(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitAddFilter();
                  if (e.key === 'Escape') setShowAddFilter(false);
                }}
                autoFocus
              />
            )}

            <button className="btn btn-sm btn-primary" onClick={commitAddFilter} disabled={!newCol}>
              Add
            </button>
            <button className="btn btn-sm" onClick={() => setShowAddFilter(false)}>
              Cancel
            </button>
          </div>
        )}

        {/* ── Edit mode banner ── */}
        {editMode && (
          <div className="edit-mode-banner">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            Edit mode — changes are written directly to the database.
          </div>
        )}

        {/* ── Mutation feedback ── */}
        {mutationMsg && (
          <div className={`mutation-msg mutation-msg-${mutationMsg.type}`}>
            {mutationMsg.type === 'success' ? (
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            ) : (
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            )}
            {mutationMsg.text}
            <button className="mutation-msg-close" onClick={() => setMutationMsg(null)}>×</button>
          </div>
        )}
      </div>

      {/* ── Error ── */}
      {error && (
        <div className="filter-error">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          {error}
        </div>
      )}

      {/* ── Data table ── */}
      {!error && (
        editMode ? renderEditableTable() : (
          <DataTable
            columns={columns}
            rows={rows}
            total={total}
            limit={LIMIT}
            offset={offset}
            onPageChange={(nextOffset) => loadData(nextOffset, sort, filters)}
            exportFilename={tableName}
            sortColumn={sort?.column}
            sortDirection={sort?.direction}
            onSort={handleSort}
          />
        )
      )}
      </div>

      {!editMode && showProfile && (
        <ColumnProfilePanel
          dbId={dbId}
          tableName={tableName}
          onClose={() => setShowProfile(false)}
        />
      )}
    </div>
  );
}
