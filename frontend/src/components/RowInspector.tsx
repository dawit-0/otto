import { useState, useEffect } from 'react';
import { api, type Column, type ForeignKey, type TableInfo, type FilterRule } from '../api';

interface Props {
  row: Record<string, unknown>;
  columns: Column[];
  foreignKeys: ForeignKey[];
  allTables: TableInfo[];
  tableName: string;
  dbId: string;
  onClose: () => void;
  onNavigateTo: (table: string, filters: FilterRule[]) => void;
}

interface RefByEntry {
  fromTable: string;
  fromColumn: string;
  toColumn: string;
  count: number | null;
  loading: boolean;
  expanded: boolean;
  rows: Record<string, unknown>[];
  rowColumns: string[];
}

export default function RowInspector({
  row, columns, foreignKeys, allTables, tableName, dbId, onClose, onNavigateTo,
}: Props) {
  const [copyDone, setCopyDone] = useState(false);
  const [refBys, setRefBys] = useState<RefByEntry[]>(() => {
    const refs: RefByEntry[] = [];
    for (const t of allTables) {
      if (t.name === tableName) continue;
      for (const fk of t.foreign_keys) {
        if (fk.to_table === tableName) {
          refs.push({
            fromTable: t.name,
            fromColumn: fk.from_column,
            toColumn: fk.to_column,
            count: null,
            loading: false,
            expanded: false,
            rows: [],
            rowColumns: [],
          });
        }
      }
    }
    return refs;
  });

  useEffect(() => {
    refBys.forEach((ref, idx) => {
      const pkValue = row[ref.toColumn];
      if (pkValue === null || pkValue === undefined) return;
      setRefBys(prev => prev.map((r, i) => i === idx ? { ...r, loading: true } : r));
      api.getTableData(dbId, ref.fromTable, 1, 0, undefined, undefined, [{
        id: `ref-count-${idx}`,
        column: ref.fromColumn,
        op: 'equals',
        value: String(pkValue),
      }]).then(result => {
        setRefBys(prev => prev.map((r, i) => i === idx ? { ...r, count: result.total, loading: false } : r));
      }).catch(() => {
        setRefBys(prev => prev.map((r, i) => i === idx ? { ...r, loading: false } : r));
      });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleExpand = async (idx: number) => {
    const ref = refBys[idx];
    if (!ref.expanded && ref.rows.length === 0) {
      const pkValue = row[ref.toColumn];
      if (pkValue === null || pkValue === undefined) return;
      setRefBys(prev => prev.map((r, i) => i === idx ? { ...r, loading: true } : r));
      try {
        const result = await api.getTableData(dbId, ref.fromTable, 5, 0, undefined, undefined, [{
          id: `ref-expand-${idx}`,
          column: ref.fromColumn,
          op: 'equals',
          value: String(pkValue),
        }]);
        setRefBys(prev => prev.map((r, i) =>
          i === idx ? { ...r, expanded: true, rows: result.rows, rowColumns: result.columns, loading: false } : r
        ));
      } catch {
        setRefBys(prev => prev.map((r, i) => i === idx ? { ...r, expanded: true, loading: false } : r));
      }
    } else {
      setRefBys(prev => prev.map((r, i) => i === idx ? { ...r, expanded: !r.expanded } : r));
    }
  };

  const handleCopyJSON = () => {
    const obj: Record<string, unknown> = {};
    columns.forEach(c => { obj[c.name] = row[c.name] ?? null; });
    navigator.clipboard.writeText(JSON.stringify(obj, null, 2)).then(() => {
      setCopyDone(true);
      setTimeout(() => setCopyDone(false), 1800);
    });
  };

  const fkMap = new Map(foreignKeys.map(fk => [fk.from_column, fk]));
  const pkCols = columns.filter(c => c.pk);
  const pkLabel = pkCols.length > 0
    ? pkCols.map(c => `${c.name}=${String(row[c.name] ?? 'null')}`).join(', ')
    : null;

  return (
    <div className="row-inspector">
      <div className="row-inspector-header">
        <div className="row-inspector-title">
          <span className="row-inspector-table-name">{tableName}</span>
          {pkLabel && <span className="row-inspector-pk">{pkLabel}</span>}
        </div>
        <div className="row-inspector-header-actions">
          <button
            className={`btn btn-sm${copyDone ? ' btn-copy-success' : ''}`}
            onClick={handleCopyJSON}
            title="Copy row as JSON"
          >
            {copyDone ? (
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            ) : (
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="9" y="9" width="13" height="13" rx="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
            )}
            {copyDone ? 'Copied!' : 'Copy JSON'}
          </button>
          <button className="btn-icon ri-close-btn" onClick={onClose} title="Close inspector">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      </div>

      <div className="row-inspector-body">
        <div className="row-inspector-section">
          <div className="row-inspector-section-label">Fields</div>
          <div className="row-inspector-fields">
            {columns.map(col => {
              const val = row[col.name];
              const isNull = val === null || val === undefined;
              const fk = fkMap.get(col.name);
              return (
                <div key={col.name} className="ri-field">
                  <div className="ri-field-name">
                    {col.pk && <span className="ri-badge ri-badge-pk">PK</span>}
                    {fk && <span className="ri-badge ri-badge-fk">FK</span>}
                    <span className="ri-field-name-text">{col.name}</span>
                  </div>
                  <div className="ri-field-value-wrap">
                    <span className={`ri-field-value${isNull ? ' ri-null' : ''}`} title={isNull ? 'NULL' : String(val)}>
                      {isNull ? 'NULL' : String(val)}
                    </span>
                    {fk && !isNull && (
                      <button
                        className="ri-nav-btn"
                        title={`View related row in ${fk.to_table}`}
                        onClick={() => onNavigateTo(fk.to_table, [{
                          id: `fk-nav-${Date.now()}`,
                          column: fk.to_column,
                          op: 'equals',
                          value: String(val),
                        }])}
                      >
                        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M5 12h14M12 5l7 7-7 7" />
                        </svg>
                        {fk.to_table}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {refBys.length > 0 && (
          <div className="row-inspector-section">
            <div className="row-inspector-section-label">Referenced by</div>
            {refBys.map((ref, idx) => {
              const pkValue = row[ref.toColumn];
              const hasValue = pkValue !== null && pkValue !== undefined;
              return (
                <div key={`${ref.fromTable}-${ref.fromColumn}`} className="ri-refby">
                  <div className="ri-refby-header">
                    <button
                      className="ri-refby-toggle"
                      onClick={() => hasValue && toggleExpand(idx)}
                      disabled={!hasValue}
                    >
                      <svg
                        width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                        style={{ transform: ref.expanded ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s' }}
                      >
                        <polyline points="9 18 15 12 9 6" />
                      </svg>
                      <span className="ri-refby-table">{ref.fromTable}</span>
                      <span className="ri-refby-col">.{ref.fromColumn}</span>
                      {ref.count !== null && (
                        <span className="ri-refby-count">{ref.count}</span>
                      )}
                      {ref.loading && <span className="ri-spinner" />}
                    </button>
                    {hasValue && (
                      <button
                        className="ri-nav-btn"
                        title={`View all in ${ref.fromTable}`}
                        onClick={() => onNavigateTo(ref.fromTable, [{
                          id: `refby-nav-${Date.now()}`,
                          column: ref.fromColumn,
                          op: 'equals',
                          value: String(pkValue),
                        }])}
                      >
                        View all
                        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M5 12h14M12 5l7 7-7 7" />
                        </svg>
                      </button>
                    )}
                  </div>

                  {ref.expanded && (
                    <div className="ri-refby-rows">
                      {ref.rows.length === 0 && !ref.loading && (
                        <div className="ri-refby-empty">No references</div>
                      )}
                      {ref.rows.map((r, ri) => (
                        <div key={ri} className="ri-refby-row">
                          {ref.rowColumns.slice(0, 4).map(col => (
                            <span key={col} className="ri-refby-cell">
                              <span className="ri-refby-cell-key">{col}:</span>
                              <span className={r[col] === null || r[col] === undefined ? 'ri-null' : ''}>
                                {r[col] === null || r[col] === undefined ? 'NULL' : String(r[col])}
                              </span>
                            </span>
                          ))}
                          {ref.rowColumns.length > 4 && (
                            <span className="ri-refby-cell ri-refby-more">+{ref.rowColumns.length - 4} cols</span>
                          )}
                        </div>
                      ))}
                      {ref.count !== null && ref.count > ref.rows.length && (
                        <div className="ri-refby-overflow">
                          +{ref.count - ref.rows.length} more —
                          <button
                            className="ri-nav-btn"
                            onClick={() => onNavigateTo(ref.fromTable, [{
                              id: `refby-all-${Date.now()}`,
                              column: ref.fromColumn,
                              op: 'equals',
                              value: String(pkValue),
                            }])}
                          >
                            View all →
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
