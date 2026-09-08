import { useState, useEffect } from 'react';
import { api } from '../api';

interface Props {
  dbId: string;
  tableName: string;
  columnName: string;
  value: string;
  onClose: () => void;
  onNavigate: (table: string) => void;
}

export default function RelatedRecordDrawer({ dbId, tableName, columnName, value, onClose, onNavigate }: Props) {
  const [record, setRecord] = useState<Record<string, unknown> | null>(null);
  const [columns, setColumns] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    setRecord(null);
    api.getTableData(dbId, tableName, 1, 0, undefined, undefined, [
      { id: 'fk-lookup', column: columnName, op: 'equals', value: String(value) },
    ])
      .then((res) => {
        if (res.rows.length > 0) {
          setColumns(res.columns);
          setRecord(res.rows[0]);
        } else {
          setError('No matching record found');
        }
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [dbId, tableName, columnName, value]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <div className="fk-drawer-overlay" onClick={onClose}>
      <div className="fk-drawer" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Related record from ${tableName}`}>
        <div className="fk-drawer-header">
          <div className="fk-drawer-title">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--accent)' }}>
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </svg>
            <span className="fk-drawer-table-name">{tableName}</span>
          </div>
          <div className="fk-drawer-actions">
            <button
              className="btn btn-sm"
              onClick={() => { onNavigate(tableName); onClose(); }}
              title={`Open ${tableName} in Data view`}
            >
              Open table
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                <polyline points="15 3 21 3 21 9" />
                <line x1="10" y1="14" x2="21" y2="3" />
              </svg>
            </button>
            <button className="btn-icon fk-drawer-close-btn" onClick={onClose} title="Close (Esc)">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        </div>

        {loading && (
          <div className="fk-drawer-status">
            <div className="fk-drawer-spinner" />
            Loading record…
          </div>
        )}

        {error && !loading && (
          <div className="fk-drawer-status fk-drawer-status-error">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            {error}
          </div>
        )}

        {record && !loading && (
          <div className="fk-drawer-record">
            {columns.map((col) => {
              const val = record[col];
              const isNull = val === null || val === undefined;
              return (
                <div key={col} className="fk-drawer-row">
                  <span className="fk-drawer-col-label">{col}</span>
                  <span className={`fk-drawer-col-value${isNull ? ' null-value' : ''}`}>
                    {isNull ? 'NULL' : String(val)}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <div className="fk-drawer-footer">
          <span className="fk-drawer-hint">
            {columnName} = <code>{value}</code>
          </span>
        </div>
      </div>
    </div>
  );
}
